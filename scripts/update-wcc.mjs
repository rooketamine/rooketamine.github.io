import fs from 'node:fs/promises';
const file='wcc-broadcast.json';
const rounds=JSON.parse(await fs.readFile('scripts/wcc-rounds.json','utf8')).map(([date,id],i)=>({n:i+6,id,start:Date.parse(date+'T14:00:00Z')}));
let data={results:{},games:{}};try{data=JSON.parse(await fs.readFile(file,'utf8'))}catch{}data.results??={};data.games??={};
const original=JSON.stringify(data), now=Date.now();
const valid=x=>['1-0','0-1','1/2-1/2'].includes(x);
let s=3,g=2;const add=(r,v)=>{const w=v==='1-0'?1:v==='0-1'?0:.5;const p=r.n%2?w:1-w;s+=p;g+=1-p};
async function get(url,type='json'){const r=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{'User-Agent':'Blundering Buddies WCC scoreboard'}});if(!r.ok)throw Error('HTTP '+r.status);return type==='json'?r.json():r.text()}
let current=null;for(const r of rounds){if(s>=7.5||g>=7.5)break;current=r;let v=data.results[r.n];if(!valid(v)&&now>=r.start){try{const p=await get('https://lichess.org/api/broadcast/round/'+r.id+'.pgn','text');const tag=k=>p.match(new RegExp('^\\['+k+' "([^"\\n]+)"\\]','m'))?.[1]||'';if(r.n%2?/Sindarov/i.test(tag('White'))&&/Gukesh/i.test(tag('Black')):/Gukesh/i.test(tag('White'))&&/Sindarov/i.test(tag('Black'))){v=tag('Result');if(valid(v))data.results[r.n]=v}}catch(e){console.warn('Round '+r.n+' unavailable:',e.message)}}if(!valid(v))break;add(r,v);current=null}
const key=process.env.YOUTUBE_API_KEY, channel='UC5kS0l76kC0xOzMPtOmSFGw';
async function yt(endpoint,params){return get('https://www.googleapis.com/youtube/v3/'+endpoint+'?'+new URLSearchParams({...params,key}));}
function matches(item,n){const t=item.snippet?.title||'';return item.snippet?.channelId===channel&&/world\s+championship/i.test(t)&&new RegExp('\\b(?:game|round)\\s*'+n+'\\b','i').test(t)}
if(!key)console.warn('YOUTUBE_API_KEY is missing');
if(key&&current&&s<7.5&&g<7.5&&now>=current.start-3600000&&now<=current.start+10*3600000){const n=current.n;try{let id=data.games[n]?.id;let item=null;if(id){item=(await yt('videos',{part:'snippet,liveStreamingDetails',id})).items?.[0];if(!item||!matches(item,n))id=null}if(!id){
const found=await yt('search',{part:'snippet',channelId:channel,type:'video',q:'World Championship 2026 Game '+n,order:'date',maxResults:'20'});const selected=(found.items||[]).filter(x=>matches(x,n)&&['upcoming','live'].includes(x.snippet.liveBroadcastContent));for(const candidate of selected){const vid=(await yt('videos',{part:'snippet,liveStreamingDetails',id:candidate.id.videoId})).items?.[0];const start=Date.parse(vid?.liveStreamingDetails?.scheduledStartTime||vid?.liveStreamingDetails?.actualStartTime||'');if(vid&&matches(vid,n)&&Math.abs(start-current.start)<3*3600000){item=vid;id=vid.id;break}}}if(!id||!item)console.warn('No matching YouTube broadcast for game '+n);if(id&&item){const details=item.liveStreamingDetails||{};data.games[n]={id,status:details.actualEndTime?'ended':details.actualStartTime?'live':'upcoming'}}}catch(e){console.warn('YouTube discovery failed; retaining previous verified link:',e.message)}}
if(JSON.stringify(data)!==original)await fs.writeFile(file,JSON.stringify(data,null,2)+'\n');
