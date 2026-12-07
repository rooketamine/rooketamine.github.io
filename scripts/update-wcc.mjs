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
  if(item?.snippet?.channelId!==channel||!/world[\s-]+(?:chess[\s-]+)?championship/i.test(t))return false;
  const labels=[...t.matchAll(/\b(?:game|round|day)\s*[-#:]?\s*0?(\d+)\b/gi)].map(m=>Number(m[1]));
  if(labels.length)return labels.includes(n);
  return /\bGukesh\b/i.test(t)&&/\bSindarov\b/i.test(t);
}
function timed(item,r){const d=item?.liveStreamingDetails||{};const t=Date.parse(d.scheduledStartTime||d.actualStartTime||'');const hasRound=/\b(?:game|round|day)\s*[-#:]?\s*\d+/i.test(item?.snippet?.title||'');return Number.isFinite(t)&&Math.abs(t-r.start)<=(hasRound?6:1.5)*3600000}
function active(item){return !!item?.liveStreamingDetails&&!item.liveStreamingDetails.actualEndTime&&['live','upcoming'].includes(item.snippet?.liveBroadcastContent)}
const eligible=s<7.5&&g<7.5?rounds.filter(r=>!valid(data.results[r.n])&&now>=r.start-36*3600000&&now<=r.start+10*3600000):[];
console.log('Broadcast check '+new Date(now).toISOString()+'; eligible games: '+(eligible.map(r=>r.n).join(', ')||'none'));
if(eligible.length&&!key)problem('YOUTUBE_API_KEY is missing');
if(eligible.length&&key){
  const ids=new Set(eligible.map(r=>data.games[r.n]?.id).filter(x=>/^[A-Za-z0-9_-]{11}$/.test(x||'')));
  try{
    const uploads=await yt('playlistItems',{part:'contentDetails',playlistId:'UU'+channel.slice(2),maxResults:'50'});
    for(const x of uploads.items||[]){const id=x.contentDetails?.videoId;if(/^[A-Za-z0-9_-]{11}$/.test(id||''))ids.add(id)}
    console.log('Checked official channel uploads: '+ids.size+' candidate IDs');
  }catch(e){console.warn('Uploads unavailable: '+e.message)}
  let videos=[];
  try{
    const list=[...ids];for(let i=0;i<list.length;i+=50)videos.push(...((await yt('videos',{part:'snippet,liveStreamingDetails',id:list.slice(i,i+50).join(',')})).items||[]));
  }catch(e){problem('Video details unavailable: '+e.message)}
  for(const round of eligible){
    const n=round.n;
    try{
      const choose=items=>items.filter(x=>matches(x,n)&&timed(x,round)&&active(x)).sort((a,b)=>Number(!!b.liveStreamingDetails.actualStartTime)-Number(!!a.liveStreamingDetails.actualStartTime))[0];
      let item=choose(videos);
      if(!item){
        data.discovery??={};
        const interval=now<round.start-2*3600000?60*60000:30*60000;
        if(now-(Number(data.discovery[n])||0)>=interval){
          console.log('Searching YouTube for game '+n);
          const found=await yt('search',{part:'snippet',channelId:channel,type:'video',q:'world championship Gukesh Sindarov game '+n,maxResults:'50',order:'relevance'});
          const candidates=[...new Set((found.items||[]).filter(x=>matches(x,n)).map(x=>x.id?.videoId).filter(x=>/^[A-Za-z0-9_-]{11}$/.test(x||'')))];
          if(candidates.length)item=choose((await yt('videos',{part:'snippet,liveStreamingDetails',id:candidates.join(',')})).items||[]);
          data.discovery[n]=now;
        }
      }
      if(item){data.games[n]={id:item.id,status:item.liveStreamingDetails.actualStartTime?'live':'upcoming'};console.log('Game '+n+' verified: '+data.games[n].status+' '+item.id)}
      else console.warn('Game '+n+': no verified active broadcast yet; retaining existing ID and channel fallback');
    }catch(e){problem('YouTube discovery failed for game '+n+': '+e.message)}
  }
}
if(JSON.stringify(data)!==original)await fs.writeFile(file,JSON.stringify(data,null,2)+'\n');

if(failed)process.exitCode=1;
