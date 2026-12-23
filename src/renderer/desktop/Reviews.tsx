import {useEffect,useState} from 'react';
import {Check,CheckCheck,ClipboardCheck,Copy,RefreshCw,Trash2,X} from 'lucide-react';
import type {ReviewItem} from '../../shared/activities';
import type {DeskState} from '../../shared/desktop';
import {platformName} from '../task-status';
import {Artwork} from './Live';

const tabs=['待复测','待处理','已复测','全部'];
function time(at:number){
  return new Date(at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
}
export function Reviews({state,warn}:{state:DeskState;warn:(message:string)=>void}){
  const s=state.reviews;
  const [rows,setRows]=useState<ReviewItem[]>([]),[tab,filter]=useState(0);
  const [busy,setBusy]=useState(false),[confirm,ask]=useState(false);
  useEffect(()=>{
    let alive=true;
    window.desk.call('reviews').then(items=>{if(alive)setRows(items);}).catch(e=>warn(e.message));
    return ()=>{alive=false;};
  },[s.revision]);
  async function run(cmd:string,id?:string){
    if(cmd==='refresh')setBusy(true);
    try{await window.desk.call('review',{cmd,id});}
    catch(e){warn((e as Error).message);}
    finally{if(cmd==='refresh')setBusy(false);}
  }
  const visible=rows.filter(r=>tab===0?r.count>0&&!r.doneAt:tab===1?r.open>0&&!r.doneAt:tab===2?!!r.doneAt:true);
  const status=busy?'正在检查反馈…':s.error||(!s.checked?'等待首次同步':'上次检查 '+time(s.checked));
  return <>
    <header className="reviewHeader"><div><h2>反馈复测</h2><small>{status}</small></div>
      <div className="spacer"/>
      {!!s.unread&&<button className="simple" onClick={()=>run('readAll')} title="全部已读"><CheckCheck/>全部已读</button>}
      <button className="round" title="检查反馈" disabled={busy} onClick={()=>run('refresh')}><RefreshCw/></button>
      <button className="round" title="收起" onClick={()=>window.desk.call('close')}><X/></button>
    </header>
    <div className="filters reviewTabs">{tabs.map((name,i)=><button key={i} className={tab===i?'active':''} onClick={()=>filter(i)}>{name}{i===0&&s.waiting>0?' '+s.waiting:''}</button>)}
      <div className="spacer"/>{tab===2&&!!visible.length&&<button className="warn" onClick={()=>ask(true)} title="清理已复测"><Trash2/></button>}
    </div>
    {visible.length?<div className="scroll reviewList" key={tab}>{visible.map(r=>{
      const detail=r.doneAt?'已复测 '+r.count+' 项':r.count?(r.open?'已解决 '+r.count+' 项 · 剩余 '+r.open+' 项':'全部已解决 · '+r.resolved+' 项'):'待处理 '+r.open+' 项';
      return <div className="reviewRow" key={r.id}>
        <div className="reviewArt"><Artwork src={r.cover} fallback={<ClipboardCheck/>}/>{r.unread&&<i/>}</div>
        <button className="entryText" title={r.title+' · 打开工作台'} onClick={()=>run('visit',r.id)}>
          <strong>{r.title}</strong>
          <small>{platformName[r.platform]} · <span title={r.resolved+' 项已解决'} className={r.doneAt?'':r.open?'amber':'mint'}>{detail}</span></small>
          <small>{r.doneAt?'复测于 ':r.count?'发现于 ':'更新于 '}{time(r.doneAt||r.at)}{r.missing?' · 暂不可用':''}</small>
        </button>
        <button className="round" title="复制作品名" onClick={()=>run('copy',r.id)}><Copy/></button>
        {!r.doneAt&&r.count>0?<><button className="pillBtn reviewGo" onClick={()=>run('visit',r.id)}>去复测</button>
          <button className="round finishReview" title="标记已复测" onClick={()=>run('done',r.id)}><Check/></button></>:
          <button className="pillBtn" onClick={()=>run('visit',r.id)}>查看作品</button>}
      </div>;
    })}</div>:<div className="empty reviewEmpty"><ClipboardCheck/>
      <strong>{['暂无待复测作品','暂无待处理问题','暂无复测历史','暂无反馈记录'][tab]}</strong>
      <small>{s.error?'上次记录已保留，点击右上角重试':!state.prefs.feedbackAuto?'自动检查已关闭，可手动刷新':tab===0?'检测到新解决的问题后会出现在这里':'按作品和平台分别记录'}</small>
    </div>}
    <small className="hint">{tab===2?'仅保存在本机':state.prefs.feedbackAuto?'每 '+state.prefs.feedbackInterval+' 秒检查 · 复测标记仅保存在本机':'自动检查已关闭 · 可在设置中开启'}</small>
    {confirm&&<div className="veil"><div className="confirm"><h2>清理已复测记录？</h2>
      <p>只清理本机复测历史，工作台反馈和待复测记录会保留。</p>
      <footer><button onClick={()=>ask(false)}>取消</button><button className="warn" onClick={()=>{ask(false);void run('clear');}}>清理</button></footer>
    </div></div>}
  </>;
}
