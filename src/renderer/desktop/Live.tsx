import {useId,useState,type ReactNode} from 'react';
import {ClipboardCheck,ArrowDownToLine,ArrowUpFromLine,PauseCircle,BookOpenCheck,Check,ChevronRight,Folder,Inbox,MessageCircle,Music2,Pause,Play,SkipBack,SkipForward,X,TriangleAlert} from 'lucide-react';
import type {Activity,Notice,Song,Work} from '../../shared/activities';
import {line} from '../../shared/activities';
import {platformName} from '../task-status';
import {Brands} from './Reports';

export const priorities={saved:0,choose:1,reminder:2,review:3,result:4,chat:5};
export function insertNotice(list:Notice[],next:Notice){
  return [...list.filter(n=>!(n.kind==='result'&&next.kind==='result'&&n.job.key===next.job.key&&n.job.upload===next.job.upload)),next]
    .sort((a,b)=>priorities[a.kind]-priorities[b.kind]).slice(0,12);
}
export const compactHeight=62;
export const noticeWidths={choose:352,saved:320,chat:238,result:372,reminder:344,review:372};
const call=(method:string,arg?:unknown)=>window.desk.call(method,arg).catch(()=>{});
export function Artwork({src,music=false,fallback}:{src?:string;music?:boolean;fallback?:ReactNode}){
  const [bad,fail]=useState('');
  return <span className="art">{src&&src!==bad?<img src={src} onError={()=>fail(src)}/>:fallback??(music?<Music2/>:<BookOpenCheck/>)}</span>;
}
function task(job:Activity,action='show'){return call('task',{key:job.key,upload:job.upload,action});}
export function Alert({n,done,choose,extra}:{n:Notice;extra?:ReactNode;done:()=>void;choose:(work:Work)=>void}){
  const [saving,set]=useState(false);
  if(n.kind==='choose')return <div className="chooseWork">
    <header><Artwork src={n.work.cover}/><div className="entryText"><strong title={n.work.title}>{n.work.title}</strong><small>记录到今日日报</small></div>{extra}<button className="round" aria-label="忽略" onClick={done}><X/></button></header>
    <Brands choose={async brand=>{
      if(saving)return;set(true);
      try{await window.desk.call('reportSave',{quick:true,title:n.work.title,brand});done();}
      catch{set(false);}
    }}/>
  </div>;
  if(n.kind==='review'){
    const r=n.items[0],many=n.items.length>1;
    const view=()=>{done();void call('open',{page:'reviews'});};
    const label=many?(n.works>1?n.works+' 个作品有反馈更新':r.title+' · 多平台'):r.title;
    const detail=many?'共解决 '+n.count+' 项问题':platformName[r.platform]+' · '+(r.open?'已解决 '+n.count+' 项 · 剩余 '+r.open+' 项':'全部问题已解决');
    return <div className="liveRow reviewAlert">
      <span className="reviewStack">{n.items.map(item=><Artwork key={item.id} src={item.cover} fallback={<ClipboardCheck/>}/>)}<i><Check/></i></span>
      <button className="entryText" onClick={view}><strong title={label}>{label}</strong><small>{detail}</small></button>
      <button className="pillBtn reviewGo" onClick={many||n.demo?view:()=>{done();void call('review',{cmd:'visit',id:r.id});}}>{many||n.demo?'查看':'去复测'}</button>
      <button title="忽略" onClick={done}><X/></button>
    </div>;
  }
  if(n.kind==='saved')return <div className="liveRow success">
    <span className="liveGlyph"><Check/></span><button className="entryText" onClick={()=>{done();void call('open',{page:'reports'});}}><strong title={line(n.entry)}>{line(n.entry)}</strong><small>已记录 · 今日第 {n.count} 条</small></button>
    <button className="pillBtn" onClick={()=>{done();void call('reportDelete',{id:n.entry.id});}}>撤销</button></div>;
  if(n.kind==='reminder')return <div className="liveRow"><BookOpenCheck/><button className="entryText" onClick={()=>{done();void call('open',{page:'reports'});}}><strong>今日 {n.count} 项工作</strong><small>该填写日报了</small></button>
    {[false,...n.friday?[true]:[]].map(weekly=><button key={+weekly} className="pillBtn" onClick={()=>{done();void call('reportCopy',{week:weekly});}}>复制{weekly?'周':'日'}报</button>)}</div>;
  if(n.kind==='chat')return <button className={'liveRow chat '+(n.app==='微信'?'green':'')} onClick={()=>{done();void call('activate',n.app);}}>
    {n.icon?<img src={n.icon}/>:<MessageCircle/>}<strong>{n.app}</strong><small>新提醒</small><i className="brandDot"/><ChevronRight/></button>;
  const j=n.job,ok=j.status==='done';
  return <div className={'liveRow '+(ok?'success':'issue')}>
    <span className="liveGlyph">{ok?<Check/>:<TriangleAlert/>}</span>
    <button className="entryText" title={j.stage} onClick={()=>{done();void task(j);}}><strong>{j.title}</strong>
      <small>{ok?(j.upload?'上传完成':'下载完成'):j.stage}</small></button>
    {ok?<>{j.folder&&<><button title="打开文件夹" className="round" onClick={()=>{done();void task(j,'folder');}}><Folder/></button>
      <button title="暂存" className="round" onClick={()=>{done();void task(j,'stash');}}><Inbox/></button></>}
      <button className="pillBtn" onClick={()=>{done();choose({title:j.title,cover:j.cover});}}>记日报</button></>:
      <button className="pillBtn" onClick={()=>{done();void task(j,j.status==='waiting-login'?'login':j.status==='failed'&&!j.upload?'retry':'show');}}>{j.status==='waiting-login'?'打开登录':j.status==='failed'&&!j.upload?'重试':'去处理'}</button>}
    <button title="忽略" onClick={done}><X/></button></div>;
}
function ProgressRing({percent}:{percent:number}){
  const id=useId();
  return <span className="progressRing" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="下载进度">
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0.9" y2="1">
        <stop stopColor="#a3eaff"/><stop offset="1" stopColor="#489dff"/>
      </linearGradient></defs>
      <circle cx="24" cy="24" r="21" stroke="#263445"/>
      <circle className="arc" cx="24" cy="24" r="21" pathLength="100" stroke={'url(#'+id+')'} strokeLinecap="round"
        strokeDasharray="100" strokeDashoffset={100-percent} opacity={percent?1:0} transform="rotate(-90 24 24)"/>
    </svg>
    <strong className={percent===100?'full':''}>{percent}<span>%</span></strong>
  </span>;
}
export function Job({job,mini=false,extra}:{job:Activity;mini?:boolean;extra?:ReactNode}){
  const fraction=job.count>1&&job.overall?job.overall:job.progress;
  const percent=Math.min(100,Math.max(0,Math.round((fraction||0)*100)));
  const state=job.status==='running'||job.status==='queued'||job.status==='paused';
  const glyph=job.status==='paused'?<PauseCircle/>:!state?<TriangleAlert/>:job.upload?<ArrowUpFromLine/>:<ArrowDownToLine/>;
  const speed=job.speed>0?(job.speed<1024?Math.ceil(job.speed)+' B/s':job.speed>=1048576?(job.speed/1048576).toFixed(1)+' MB/s':Math.round(job.speed/1024)+' KB/s'):'';
  const platform=({xiaomi:'小米',oppo:'OPPO',huawei:'华为',honor:'荣耀',vivo:'vivo'} as Record<string,string>)[job.platform];
  const detail=[platform,job.count>1?job.count+' 项任务':'',speed||job.stage].filter(Boolean).join(' · ');
  const progress=job.upload||!state?glyph:<ProgressRing percent={percent}/>;
  const tip=job.title+' · '+detail;
  if(mini)return <button className={'miniJob '+(state?'':'issue')} title={tip} aria-label={tip} onClick={()=>task(job)}>{progress}</button>;
  return <div className="jobLine">
    <button className={'liveRow job '+(state?'':'issue')} onClick={()=>task(job)} title={tip}>
      <Artwork src={job.cover} fallback={glyph}/>
      <div className="entryText"><strong>{job.title}</strong><small>{detail}</small></div>
      {!job.upload&&state?progress:<ChevronRight/>}
    </button>{extra}
  </div>;
}
export function Player({song,mini=false,expanded=false,expand,extra}:{song:Song;extra?:ReactNode;mini?:boolean;expanded?:boolean;expand:()=>void}){
  const time=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  if(mini)return <button className="album" title={song.title} onClick={expand}><Artwork src={song.art} music/></button>;
  return <div className="player">
    <div className="liveRow"><button className="track" onClick={expand}><Artwork src={song.art} music/><div className="entryText"><strong>{song.title}</strong><small>{song.artist||(song.playing?'正在播放':'已暂停')}</small></div></button>
      <div className={'bars '+(song.playing?'':'paused')}><i/><i/><i/><i/><i/></div>
      {extra}{expanded&&<button className="round" aria-label="收起播放器" onClick={expand}><X/></button>}</div>
    {expanded&&<><div className="timeline"><small>{time(song.seconds)}</small><progress max={song.duration||1} value={song.seconds}/><small>{time(song.duration)}</small></div>
      <footer>{['prev','toggle','next'].map((t,i)=><button key={t} title={['上一首','播放 / 暂停','下一首'][i]} onClick={()=>void call('media',t)}>
        {i===0?<SkipBack/>:i===2?<SkipForward/>:song.playing?<Pause/>:<Play/>}</button>)}</footer></>}
  </div>;
}
