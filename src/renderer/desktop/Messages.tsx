import {useState} from 'react';
import {Bell,MessageCircle,BookOpenCheck,ClipboardCheck,ArrowDownToLine,ArrowUpFromLine,X,CheckCheck,TriangleAlert} from 'lucide-react';
import {category,type Card} from '../../shared/notices';
import type {Page} from '../../shared/desktop';

export type InboxProps={messages:Card[];clear:(id?:string)=>void;unseen:boolean};
export function ChatLogo({icon,green}:{icon?:string;green:boolean}){
  return <span className={'chatLogo'+(green?' green':'')}>
    {icon?<img draggable={false} src={icon} alt=""/>:<MessageCircle/>}
  </span>;
}
function preview(n:Card){
  if(n.kind==='chat')return [n.app,'收到新消息提醒'];
  if(n.kind==='review')return [n.works>1?n.works+' 个作品':n.items[0].title,'已解决 '+n.count+' 项反馈'];
  if(n.kind==='result')return [n.job.title,category(n)+(n.job.status==='done'?'完成':n.job.status==='failed'?'失败':'需要处理')];
  return ['工作日报',n.kind==='reminder'?'今日 '+n.count+' 项工作':'查看日报'];
}
function SourceIcon({n}:{n:Card}){
  if(n.kind==='chat')return <ChatLogo green={n.app==='微信'} icon={n.icon}/>;
  const issue=n.kind==='result'&&n.job.status!=='done';
  const Glyph=issue?TriangleAlert:n.kind==='review'?ClipboardCheck:n.kind==='result'?n.job.upload?ArrowUpFromLine:ArrowDownToLine:BookOpenCheck;
  return <span className={'messageIcon '+(issue?'problem':n.kind)}><Glyph/></span>;
}
function time(at:number){
  const date=new Date(at);
  return (date.toDateString()===new Date().toDateString()?'':date.getMonth()+1+'/'+date.getDate()+' ')+date.toTimeString().slice(0,5);
}
export function Messages({messages,clear,onPage,warn}:InboxProps&{onPage:(p:Page)=>void;warn:(s:string)=>void}){
  const [filter,change]=useState('全部');
  const rows=messages.filter(n=>filter==='全部'||category(n)===filter);
  async function visit(n:Card){
    try{
      if(n.kind==='chat')await window.desk.call('activate',n.app);
      else if(n.kind==='result')await window.desk.call('task',{key:n.job.key,upload:n.job.upload,action:'show'});
      else onPage(n.kind==='review'?'reviews':'reports');
    }catch{warn('无法定位，请打开对应应用查看');}
  }
  return <>
    <header><div><h2>消息中心</h2><small>本次运行 · {messages.length} 条提醒</small></div>
      <span className="spacer"/><button className="simple" disabled={!messages.length} onClick={()=>clear()}><CheckCheck/>全部清除</button>
      <button aria-label="收起" className="round" onClick={()=>void window.desk.call('close')}><X/></button>
    </header>
    <div className="filters messageFilters">{['全部','企业微信','微信','反馈','下载','上传','日报'].map(k=>
      <button key={k} className={k===filter?'active':''} onClick={()=>change(k)}>{k}</button>)}</div>
    {!rows.length?<div className="empty"><Bell/><strong>{filter==='全部'?'暂无新提醒':'暂无'+filter+'提醒'}</strong><small>仅本次运行保留，不读取聊天内容</small></div>:
      <div className="scroll noticeList">{rows.map(n=>{
        const [title,detail]=preview(n);
        return <div key={n.id} className="messageRow">
          <button className="messageTarget" onClick={()=>void visit(n)}><SourceIcon n={n}/>
            <span className="entryText"><strong>{title}</strong><small>{detail}</small></span><time>{time(n.at)}</time>
          </button><button className="clearOne" aria-label={'移除'+title+'提醒'} onClick={()=>clear(n.id)}><X/></button>
        </div>;
      })}</div>}
  </>;
}
