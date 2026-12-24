import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowDownToLine,Check,ChevronDown,ClipboardList,Inbox,MoonStar,Plus,Settings2,Sun} from 'lucide-react';
import {desktopDefaults,dockClock,DeskEvent,DeskState,metrics,Page} from '../../shared/desktop';
import {dockActivity} from '../../shared/dockShape';
import {DockSkin,Satellite,useShell} from './useShell';
import {useNotices,useBannerTimer} from './useNotices';
import {Panel,Thumb,drag} from './Panel';
import '@fontsource-variable/inter';
import './desktop.css';
import './live.css';
import './reviews.css';
import './dock.css';
import './polish.css';
import {Bell,BookOpenCheck,Music2,Pin,ClipboardCheck} from 'lucide-react';
import type {Song,Activity} from '../../shared/activities';
import {Alert,Job,Player,noticeWidths,compactHeight} from './Live';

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
    <strong>{[...time].map((n,i)=><span className={i>=5?'seconds':undefined} key={i+n}>{n}</span>)}{p.twelve&&<em>{hour<12?'AM':'PM'}</em>}</strong>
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
  const [job,setJob]=useState<Activity>(),[song,setSong]=useState<Song>();
  const [expanded,expand]=useState(false);
  const {next,dismiss,update:updateQueue,push,inbox,receive}=useNotices(state,page,entry);
  const island=useRef<HTMLDivElement>(null);
  const [reduced,reduce]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{
    const mq=matchMedia('(prefers-reduced-motion: reduce)');
    const change=()=>reduce(mq.matches);
    mq.addEventListener('change',change);
    return ()=>mq.removeEventListener('change',change);
  },[]);
  const held=useRef(false),hide=useRef(0),active=useRef(false);
  held.current=pin;active.current=!!page;
  const warn=(s:string)=>notify(s.replace(/^.*?Error: /,'').slice(0,110));
  useEffect(()=>{
    const off=api.state(sync);
    const events=api.event(e=>{
      if(e.type==='pinDrag'){dragState(e.active?{over:e.over}:undefined);if(e.active){images([]);clearTimeout(singleClick.current);}}
      if(e.type==='scene')sync(s=>s?{...s,scene:e.scene}:s);
      receive.current(e);
      if(e.type==='suspend'){expand(false);images([]);notify('');enter(false);over(false);}
      if(e.type==='notice'&&e.notice.kind!=='chat')expand(false);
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
    const timer=setTimeout(()=>over(entry),entry?(state?.prefs.hoverDelay??200):300);
    return ()=>clearTimeout(timer);
  },[entry,state?.prefs.hoverDelay]);
  useEffect(()=>{
    fade(false);
    if(entry||page||shots.length||toast||drop)return;
    const timer=setTimeout(()=>fade(true),2700);return ()=>clearTimeout(timer);
  },[entry,page,shots,toast,drop]);
  useEffect(()=>{
    if(!shots.length||entry||next?.kind==='choose')return;
    const timer=setTimeout(()=>images([]),2400);return ()=>clearTimeout(timer);
  },[shots,entry,next]);
  useEffect(()=>{
    if(!toast)return;
    const timer=setTimeout(()=>notify(''),2200);return ()=>clearTimeout(timer);
  },[toast]);
  const p=state?.prefs;
  const m=metrics(state?.width||1920,state?.height||1080,p?.scale||100,p?.smartSize);
  const f=m.factor;
  const pics=shots.map(id=>state?.clips.find(i=>i.id===id)).filter(i=>!!i);
  const music=song&&(song.playing||expanded);
  const docked=!!p?.dock&&!quick;
  const clock=dockClock(f,state?.prefs??desktopDefaults,state?.scene||'desktop');
  const strip=docked&&state?.scene==='strip'&&!hover;
  const mode=dragging?'clock':drop?'drop':page?'panel':next?.kind==='choose'?'notice':toast?'toast':
    pics.length&&!p?.privacy?'pics':expanded&&song&&next?.kind==='chat'?'player':next?'notice':
    expanded&&song?'player':strip?'thin':job?'job':music?'song':hover&&p?.hover?'hover':idle&&p?.autoHide?'thin':'clock';
  const side=p?.split&&!page&&!drop&&mode!=='clock'&&mode!=='thin'&&mode!=='hover'?
    job&&mode!=='job'?'job':music&&mode!=='player'&&mode!=='song'?'song':'':'';
  const shortcuts=hover&&p?.hover&&(mode==='job'||mode==='song');
  const inline=mode==='player'||(mode==='notice'&&next?.kind==='choose')||shortcuts;
  const separate=!docked||p?.liquid;
  const fused=!separate&&!!side&&!inline;
  const detached=!!separate&&!!side&&!inline;
  const activity=docked&&(mode==='job'||mode==='song')&&!shortcuts;
  const single=activity&&state?.scene==='compact';
  const layout=dockActivity(f,single,mode==='song');
  const unit=activity?layout.unit:Math.max(.78,f);
  const gap=Math.round((docked?18:8)*unit);
  const compact=activity?layout.height:Math.round((docked&&mode==='notice'&&next.kind==='chat'?54:compactHeight)*unit);
  const sub=detached?compact+gap:0;
  useEffect(()=>{
    if(mode!=='notice'||next.kind!=='choose')return;
    void api.call('escape',true).catch(()=>{});
    return ()=>{void api.call('escape',false).catch(()=>{});};
  },[mode,next]);

  const seconds=next?.kind==='choose'?(p?.promptSeconds||6):next?.kind==='saved'?2.3:next?.kind==='result'?6.2:next?.kind==='review'?5.5:next?.kind==='chat'?p?.chatSeconds||4:4.2;
  useBannerTimer(next,mode==='notice',entry,seconds,dismiss);
  useEffect(()=>{
    if(!expanded||entry)return;
    const t=setTimeout(()=>expand(false),6000);return ()=>clearTimeout(t);
  },[expanded,entry]);
  const top=dragging?0:docked?0:quick?4:Math.min(p?.top??8,Math.max(0,window.innerHeight-m.maxH-8));
  const noticeWidth=next?.kind==='chat'?(docked?212:next.app==='微信'?210:228):next?.kind==='result'&&next.job.status==='done'&&!next.job.folder?306:next&&noticeWidths[next.kind];
  const w=mode==='notice'?noticeWidth:mode==='player'?340:shortcuts?(state?.pins.length?436:364):mode==='job'?294:mode==='song'?248:
    mode==='drop'?365:mode==='toast'?Math.min(410,Math.max(210,toast.length*15+60)):
    mode==='pics'?378:mode==='hover'?(state?.pins.length?428:song?384:345):mode==='thin'?92:0;
  const unread=!!state?.reviews.unread;
  const pending=!!p?.center&&inbox.unseen;
  const slot=fused?compact:0;
  const contentW=mode==='panel'?m.panel:activity?layout.width:w?Math.round(w*unit):docked?clock.width:m.pill+(p?.seconds?22*f:0)+(p?.twelve?14*f:0);
  const pinBadge=mode==='clock'&&!!state?.pins.length&&!dragging;
  const targetW=Math.min(window.innerWidth-(docked?36:20)-sub,contentW+slot+(pending&&mode==='clock'?27*unit:0)+((mode==='hover'||shortcuts)&&p?.center?66*unit:0)+(unread&&mode==='clock'?14*unit:0)+(unread&&(mode==='hover'||shortcuts)?62*unit:0)+(pinBadge?Math.round(44*unit):0));
  const targetH=mode==='notice'&&next.kind==='choose'?Math.round(221*unit):mode==='player'?152*unit:shortcuts?110*unit:
    mode==='panel'?Math.min(m.maxH,(quick?452:535)*f):mode==='drop'?124*unit:mode==='hover'?50*unit:mode==='thin'?(docked?5:7):mode==='clock'?(docked?clock.height:m.bar):compact;
  const lifted=docked&&(mode==='panel'||mode==='player'||(mode==='notice'&&next.kind==='choose'));
  const radius=docked?Math.round(mode==='thin'?4:lifted?30*unit:activity?layout.radius:mode==='clock'?clock.height*.56:Math.min(26*unit,targetH*.43)):34;
  const style=!p?.motion||reduced?'minimal':p.motionStyle;
  useShell(island,{w:targetW,h:targetH,sub,radius,top,compact,gap,docked,lifted,panel:!!page,style,viewport:state?.width+'x'+state?.height});
  if(!state||!p)return null;
  function open(to:Page,ids:string[]=[]){setBatch(ids);void api.call('open',{page:to});}
  const stick=()=>{clearTimeout(singleClick.current);void api.call('stick',{ids:pics.map(i=>i.id)}).then(()=>images([])).catch(e=>warn(e.message));};
  const links=[['shelf','暂存',Inbox],['history','剪贴板',ClipboardList],['reports','日报',BookOpenCheck],...(p.center?[['messages','消息',Bell] as const]:[]),['settings','设置',Settings2]] as const;
  const bar=<div className="links">{links.map(([key,label,Glyph])=><button key={key} onClick={()=>open(key)}><Glyph/><span>{label}</span>{key==='messages'&&pending&&<i className="messageLight"/>}</button>)}{unread&&<button title="反馈复测" onClick={()=>open('reviews')}><ClipboardCheck/>复测</button>}{state.pins.length>0&&<button title="管理贴图" onClick={()=>open('pins')}><Pin/>{state.pins.length}</button>}{song&&!song.playing&&<button title="展开播放器" onClick={()=>expand(true)}><Music2/></button>}</div>;
  const companion=side==='job'&&job?<Job job={job} mini/>:side==='song'&&song?<Player song={song} mini expand={()=>{expand(true);if(next)dismiss();images([]);}}/>:null;
  const extra=inline&&companion?<span className="inlineActivity">{companion}</span>:null;
  const fontScale=mode==='panel'?Math.min(f,m.panel/385,m.maxH/390):docked&&mode==='clock'?clock.unit:activity?unit:f;
  return <div className={'islandGroup'+(docked?' docked':'')+(fused?' fused':'')+' '+style+(style==='minimal'?' reduced':'')+(p.eco?' eco':'')}
    style={{top,'--slot':slot+'px','--gap':gap+'px','--f':mode==='panel'?Math.min(f,Math.max(.8,m.panel/395)):unit,fontSize:Math.max(11,14*fontScale)} as CSSProperties}>
  {docked&&<DockSkin/>}
  <div ref={island} className={'island '+(mode==='clock'?'resting':mode)+(single?' single':'')+(mode==='notice'?' '+next.kind:'')+(mode==='thin'&&pending?' pending':'')+(shortcuts?' shortcuts':'')+(idle&&mode==='clock'&&p.idleFade?' fade':'')+(style==='minimal'?' reduced':'')}
    onDragOver={e=>{if(!e.dataTransfer.types.includes('Files'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';clearTimeout(hide.current);dropping(e.dataTransfer.items.length||1);}}
    onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))hide.current=window.setTimeout(()=>dropping(0),100);}}
    onDrop={e=>{
      e.preventDefault();clearTimeout(hide.current);dropping(0);if(!e.dataTransfer.files.length)return;
      const paths=Array.from(e.dataTransfer.files).map(file=>api.path(file)).filter(Boolean);
      void api.call('drop',{paths,copy:e.ctrlKey}).catch(err=>warn(err.message));
    }}>
    {mode==='drop'?<div className="dropZone"><ArrowDownToLine/><strong>松开以暂存</strong><small>{drop} 个项目</small></div>:
     page?<><Panel inbox={inbox} key={page+quick} state={state} page={page} pinned={pin} onPin={()=>fixed(!pin)} quick={quick} batch={batch} onPage={to=>{show(to);setBatch([]);}} warn={warn}/>
       {toast&&<div className="snack" onClick={()=>notify('')}>{toast}</div>}</>:
     mode==='toast'?<button className="feedback" onClick={()=>open('shelf')}>{toast.startsWith('已')&&<Check/>}{toast}</button>:
     mode==='notice'?<Alert key={next.id} n={next} extra={extra} done={dismiss} choose={work=>push({kind:'choose',work})}/>:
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
       {pending&&mode==='clock'&&<button className="messageBadge" title="查看消息" onClick={()=>open('messages')}><Bell/><i className="messageLight"/></button>}
       {unread&&mode==='clock'&&<button className="reviewBadge" title={'未读反馈 '+state.reviews.unread} onClick={()=>open('reviews')}><i className="reviewLight"/></button>}
       {pinBadge&&<button className="pinBadge" aria-label="管理贴图" onClick={()=>open('pins')}><Pin/>{state.pins.length}</button>}</div>}
  </div>
  {dragging&&<div className={'pinZone'+(dragging.over?' hot':'')}><Pin/><span>松开以悬浮贴图<small>Shift 任意位置贴图 · Esc 取消</small></span></div>}
  <Satellite content={(detached||fused)?companion:null} split={detached} style={style}/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Island/>);
