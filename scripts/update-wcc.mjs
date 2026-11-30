import fs from 'node:fs/promises';
const file='wcc-broadcast.json';
const rounds=JSON.parse(await fs.readFile('scripts/wcc-rounds.json','utf8')).map(([date,id],i)=>({n:i+6,id,start:Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(date)?date+'T14:00:00Z':date)}));
if(rounds.length!==9||rounds.some((r,i)=>!Number.isFinite(r.start)||!/^[A-Za-z0-9]{8}$/.test(r.id)||(i>0&&r.start<=rounds[i-1].start)))throw Error('Invalid championship schedule');
let data={results:{},games:{}};try{data=JSON.parse(await fs.readFile(file,'utf8'))}catch{}data.results??={};data.games??={};
const original=JSON.stringify(data), now=Date.now();
data.schedule=Object.fromEntries(rounds.map(r=>[r.n,{id:r.id,start:r.start}]));
let failed=false;const problem=msg=>{failed=true;console.error(msg)};
const valid=x=>['1-0','0-1','1/2-1/2'].includes(x);
let s=3,g=2;const add=(r,v)=>{const w=v==='1-0'?1:v==='0-1'?0:.5;const p=r.n%2?w:1-w;s+=p;g+=1-p};
async function get(url,type='json'){const r=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{'User-Agent':'Blundering Buddies WCC scoreboard'}});if(!r.ok)throw Error('HTTP '+r.status);return type==='json'?r.json():r.text()}
let current=null;for(const r of rounds){if(s>=7.5||g>=7.5)break;current=r;let v=data.results[r.n];if(!valid(v)&&now>=r.start){try{const p=await get('https://lichess.org/api/broadcast/round/'+r.id+'.pgn','text');const tag=k=>p.match(new RegExp('^\\['+k+' "([^"\\n]+)"\\]','m'))?.[1]||'';if(r.n%2?/Sindarov/i.test(tag('White'))&&/Gukesh/i.test(tag('Black')):/Gukesh/i.test(tag('White'))&&/Sindarov/i.test(tag('Black'))){v=tag('Result');if(valid(v))data.results[r.n]=v}}catch(e){problem('Lichess round '+r.n+' unavailable: '+e.message)}}if(!valid(v))break;add(r,v);current=null}
const key=process.env.YOUTUBE_API_KEY, channel='UC5kS0l76kC0xOzMPtOmSFGw';
async function yt(endpoint,params){
  try {
    const r=await fetch('https://www.googleapis.com/youtube/v3/'+endpoint+'?'+new URLSearchParams({...params,key}),{signal:AbortSignal.timeout(15000)});
    if(!r.ok){let reason='';try{reason=(await r.json()).error?.errors?.[0]?.reason||''}catch{}throw Error('HTTP '+r.status+(reason?' '+reason.replace(/[^a-zA-Z0-9_]/g,''):''))}
    return await r.json();
  }catch(e){throw Error(/^HTTP \d{3}/.test(e.message)?e.message:'YouTube network or response error')}
}
function matches(item,n){
  const t=item?.snippet?.title||'';
  return item?.snippet?.channelId===channel&&/world[\s-]+(?:chess[\s-]+)?championship/i.test(t)&&new RegExp('\\b(?:game|round|day)\\s*[-#:]?\\s*0?'+n+'\\b','i').test(t);
}
function timed(item,r){const d=item?.liveStreamingDetails||{};const t=Date.parse(d.scheduledStartTime||d.actualStartTime||'');return Number.isFinite(t)&&Math.abs(t-r.start)<3*3600000}
function active(item){return !!item?.liveStreamingDetails&&!item.liveStreamingDetails.actualEndTime&&['live','upcoming'].includes(item.snippet?.liveBroadcastContent)}
if(current&&s<7.5&&g<7.5&&now>=current.start-3600000&&now<=current.start+10*3600000){
  const n=current.n;
  if(!key)problem('YOUTUBE_API_KEY is missing');
  else try{
    let id=data.games[n]?.id,item=null;
    if(id){
      const saved=(await yt('videos',{part:'snippet,liveStreamingDetails',id})).items?.[0];
      if(saved&&matches(saved,n)&&timed(saved,current))item=saved;
      else console.warn('Saved video could not be verified for game '+n+'; retaining it while searching');
    }
    if(!active(item)){
      data.discovery??={};
      const previous=Number(data.discovery[n])||0;
      if(now-previous>=10*60000){
        data.discovery[n]=now;
        const found=await yt('search',{part:'snippet',channelId:channel,type:'video',q:'world championship',order:'date',maxResults:'50'});
        const candidates=(found.items||[]).filter(x=>matches(x,n)&&['upcoming','live'].includes(x.snippet?.liveBroadcastContent)).map(x=>x.id?.videoId).filter(x=>/^[A-Za-z0-9_-]{11}$/.test(x||''));
        if(candidates.length){
          const videos=(await yt('videos',{part:'snippet,liveStreamingDetails',id:[...new Set(candidates)].join(',')})).items||[];
          const foundVideo=videos.filter(x=>matches(x,n)&&timed(x,current)&&active(x)).sort((a,b)=>Number(!!b.liveStreamingDetails.actualStartTime)-Number(!!a.liveStreamingDetails.actualStartTime))[0];
          if(foundVideo){item=foundVideo;id=foundVideo.id}
        }
        if(!active(item))console.warn('No verified active or upcoming broadcast found for game '+n+'; existing link or Chess.com fallback retained');
      }
    }
    if(id&&item){const details=item.liveStreamingDetails||{};data.games[n]={id,status:details.actualEndTime?'ended':details.actualStartTime?'live':'upcoming'};console.log('Game '+n+' broadcast verified: '+data.games[n].status)}
  }catch(e){problem('YouTube discovery failed; retaining previous verified link: '+e.message)}
}
if(JSON.stringify(data)!==original)await fs.writeFile(file,JSON.stringify(data,null,2)+'\n');

if(failed)process.exitCode=1;
