import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowDownToLine,Check,ChevronDown,ClipboardList,Inbox,MoonStar,Plus,Settings2,Sun} from 'lucide-react';
import {desktopDefaults,dockClock,DeskEvent,DeskState,metrics,Page} from '../../shared/desktop';
import {AnimatedValue} from '../islandcn/spring';
import {Panel,Thumb,drag} from './Panel';
import '@fontsource-variable/inter';
import './desktop.css';
import './live.css';
import './reviews.css';
import './dock.css';
import {BookOpenCheck,Music2,Pin,ClipboardCheck} from 'lucide-react';
import type {Notice,Song,Activity} from '../../shared/activities';
import {Alert,insertNotice,Job,Player,noticeWidths,compactHeight} from './Live';

type Listener<T>=(cb:(v:T)=>void)=>()=>void;
declare global{interface Window{desk:{
  call:(method:string,arg?:any)=>Promise<any>;state:Listener<DeskState>;event:Listener<DeskEvent>;blur:Listener<void>;
  path:(f:File)=>string;hit:(r:{x:number;y:number;width:number;height:number;sub:number;docked:boolean;radius:number})=>void;drag:(ids:string[],shift:boolean)=>void;
}}}
const api=window.desk;
function Clock({state,seconds}:{state:DeskState;seconds:boolean}){
  const [date,update]=useState(new Date());
  const p=state.prefs;
  useEffect(()=>{
    let handle:number;
    function refresh(){
      update(new Date());
      const interval=seconds?1000:60000;
      handle=window.setTimeout(refresh,interval-Date.now()%interval+12);
    }
    refresh();
    return ()=>clearTimeout(handle);
  },[seconds]);
  const hour=date.getHours();
  const time=[p.twelve?hour%12||12:hour,date.getMinutes(),...(seconds?[date.getSeconds()]:[])].map(n=>String(n).padStart(2,'0')).join(':');
  return <div className="clock">
    {p.decor&&(hour>=6&&hour<18?<Sun className="sun"/>:<MoonStar className="moon"/>)}
    <strong>{[...time].map((n,i)=><span key={i+n}>{n}</span>)}{p.twelve&&<em>{hour<12?'AM':'PM'}</em>}</strong>
    {p.side!=='none'&&<span className="calendar">{p.side==='weekday'?'周'+'日一二三四五六'[date.getDay()]:p.side==='date'?(date.getMonth()+1)+'/'+date.getDate():<><Inbox/>{state.shelf.length}</>}</span>}
  </div>;
}
function Island(){
  const [state,sync]=useState<DeskState>(),[page,show]=useState<Page>(),[quick,setQuick]=useState(false);
  const [pin,fixed]=useState(false),[hover,over]=useState(false),[entry,enter]=useState(false);
  const [drop,dropping]=useState(0),[toast,notify]=useState(''),[shots,images]=useState<string[]>([]),[batch,setBatch]=useState<string[]>([]);
  const [dragging,dragState]=useState<{over:boolean}>();
  const singleClick=useRef(0);
  const [idle,fade]=useState(false);
  const [queue,updateQueue]=useState<Notice[]>([]),[job,setJob]=useState<Activity>(),[song,setSong]=useState<Song>();
  const [expanded,expand]=useState(false);
  const next=queue[0];
  const reviewing=useRef(false);
  reviewing.current=page==='reviews';
  useEffect(()=>{
    if(!state)return;
    updateQueue(q=>q.filter(n=>n.kind==='chat'?(n.app==='微信'?state.prefs.wechat:state.prefs.wecom)&&state.prefs.muteUntil<Date.now():n.kind!=='result'||state.prefs.tasks));
  },[state?.prefs.wechat,state?.prefs.wecom,state?.prefs.tasks,state?.prefs.muteUntil]);
  useEffect(()=>{
    if(!state)return;
    updateQueue(q=>q.filter(n=>n.kind!=='review'||n.demo||
      (state.reviews.unread&&state.prefs.feedbackAlerts&&state.prefs.muteUntil<=Date.now()&&page!=='reviews')));
  },[state?.reviews.unread,state?.prefs.feedbackAlerts,state?.prefs.muteUntil,page]);
  const dismiss=()=>updateQueue(items=>items.filter(n=>n!==next));
  const offset=useRef(new AnimatedValue(0,.1));
  const island=useRef<HTMLDivElement>(null),height=useRef(new AnimatedValue(38,.1)),width=useRef(new AnimatedValue(160,.1));
  const held=useRef(false),hide=useRef(0),active=useRef(false);
  held.current=pin;active.current=!!page;
  const warn=(s:string)=>notify(s.replace(/^.*?Error: /,'').slice(0,110));
  useEffect(()=>{
    const off=api.state(sync);
    const events=api.event(e=>{
      if(e.type==='pinDrag'){dragState(e.active?{over:e.over}:undefined);if(e.active){images([]);clearTimeout(singleClick.current);}}
      if(e.type==='scene')sync(s=>s?{...s,scene:e.scene}:s);
      if(e.type==='notice'&&!(e.notice.kind==='review'&&reviewing.current)){updateQueue(list=>insertNotice(list,e.notice));expand(false);}
      if(e.type==='song'){setSong(e.song);if(!e.song)expand(false);}
      if(e.type==='dismiss')updateQueue(q=>q[0]?.kind==='choose'?q.slice(1):q);
      if(e.type==='job')setJob(e.job);
      if(e.type==='open'){expand(false);show(e.page);setQuick(!!e.quick);images([]);notify('');}
      if(e.type==='close'){show(undefined);setQuick(false);fixed(false);setBatch([]);images([]);notify('');over(false);}
      if(e.type==='enter')enter(true);
      if(e.type==='leave')enter(false);
      if(e.type==='images'&&!active.current){images(e.ids);notify('');}
      if(e.type==='info')warn(e.message);
    });
    const blur=api.blur(()=>{if(!held.current)void api.call('close');});
    void api.call('state').then(sync);
    const escape=(e:KeyboardEvent)=>{if(!active.current&&e.key==='Escape'){over(false);images([]);expand(false);updateQueue(q=>q.slice(1));}};
    document.addEventListener('keydown',escape);
    return ()=>{off();events();blur();document.removeEventListener('keydown',escape);};
  },[]);
  useEffect(()=>{
    const timer=setTimeout(()=>over(entry),entry?200:360);
    return ()=>clearTimeout(timer);
  },[entry]);
  useEffect(()=>{
    fade(false);
    if(entry||page||shots.length||toast||drop)return;
    const timer=setTimeout(()=>fade(true),2700);return ()=>clearTimeout(timer);
  },[entry,page,shots,toast,drop]);
  useEffect(()=>{
    if(!shots.length||entry||next&&next.kind!=='chat')return;
    const timer=setTimeout(()=>images([]),2400);return ()=>clearTimeout(timer);
  },[shots,entry,next]);
  useEffect(()=>{
    if(!toast)return;
    const timer=setTimeout(()=>notify(''),2200);return ()=>clearTimeout(timer);
  },[toast]);
  const p=state?.prefs;
  const m=metrics(state?.width||1920,state?.height||1080,p?.scale||100);
  const f=m.factor;
  const pics=shots.map(id=>state?.clips.find(i=>i.id===id)).filter(i=>!!i);
  const music=song&&(song.playing||expanded);
  const docked=!!p?.dock&&!quick;
  const clock=dockClock(f,state?.prefs??desktopDefaults,state?.scene||'desktop');
  const strip=docked&&state?.scene==='strip'&&!hover;
  const mode=dragging?'clock':drop?'drop':page?'panel':toast?'toast':next&&next.kind!=='chat'?'notice':pics.length&&!p?.privacy?'pics':next?'notice':
    expanded&&song?'player':strip?'thin':job?'job':music?'song':hover&&p?.hover?'hover':idle&&p?.autoHide?'thin':'clock';
  const side=p?.split&&!page&&!drop&&mode!=='clock'&&mode!=='thin'&&mode!=='hover'?
    job&&mode!=='job'?'job':music&&mode!=='player'&&mode!=='song'?'song':'':'';
  const shortcuts=hover&&p?.hover&&(mode==='job'||mode==='song');
  const inline=mode==='player'||(mode==='notice'&&next?.kind==='choose')||shortcuts;
  const fused=docked&&!!side&&!inline;
  const detached=!docked&&!!side&&!inline;
  const unit=Math.max(.78,f);
  const gap=Math.round(8*unit);
  const compact=Math.round(compactHeight*unit);
  const sub=detached?compact+gap:0;
  useEffect(()=>{
    if(mode!=='notice'||next.kind!=='choose')return;
    void api.call('escape',true).catch(()=>{});
    return ()=>{void api.call('escape',false).catch(()=>{});};
  },[mode,next]);

  useEffect(()=>{
    if(mode!=='notice'||entry)return;
    const t=setTimeout(dismiss,next.kind==='choose'?(p?.promptSeconds||6)*1000:next.kind==='saved'?2300:next.kind==='result'?6200:next.kind==='review'?5500:4200);
    return ()=>clearTimeout(t);
  },[next,mode,entry,p?.promptSeconds]);
  useEffect(()=>{
    if(!expanded||entry)return;
    const t=setTimeout(()=>expand(false),6000);return ()=>clearTimeout(t);
  },[expanded,entry]);
  const top=dragging?0:docked?0:quick?4:Math.min(p?.top??8,Math.max(0,window.innerHeight-m.maxH-8));
  const noticeWidth=next?.kind==='result'&&next.job.status==='done'&&!next.job.folder?306:next&&noticeWidths[next.kind];
  const w=mode==='notice'?noticeWidth:mode==='player'?340:shortcuts?(state?.pins.length?436:364):mode==='job'?294:mode==='song'?248:
    mode==='drop'?365:mode==='toast'?Math.min(410,Math.max(210,toast.length*15+60)):
    mode==='pics'?378:mode==='hover'?(state?.pins.length?428:song?384:345):mode==='thin'?92:0;
  const unread=!!state?.reviews.unread;
  const slot=fused?compact:0;
  const contentW=mode==='panel'?m.panel:w?Math.round(w*unit):docked?clock.width:m.pill+(p?.seconds?22*f:0)+(p?.twelve?14*f:0);
  const pinBadge=mode==='clock'&&!!state?.pins.length&&!dragging;
  const targetW=Math.min(window.innerWidth-(docked?36:20)-sub,contentW+slot+(unread&&mode==='clock'?14*unit:0)+(unread&&(mode==='hover'||shortcuts)?62*unit:0)+(pinBadge?Math.round(44*unit):0));
  const targetH=mode==='notice'&&next.kind==='choose'?Math.round(221*unit):mode==='player'?152*unit:shortcuts?110*unit:
    mode==='panel'?Math.min(m.maxH,(quick?452:535)*f):mode==='drop'?124*unit:mode==='hover'?50*unit:mode==='thin'?(docked?5:7):mode==='clock'?(docked?clock.height:m.bar):compact;
  const radius=docked?Math.round(mode==='thin'?5:mode==='clock'?clock.height*.43:Math.min(26*unit,targetH*.41)):34;
  useLayoutEffect(()=>{
    const el=island.current;
    if(!el)return;
    const now=performance.now()/1000;
    const motion=p?.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    const spring={kind:'spring' as const,spring:{response:page ? 0.435 : 0.34,dampingFraction:.854}};
    width.current.set(targetW,now,motion?spring:{kind:'instant'});
    height.current.set(targetH,now,motion?spring:{kind:'instant'});
    offset.current.set(sub/2,now,motion?spring:{kind:'instant'});
    let frame=0;
    function draw(){
      const t=performance.now()/1000;
      const w=width.current.valueAt(t),h=height.current.valueAt(t);
      el!.style.width=w+'px';el!.style.height=h+'px';
      const shell=el!.parentElement!;
      shell.style.marginLeft=-offset.current.valueAt(t)+'px';
      // Use the same spring sample for both surfaces, including intermediate frames.
      const diameter=sub?Math.min(h,compact+3):0;
      shell.style.setProperty('--diameter',diameter+'px');
      shell.style.setProperty('--orbVisibility',h>compact+3?'0':'1');
      const box=el!.getBoundingClientRect();
      api.hit({x:box.x,y:box.y,width:box.width,height:box.height,docked,radius,sub:sub&&h<=compact+3?diameter+gap:0});
      if(!height.current.isAtRest(t)||!width.current.isAtRest(t)||!offset.current.isAtRest(t))frame=requestAnimationFrame(draw);
    }
    draw();return ()=>cancelAnimationFrame(frame);
  },[targetW,targetH,sub,compact,gap,docked,radius,p?.motion,top,state?.width,state?.height]);
  if(!state||!p)return null;
  function open(to:Page,ids:string[]=[]){setBatch(ids);void api.call('open',{page:to});}
  const stick=()=>{clearTimeout(singleClick.current);void api.call('stick',{ids:pics.map(i=>i.id)}).then(()=>images([])).catch(e=>warn(e.message));};
  const links=[['shelf','暂存',Inbox],['history','剪贴板',ClipboardList],['reports','日报',BookOpenCheck],['settings','设置',Settings2]] as const;
  const bar=<div className="links">{links.map(([key,label,Glyph])=><button key={key} onClick={()=>open(key)}><Glyph/>{label}</button>)}{unread&&<button title="反馈复测" onClick={()=>open('reviews')}><ClipboardCheck/>复测</button>}{state.pins.length>0&&<button title="管理贴图" onClick={()=>open('pins')}><Pin/>{state.pins.length}</button>}{song&&!song.playing&&<button title="展开播放器" onClick={()=>expand(true)}><Music2/></button>}</div>;
  const companion=side==='job'&&job?<Job job={job} mini/>:side==='song'&&song?<Player song={song} mini expand={()=>{expand(true);if(next)dismiss();images([]);}}/>:null;
  const extra=inline&&companion?<span className="inlineActivity">{companion}</span>:null;
  const fontScale=docked&&mode==='clock'?clock.unit:f;
  const lip=mode==='thin'?4:Math.round(Math.min(14,10*unit));
  return <div className={'islandGroup'+(docked?' docked':'')+(fused?' fused':'')+(p.motion?'':' reduced')}
    style={{top,'--lip':lip+'px','--bend':radius+'px','--slot':slot+'px','--gap':gap+'px','--f':mode==='panel'?Math.min(f,Math.max(.8,m.panel/395)):unit,fontSize:Math.max(11,14*fontScale)} as CSSProperties}>
  <div ref={island} className={'island '+mode+(mode==='notice'?' '+next.kind:'')+(shortcuts?' shortcuts':'')+(idle&&mode==='clock'&&p.idleFade?' fade':'')+(p.motion?'':' reduced')}
    onDragOver={e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';clearTimeout(hide.current);dropping(e.dataTransfer.items.length||1);}}
    onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))hide.current=window.setTimeout(()=>dropping(0),100);}}
    onDrop={e=>{
      e.preventDefault();clearTimeout(hide.current);dropping(0);if(!e.dataTransfer.files.length)return;
      const paths=Array.from(e.dataTransfer.files).map(file=>api.path(file)).filter(Boolean);
      void api.call('drop',{paths,copy:e.ctrlKey}).catch(err=>warn(err.message));
    }}>
    {mode==='drop'?<div className="dropZone"><ArrowDownToLine/><strong>松开以暂存</strong><small>{drop} 个项目</small></div>:
     page?<><Panel key={page+quick} state={state} page={page} pinned={pin} onPin={()=>fixed(!pin)} quick={quick} batch={batch} onPage={to=>{show(to);setBatch([]);}} warn={warn}/>
       {toast&&<div className="snack" onClick={()=>notify('')}>{toast}</div>}</>:
     mode==='toast'?<button className="feedback" onClick={()=>open('shelf')}>{toast.startsWith('已')&&<Check/>}{toast}</button>:
     mode==='notice'?<Alert key={next.kind+(next.kind==='choose'?next.work.title:next.kind==='saved'?next.entry.id:'')} n={next} extra={extra} done={dismiss} choose={work=>updateQueue(q=>insertNotice(q,{kind:'choose',work}))}/>:
     mode==='job'&&job?<><Job job={job} extra={extra}/>{shortcuts&&bar}</>:
     (mode==='song'||mode==='player')&&song?<><Player song={song} extra={extra} expanded={expanded} expand={()=>expand(!expanded)}/>{shortcuts&&bar}</>:
     mode==='pics'?<div className="shot">
       <div className="pile" draggable title="拖到桌面或双击贴图 · Shift 强制贴图"
         onDragStart={e=>drag(e,pics.map(i=>i.id))} onDoubleClick={stick}
         onClick={()=>{clearTimeout(singleClick.current);singleClick.current=window.setTimeout(()=>open('history',shots),300);}}>
         {pics.slice(0,3).reverse().map(i=><Thumb item={i} key={i.id}/>)}</div>
       <button className="shotText" onClick={()=>open('history',shots)}><strong>{pics.length>1?'已收集 '+pics.length+' 张图片':'已复制图片'}</strong>
         <small>{p.images==='stash'?'已自动暂存':pics.length>1?'连续截图':pics[0]?.detail||'图片文件'}</small></button>
       <button title="贴到桌面" aria-label="贴到桌面" className="round newPin" onClick={stick}><Pin/></button>
       <button title="加入暂存" className="round" onClick={()=>{void api.call('stash',{ids:pics.map(i=>i.id)}).catch(e=>warn(e.message));images([]);}}><Plus/></button>
       <button title="查看本组" className="round" onClick={()=>open('history',shots)}><ChevronDown/></button></div>:
     mode==='hover'?bar:
     <div className={'clockLine'+(pinBadge?' withPins':'')}><button className="idle" aria-label="展开桌面助手" onClick={()=>open('shelf')} onContextMenu={e=>{e.preventDefault();open('settings');}}>{mode==='clock'&&<Clock state={state} seconds={docked?clock.seconds:p.seconds}/>}</button>
       {unread&&mode==='clock'&&<button className="reviewBadge" title={'未读反馈 '+state.reviews.unread} onClick={()=>open('reviews')}><i className="reviewLight"/></button>}
       {pinBadge&&<button className="pinBadge" aria-label="管理贴图" onClick={()=>open('pins')}><Pin/>{state.pins.length}</button>}</div>}
  </div>
  {dragging&&<div className={'pinZone'+(dragging.over?' hot':'')}><Pin/><span>松开以悬浮贴图<small>Shift 任意位置贴图 · Esc 取消</small></span></div>}
  {(detached||fused)&&<div className="satellite">{companion}</div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<Island/>);
