import {useEffect,useRef,useState} from 'react';
import {BookOpenCheck,ChevronLeft,ChevronRight,Copy,GripVertical,Plus,MoreHorizontal,Pencil,Trash2,X,Check} from 'lucide-react';
import {advance,caption,dateKey,Entry,labels,line,week} from '../../shared/activities';
import type {DeskState} from '../../shared/desktop';

const colors=['#ff9748','#55da9f','#9390ff','#ff6369','#90ccff'];
export const dot=(i:number)=><i className="brandDot" style={{background:colors[i]||colors[4]}}/>;
export function Brands({choose,value}:{choose:(brand:number)=>void;value?:number}){
  return <div className="brandGrid">{labels.map((label,i)=><button key={label} className={value===i?'active':''} onClick={()=>choose(i)}>{dot(i)}{label}</button>)}</div>;
}
const today=()=>dateKey();
type Props={state:DeskState;warn:(s:string)=>void};
export function Reports({state,warn}:Props){
  const [tab,setTab]=useState(0),[day,tick]=useState(today),[start,from]=useState(today),[end,to]=useState(today);
  const [rows,list]=useState<Entry[]>([]),[selected,pick]=useState<string[]>([]),[multi,select]=useState(false);
  const [draft,edit]=useState<Partial<Entry>>(),[clear,ask]=useState(false),[menu,show]=useState(false),[rev,reload]=useState(0);
  const drag=useRef('');
  const [a,b]=tab===0?[day,day]:tab===1?week(start):[start,end];
  const range={start:a,end:b};
  const target=multi?{...range,selected}:range;
  function refresh(){reload(n=>n+1);edit(undefined);ask(false);show(false);pick([]);select(false);}
  async function run(cmd:string,arg:object,reset=false){
    try{await window.desk.call('report'+cmd,arg);if(reset)refresh();}
    catch(e){warn((e as Error).message);}
  }
  useEffect(()=>{
    const t=setInterval(()=>tick(today()),10000);
    return ()=>clearInterval(t);
  },[]);
  useEffect(()=>{
    let alive=true;pick([]);select(false);
    if(!a||!b||a>b){list([]);return;}
    list([]);
    window.desk.call('reportRows',range).then(data=>{if(alive)list(data);}).catch(e=>warn(e.message));
    return ()=>{alive=false;};
  },[a,b,rev,tab]);
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.key!=='Escape'||!(clear||draft||menu||multi))return;
      e.preventDefault();e.stopPropagation();
      if(clear)ask(false);else if(draft)edit(undefined);else if(menu)show(false);else select(false);
    }
    window.addEventListener('keydown',key,true);return ()=>window.removeEventListener('keydown',key,true);
  },[clear,draft,menu,multi]);
  function shift(n:number){
    const date=advance(a,tab===1?n*7:n);
    from(date);to(date);
  }
  function reorder(id:string){
    const order=rows.map(x=>x.id),i=order.indexOf(drag.current),j=order.indexOf(id);
    drag.current='';
    if(i<0||j<0||i===j)return;
    order.splice(i,1);order.splice(j,0,rows[i].id);
    void run('Order',{day:a,order},true);
  }
  const counts=labels.map((_,i)=>rows.filter(r=>r.brand===i).length);
  return <>
    <header><div><h2>工作日报</h2><small>{multi?'已选 '+selected.length+' 项':rows.length+' 项工作 · '+new Set(rows.map(r=>r.day)).size+' 个记录日'}</small></div>
      <div className="spacer"/>
      <button className="simple" onClick={()=>{select(!multi);pick([]);}}>{multi?'取消':'选择'}</button>
      <button className="round" aria-label="新增记录" onClick={()=>edit({title:'',brand:-1,day:day>=a&&day<=b?day:a})}><Plus/></button>
      <button className="round" aria-label="日报选项" onClick={()=>show(true)}><MoreHorizontal/></button>
      <button className="round" aria-label="收起" onClick={()=>window.desk.call('close')}><X/></button>
    </header>
    <div className="filters dates">
      {['今日','本周','历史'].map((v,i)=><button key={v} className={tab===i?'active':''} onClick={()=>{setTab(i);from(day);to(day);}}>{tab===1&&i===1&&a!==week(day)[0]?'按周':v}</button>)}
      <div className="spacer"/>
      {tab!==2&&<>{tab===1&&<button aria-label="上一周" onClick={()=>shift(-1)}><ChevronLeft/></button>}<small>{tab?caption(a).slice(0,5)+' — '+caption(b).slice(0,5):caption(day)}</small>
      {tab===1&&<button aria-label="下一周" onClick={()=>shift(1)}><ChevronRight/></button>}</>}
    </div>
    {tab===2&&<div className="dateRange"><input aria-label="起始日期" type="date" value={start} onChange={e=>{const d=e.target.value;if(start===end)to(d);from(d);}}/>至<input aria-label="结束日期" type="date" value={end} onChange={e=>to(e.target.value)}/></div>}
    <div className="scroll journal">
      {tab!==0&&rows.length>0&&<div className="totals">{counts.map((n,i)=><span title={labels[i]} key={i}>{dot(i)}{['小米','OPPO','荣耀','华为'][i]} <b>{n}</b></span>)}</div>}
      {rows.map((r,i)=><div key={r.id}>
        {a!==b&&r.day!==rows[i-1]?.day&&<small className="groupDate">{caption(r.day)} · {rows.filter(x=>x.day===r.day).length} 项</small>}
        <div className="reportRow" draggable={a===b&&!multi} onDragStart={e=>{drag.current=r.id;e.dataTransfer.setData('application/x-journal',r.id);e.dataTransfer.effectAllowed='move';}} onDragEnd={()=>drag.current=''}
          onDragOver={e=>{if(drag.current){e.preventDefault();e.stopPropagation();}}} onDrop={e=>{if(drag.current){e.preventDefault();e.stopPropagation();reorder(r.id);}}}>
          {a===b&&!multi&&<GripVertical/>}
          <button className="rTitle" title={line(r)} onClick={()=>multi?pick(selected.includes(r.id)?selected.filter(x=>x!==r.id):[...selected,r.id]):edit(r)}>
            {multi?<span className="check">{selected.includes(r.id)&&<Check/>}</span>:dot(r.brand)}<span>{line(r)}</span>
          </button>
          <small>{new Date(r.at).toTimeString().slice(0,5)}</small>
          {!multi&&<><button title="复制此条" onClick={()=>run('Copy',{...range,selected:[r.id]})}><Copy/></button>
          <button title="编辑" onClick={()=>edit(r)}><Pencil/></button></>}
        </div>
      </div>)}
      {!rows.length&&<div className="empty"><BookOpenCheck/><strong>{a>b?'请选择有效的日期范围':'还没有工作记录'}</strong>
      <small>{state.prefs.reports?'复制工作台作品名，或点击右上角 ＋ 添加':'可在设置中开启「复制作品名时提示日报」'}</small>
      <small>{state.catalog?'已同步 '+state.catalog+' 个作品名':'请先在工作台刷新作品列表'}</small></div>}
    </div>
    <button className="primary" disabled={multi?!selected.length:!rows.length} onClick={()=>run('Copy',target)}><Copy/>{multi?'复制所选记录':tab===0?'复制今日日报':tab===1?a===week(day)[0]?'复制本周周报':'复制该周周报':'复制所选日期记录'}</button>
    {menu&&<div className="veil" onClick={()=>show(false)}><div className="options scroll">
      <button onClick={()=>run('Export',{...range,xlsx:true})}>导出 Excel</button>
      <button onClick={()=>run('Export',range)}>导出 JSON</button>
      <button onClick={()=>run('Export',{start:'0001-01-01',end:'9999-12-31'})}>备份所有记录</button>
      <button className="warn" disabled={!rows.length||a!==b} onClick={()=>ask(true)}>清空当天</button>
    </div></div>}
    {draft&&<div className="veil"><div className="confirm scroll editReport">
      <header><h2>{draft.id?'修改':'新增'}记录</h2><div className="spacer"/><button className="round" onClick={()=>edit(undefined)}><X/></button></header>
      <input placeholder="作品名或其他工作内容" autoFocus value={draft.title} maxLength={1000} onChange={e=>edit({...draft,title:e.target.value})}/>
      <input type="date" value={draft.day} onChange={e=>edit({...draft,day:e.target.value})}/>
      <Brands value={draft.brand} choose={brand=>edit({...draft,brand:brand===draft.brand?-1:brand})}/>
      <footer>{draft.id&&<button className="warn" onClick={()=>ask(true)}><Trash2/>删除</button>}
      <button className={draft.brand===-1?'active':''} onClick={()=>edit({...draft,brand:-1})}>不加平台</button>
      <button disabled={!draft.title?.trim()||!draft.day} onClick={()=>run('Save',draft,true)}>保存</button></footer>
    </div></div>}
    {clear&&<div className="veil"><div className="confirm"><p>{draft?'删除这条记录？':'清空 '+a+' 的 '+rows.length+' 条记录？'}</p><footer>
      <button onClick={()=>ask(false)}>取消</button><button className="warn" onClick={()=>draft?run('Delete',{id:draft.id},true):run('Clear',{day:a},true)}>确认删除</button></footer></div></div>}
  </>;
}
