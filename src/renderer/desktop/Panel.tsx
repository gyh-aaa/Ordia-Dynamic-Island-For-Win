import {Bell} from 'lucide-react';
import {Messages,type InboxProps} from './Messages';
import {useState,useEffect,useRef,useMemo, type MouseEvent} from 'react';
import {Archive,ClipboardList,ClipboardPlus,Folder,File,ImageIcon,FileCode2,FolderPlus,FilePlus2,LayoutGrid,List,MoreHorizontal,Star,Pin,PinOff,Search,Check,Trash2,Copy,ArrowLeft,X,Settings2,Inbox,Link,Type,Pause,Play,ChevronRight,PackageOpen} from 'lucide-react';
import {DeskState,DesktopPrefs,Page,ShelfItem} from '../../shared/desktop';
import {ClipboardCheck} from 'lucide-react';
import {Reviews} from './Reviews';
import {PinBoard} from './PinBoard';
import {Reports} from './Reports';
import {BookOpenCheck} from 'lucide-react';
import {Settings} from './Settings';
import QRCode from 'qrcode';

const api=window.desk;
const releaseTipKey='ordia.5.3.releaseTipDismissed';
function ReleaseTip(){
  const [dismissed,dismiss]=useState(()=>localStorage.getItem(releaseTipKey)==='1');
  if(dismissed)return null;
  return <aside className="pinTip">
    <ClipboardCheck aria-hidden="true"/>
    <div><strong>5.3 新功能 · 智能吸顶与消息中心</strong>
      <small>窗口最大化时任务自动收成单行。点「消息」查看近期提醒。</small>
    </div>
    <button className="round" title="不再提示" aria-label="不再提示" onClick={()=>{
      dismiss(true);localStorage.setItem(releaseTipKey,'1');
    }}><X/></button>
  </aside>;
}
const labels={image:'图片',file:'文件',folder:'文件夹',xml:'XML',json:'JSON',path:'路径',color:'颜色',link:'网址',text:'文本'};
const title={messages:'消息中心',reviews:'反馈复测',pins:'桌面贴图',reports:'工作日报',shelf:'文件暂存',history:'剪贴板',settings:'桌面设置'};
function displayName(row:ShelfItem,compact:boolean){
  if(row.detail&&row.kind==='image')return '截图 · '+new Date(row.time).toLocaleTimeString('zh-CN',{hour12:false});
  return compact&&row.name.length>14?row.name.slice(0,6)+'…'+row.name.slice(-7):row.name;
}
const sourceName=(app:string)=>({wxwork:'企业微信',wecom:'企业微信',wechat:'微信',weixin:'微信',explorer:'资源管理器'} as Record<string,string>)[app.toLowerCase()]||app;
const bytes=(n:number)=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
function ago(time:number){
  const minutes=Math.floor((Date.now()-time)/60000);
  return minutes<1?'刚刚':minutes<60?minutes+' 分钟前':new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
}
export function Thumb({item,large=false}:{item:ShelfItem;large?:boolean}){
  const [src,set]=useState('');
  const ref=useRef<HTMLSpanElement>(null);
  useEffect(()=>{
    if(item.kind!=='image'||item.missing)return;
    let epoch=0;
    const observer=new IntersectionObserver(entries=>{
      const request=++epoch;
      if(entries[entries.length-1]?.isIntersecting){
        api.call('thumb',{ids:[item.id],large}).then(v=>request===epoch&&set(v)).catch(()=>{});
      }else if(!large)set('');
    },{rootMargin:'100px'});
    observer.observe(ref.current!);
    return ()=>{epoch++;observer.disconnect();};
  },[item.id,large,item.missing]);
  const symbol=item.kind==='folder'||item.kind==='path'?Folder:item.kind==='link'?Link:item.kind==='image'?ImageIcon:
    /\.zip$/i.test(item.name)?Archive:/\.(xml|js|ts|json|py)$/i.test(item.name)||item.kind==='xml'||item.kind==='json'?FileCode2:item.paths.length?File:Type;
  const Glyph=symbol;
  return <span className={'thumb '+(item.paths.length?'disk ':'')+(symbol===Archive?'zip':item.kind)} ref={ref}>
    {src?<img draggable={false} src={src}/>:item.kind==='color'?<span style={{background:item.text?.trim()}}/>:<Glyph strokeWidth={1.6}/>}</span>;
}
export function drag(e:React.DragEvent,ids:string[]){
  e.preventDefault();e.stopPropagation();api.drag(ids,e.shiftKey);
}
function pretty(row:ShelfItem) {
  const s=row.text||'';
  if(row.kind==='json')return JSON.stringify(JSON.parse(s),null,2);
  if(row.kind==='color'){
    const ctx=document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle=s.trim();ctx.fillRect(0,0,1,1);
    const rgb=Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3));
    return /^#/.test(s.trim())?'rgb('+rgb.join(', ')+')':'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join('');
  }
  const doc=new DOMParser().parseFromString(s,'application/xml');
  if(doc.querySelector('parsererror'))throw Error('XML 格式有误');
  function indent(node:Element,level:number){
    if(!node.children.length||Array.from(node.childNodes).some(n=>n.nodeType===3&&n.textContent?.trim()||n.nodeType===4))return;
    for(const child of Array.from(node.childNodes)){
      if(child.nodeType===3){node.removeChild(child);continue;}
      node.insertBefore(doc.createTextNode('\n'+'  '.repeat(level+1)),child);
      if(child instanceof Element||child.nodeType===1)indent(child as Element,level+1);
    }
    node.appendChild(doc.createTextNode('\n'+'  '.repeat(level)));
  }
  indent(doc.documentElement,0);
  return (s.match(/^\s*<\?xml.*?\?>/)?.[0]||'')+new XMLSerializer().serializeToString(doc);
}
type Props={inbox:InboxProps;state:DeskState;page:Page;quick:boolean;pinned:boolean;batch:string[];onPin:()=>void;onPage:(p:Page)=>void;warn:(s:string)=>void};
export function Panel({inbox,state,page,quick,pinned,batch,onPin,onPage,warn}:Props){
  const history=page==='history', shelf=page==='shelf';
  const [search,setSearch]=useState(''),[filter,setFilter]=useState(batch.length?'本组':'全部');
  const [sel,set]=useState<string[]>([]),[menu,showMenu]=useState(false),[confirm,ask]=useState(false);
  const [list,toggle]=useState(false),[multi,select]=useState(false),[limit,more]=useState(80);
  const [view,preview]=useState<ShelfItem>(),[content,setContent]=useState(''),[qr,setQR]=useState('');
  const query=useRef<HTMLInputElement>(null),container=useRef<HTMLDivElement>(null);
  const anchor=useRef('');
  const rows=useMemo(()=>{
    if(!history&&!shelf)return [];
    const source=shelf?state.shelf:state.clips;
    return source.filter(r=>{
      if(filter==='本组'&&!batch.includes(r.id))return false;
      if(filter==='收藏'&&!r.pinned)return false;
      if(filter==='图片'&&r.kind!=='image')return false;
      if(filter==='文件'&&(!r.paths.length||r.kind==='image'))return false;
      if(filter==='文本'&&!r.text)return false;
      return !search||[r.name,r.text,r.source,...r.paths].join(' ').toLowerCase().includes(search.toLowerCase());
    });
  },[state.shelf,state.clips,shelf,history,search,filter,batch]);
  const chosen=rows.filter(r=>sel.includes(r.id)), current=chosen[0]||rows[0];
  const ids=chosen.length?chosen.map(r=>r.id):current?[current.id]:[];
  const allFiles=chosen.length?chosen.every(i=>i.paths.length):!!current?.paths.length;
  const canStick=chosen.length?chosen.every(r=>r.kind==='image'&&!r.missing):current?.kind==='image'&&!current.missing;
  const selection=chosen.length?chosen:rows;
  const total=selection.reduce((n,row)=>n+row.size,0);
  const close=()=>api.call('close');
  // Preferences must never include the current list selection.
  const updatePrefs=(patch:Partial<DesktopPrefs>)=>{
    void api.call('set',patch).catch(e=>warn(e.message));
  };
  const run=(method:string,args:any={})=>{
    showMenu(false);ask(false);
    return api.call(method,{ids,...args}).catch(e=>warn(e.message));
  };
  function showPreview(row:ShelfItem){
    showMenu(false);set([row.id]);preview(row);setContent('');setQR('');
  }
  useEffect(()=>{
    let alive=true;
    if(view&&view.kind!=='image')api.call('preview',{ids:[view.id]}).then(v=>{if(alive)setContent(v);}).catch(e=>warn(e.message));
    return ()=>{alive=false;};
  },[view]);
  useEffect(()=>{if(history&&(quick||!batch.length))query.current?.focus();},[history]);
  useEffect(()=>{set([]);more(80);container.current?.scrollTo(0,0);},[search,filter]);
  function pick(e:MouseEvent,row:ShelfItem,index:number){
    if(e.shiftKey&&anchor.current){
      const from=Math.max(0,rows.findIndex(i=>i.id===anchor.current));
      set(rows.slice(Math.min(from,index),Math.max(from,index)+1).map(r=>r.id));return;
    }
    anchor.current=row.id;
    if(multi||e.ctrlKey)set(sel.includes(row.id)?sel.filter(id=>id!==row.id):[...sel,row.id]);
    else if(quick)void run('paste',{ids:[row.id]});
    else set([row.id]);
  }
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.defaultPrevented)return;
      if(e.key==='Escape'){
        if(confirm)ask(false);else if(menu)showMenu(false);else if(view)preview(undefined);else if(search)setSearch('');else close();
        return;
      }
      if((!history&&!shelf)||menu||confirm||!current)return;
      const input=e.target instanceof HTMLInputElement;
      if(input&&(search||!chosen.length)&&[' ','Delete'].includes(e.key))return;
      if(e.ctrlKey&&input&&(search||window.getSelection()?.toString()))return;
      const action=history?'paste':'launch';
      if(e.key==='Enter')void run(e.ctrlKey?'copy':action,{mode:e.shiftKey?'plain':undefined});
      else if(e.ctrlKey&&e.key.toLowerCase()==='a')set(rows.map(r=>r.id));
      else if(e.ctrlKey&&e.key.toLowerCase()==='c'&&!window.getSelection()?.toString())void run('copy');
      else if(e.ctrlKey&&e.key.toLowerCase()==='d')void run('pin');
      else if(e.key==='Delete'&&chosen.length)ask(true);
      else if(e.key===' ')view?preview(undefined):showPreview(current);
      else if(e.altKey&&Number(e.key)&&rows[Number(e.key)-1])void run('paste',{ids:[rows[Number(e.key)-1].id]});
      else if(['ArrowUp','ArrowDown'].includes(e.key)){
        const idx=Math.min(rows.length-1,Math.max(0,rows.indexOf(current)+(e.key==='ArrowDown'?1:-1)));
        set([rows[idx].id]);more(Math.max(limit,idx+1));
        requestAnimationFrame(()=>container.current?.children[idx]?.scrollIntoView({block:'nearest'}));
        if(view)showPreview(rows[idx]);
      }else return;
      e.preventDefault();
    }
    window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);
  });
  function toggleAll(){set(chosen.length===rows.length?[]:rows.map(i=>i.id));}
  const iconButton=(label:string,icon:React.ReactNode,click:()=>void)=> <button title={label} aria-label={label} className="round" onClick={click}>{icon}</button>;
  const options=[
    ...(shelf?[['添加文件','pick'],['添加文件夹','folder'],['从剪贴板添加','current']]:[]),
    ...(current?[
      ...(canStick?[['贴到桌面','stick'],...(ids.length===2?[['双图对比','compare']]:[])]:[]),
      ...(history&&current.text&&current.text.trim().length<=512&&!/[\r\n]/.test(current.text.trim())?[['记录日报','reportPick']]:[]),
      ...(history?[['粘贴','paste'],['粘贴纯文本','plain'],['加入暂存','stash']]:[['打开','launch']]),
      ['复制','copy'],[current.pinned?'取消固定':'固定到顶部','pin'],['预览','preview'],
      ...(allFiles?[['复制文件','files'],['复制完整路径','path'],['打开所在位置','reveal'],['打包到暂存','zip']]:[]),
      ...(current.kind==='image'?[['复制图片内容','image']]:[]),
      ...(current.kind==='link'?[['打开网址','launch'],['生成二维码','qr']]:[]),
      ...(current.kind==='path'?[['打开路径','launch']]:[]),
      ...(['xml','json','color'].includes(current.kind)?[[current.kind==='color'?'转换颜色并复制':'格式化并复制','format']]:[]),
      ...(chosen.length>1&&chosen.every(r=>r.kind==='image')?[['批量保存','savePictures']]:
        chosen.length<=1&&current.kind!=='folder'?[['另存为','save']]:[]),
      ['全选','all'],['移除所选','delete'],['清空未固定项','clear']
    ]:[])
  ];
  function option(cmd:string){
    showMenu(false);
    if(!current&&!['pick','folder','current'].includes(cmd))return;
    switch(cmd){
      case 'all':toggleAll();break;
      case 'preview':showPreview(current);break;
      case 'qr':showPreview(current);QRCode.toDataURL(current.text!,{width:280}).then(setQR).catch(()=>warn('链接过长'));break;
      case 'folder':void run('pick',{folder:true});break;
      case 'clear':set(rows.filter(i=>!i.pinned).map(i=>i.id));ask(true);break;
      case 'delete':set(ids);ask(true);break;
      case 'format':try{void run('text',{text:pretty(current)});}catch{warn('无法格式化，请检查内容');}break;
      case 'image':case 'files':case 'path':void run('copy',{mode:cmd});break;
      case 'plain':void run('paste',{mode:cmd});break;
      default:void run(cmd);
    }
  }
  if(view)return <div className="panel">
    <header>{iconButton('返回',<ArrowLeft/>,()=>preview(undefined))}<strong>{view.name}</strong>{iconButton('关闭',<X/>,close)}</header>
    <div className="preview scroll" draggable={view.kind==='image'} onDragStart={e=>{if(view.kind==='image')drag(e,[view.id]);}}>{qr?<img src={qr}/>:view.kind==='image'?<Thumb item={view} large/>:<pre>{content}</pre>}</div>
    <footer>{view.kind==='image'&&<button onClick={()=>run('stick',{ids:[view.id]})}><Pin/>贴到桌面</button>}<button onClick={()=>run('copy')}>复制</button>{view.kind!=='folder'&&<button onClick={()=>run('save')}>另存为</button>}{history&&<button onClick={()=>run('stash')}>加入暂存</button>}</footer>
  </div>;
  return <div className={'panel '+(quick?'quick':'')}>
    {page==='messages'?<Messages {...inbox} onPage={onPage} warn={warn}/>:page==='reviews'?<Reviews state={state} warn={warn}/>:page==='reports'?<Reports state={state} warn={warn}/>:<>
    <header><div><h2>{quick?'快速粘贴':title[page]}</h2>
      {page==='pins'?<small>{state.pins.length} 张</small>:page!=='settings'&&<small>{chosen.length?'已选 '+chosen.length:rows.length+' 项'}{shelf&&total?' · '+bytes(total):''}</small>}</div>
      <span className="spacer"/>
      {shelf&&iconButton(list?'网格视图':'列表视图',list?<LayoutGrid/>:<List/>,()=>toggle(!list))}
      {history&&state.prefs.record&&iconButton('暂停记录',<Pause/>,()=>updatePrefs({record:false}))}
      {page!=='pins'&&page!=='settings'&&<button className="simple" onClick={()=>{select(!multi);set([]);}}>{multi?'完成':'选择'}</button>}
      {!quick&&iconButton(pinned?'取消固定窗口':'固定窗口',pinned?<PinOff/>:<Pin/>,onPin)}
      {page!=='pins'&&page!=='settings'&&iconButton('更多操作',<MoreHorizontal/>,()=>showMenu(true))}
      {iconButton('收起',<X/>,close)}
    </header>
    {page==='pins'?<PinBoard state={state} warn={warn}/>:page==='settings'?<Settings state={state} change={updatePrefs}/>:<>
      {history&&!state.prefs.record&&<div className="optin"><span>历史记录已关闭<small>{state.prefs.reports?'作品名识别仍开启，可在设置中关闭':'开启后，新复制的内容保存在本机'}</small></span><button onClick={()=>updatePrefs({record:true})}><Play/>开启记录</button></div>}
      {(shelf||history&&state.prefs.record)&&!multi&&<ReleaseTip/>}
      {(history||list||state.shelf.length>9)&&<div className="search"><Search/><input ref={query} value={search} placeholder={history?'搜索剪贴板':'搜索文件或路径'} onChange={e=>setSearch(e.target.value)}/></div>}
      {history&&<div className="filters">{[...(batch.length?['本组']:[]),'全部','文本','图片','文件','收藏'].map(f=><button key={f} className={filter===f?'active':''} onClick={()=>setFilter(f)}>{f}</button>)}</div>}
      {rows.length===0?<div className="empty">
        {shelf?<PackageOpen/>:<ClipboardList/>}<strong>{search?'没有匹配内容':shelf?'拖入文件或文件夹':'这里会显示复制过的内容'}</strong>
        {shelf&&<div><button onClick={()=>run('pick')}><FilePlus2/>选文件</button><button onClick={()=>run('pick',{folder:true})}><FolderPlus/>选文件夹</button></div>}
      </div>:<div ref={container} className={'scroll items '+(history||list?'rows':'grid')} onScroll={e=>{
        const el=e.currentTarget;if(el.scrollTop+el.clientHeight>el.scrollHeight-80&&limit<rows.length)more(limit+80);
      }}>
        {rows.slice(0,limit).map((row,i)=>{
          const checked=sel.includes(row.id);
          return <div key={row.id} className={'entry '+(checked||quick&&!sel.length&&i===0?'selected ':'')+(row.missing?'missing':'')} title={row.paths.join('\n')||row.name}
            draggable={!!row.paths.length&&!row.missing} onDragStart={e=>drag(e,checked?ids:[row.id])}
            onClick={e=>pick(e,row,i)} onDoubleClick={()=>{if(!quick&&!multi)void run(history?'paste':'launch',{ids:[row.id]});}}
            onContextMenu={e=>{e.preventDefault();if(!checked)set([row.id]);showMenu(true);}}>
            <Thumb item={row}/><span className="entryText"><strong>{displayName(row,shelf&&!list)}</strong>
              <small>{row.missing?'路径失效':history?[sourceName(row.source)||labels[row.kind],row.detail,ago(row.time)].filter(Boolean).join(' · '):row.paths[0]}</small></span>
            {!multi&&row.kind==='image'&&!row.missing&&(history||list)&&<button className="simple stickItem" title="贴到桌面" onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();void run('stick',{ids:[row.id]});}}><Pin/></button>}
            {multi?<span className="check">{checked&&<Check/>}</span>:history?
              <button title="收藏" className={row.pinned?'favorite':'simple'} onClick={e=>{e.stopPropagation();void run('pin',{ids:[row.id]});}}><Star/></button>:
              row.pinned?<Pin className="marker"/>:null}
          </div>;
        })}
      </div>}
      {multi||chosen.length?<footer>
        {multi&&<button onClick={toggleAll}>全选</button>}
        {chosen.length>0&&<>
          <button onClick={()=>run('copy')}><Copy/>复制</button>
          {canStick&&<button onClick={()=>run('stick')}>贴图</button>}
          {canStick&&chosen.length===2&&<button onClick={()=>run('compare')}>双图对比</button>}
          {history?<button onClick={()=>run('stash')}>暂存</button>:<button onClick={()=>run('zip')}>打包</button>}
          {chosen.length===1&&<button onClick={()=>showPreview(current)}>预览</button>}
          {history&&chosen.length===1&&<button onClick={()=>run('paste')}>粘贴</button>}
          {iconButton('移除',<Trash2/>,()=>ask(true))}
        </>}
      </footer>:history&&filter==='本组'&&rows.length?<footer>
        <button onClick={()=>run('stick',{ids:rows.map(r=>r.id)})}>整组贴图</button>
        <button onClick={()=>run('savePictures',{ids:rows.map(r=>r.id)})}>保存本组</button>
        <button onClick={()=>run('stash',{ids:rows.map(r=>r.id)})}>全部暂存</button>
        <button onClick={()=>run('zip',{ids:rows.map(r=>r.id)})}>打包</button>
      </footer>:shelf&&rows.length>0?<footer>
        <button onClick={()=>run('pick')}><FilePlus2/>添加</button><button onClick={()=>run('current')}><ClipboardPlus/>剪贴板</button>
        <button onClick={toggleAll}>全选</button>
      </footer>:null}
    </>}
    </>}
    {!quick?<nav>{([['shelf','暂存',Inbox],['history','剪贴板',ClipboardList],['reports','日报',BookOpenCheck],['pins','贴图',Pin],['reviews','复测',ClipboardCheck],...(state.prefs.center?[['messages','消息',Bell] as const]:[]),['settings','设置',Settings2]] as const).map(([id,label,Glyph])=>
      <button key={id} className={page===id?'active':''} onClick={()=>onPage(id)}><Glyph/><span>{label}</span>{id==='messages'&&inbox.unseen&&<i className="messageLight"/>}{id==='reviews'&&state.reviews.unread>0&&<i className="reviewLight"/>}</button>)}</nav>:
      <small className="hint">↑ ↓ 选择　Enter 粘贴　Ctrl + Enter 复制　Esc 关闭</small>}
    {menu&&<div className="veil" onClick={()=>showMenu(false)}><div className="options scroll" onClick={e=>e.stopPropagation()}>
      {current&&<small>{current.name}</small>}{options.map(([label,cmd])=><button key={cmd} disabled={cmd==='clear'&&rows.every(r=>r.pinned)||cmd==='plain'&&!current?.text} onClick={()=>option(cmd)}>{label}<ChevronRight/></button>)}
    </div></div>}
    {confirm&&<div className="veil"><div className="confirm"><h2>移除 {chosen.length} 项？</h2>
      <p>原文件会保留。仅由工具保存且没有其他引用的临时副本将被清理。</p>
      <footer><button onClick={()=>ask(false)}>取消</button><button className="warn" disabled={!chosen.length} onClick={()=>{void run('remove',{ids:chosen.map(i=>i.id)});set([]);}}>移除</button></footer>
    </div></div>}
  </div>;
}
