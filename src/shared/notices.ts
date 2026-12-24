import {clockTime,during,type Conversation,type Notice} from './activities';
import type {DesktopPrefs} from './desktop';

export type Card=Notice & {at:number;id:string};
export function quiet(p:DesktopPrefs,now=new Date()){
  return +now<p.muteUntil||p.dnd&&during(clockTime(now),p.quietFrom,p.quietTo);
}
export function chatMuted(p:DesktopPrefs,app:Conversation,now=new Date()){
  return (app==='企业微信'?!p.wecom:!p.wechat)||quiet(p,now)||
    (app==='微信'&&p.workOnly&&during(clockTime(now),'09:00','18:00'));
}
export class FlashGroups {
  private seen=new Map<Conversation,number>();
  accept(app:Conversation,now:number){
    const prior=this.seen.get(app);
    this.seen.set(app,now);
    return prior===undefined||now-prior>=4000||now<prior;
  }
  clear(app:Conversation){this.seen.delete(app);}
}
export function keyOf(n:Notice){
  switch(n.kind){
    case 'chat':return 'chat/'+n.app+(n.demo?'/demo':'');
    case 'review':return 'review/'+n.items[0].id;
    case 'result':return (n.job.upload?'up/':'down/')+n.job.key;
    case 'choose':return 'choose/'+n.work.title;
    case 'saved':return 'saved/'+n.entry.id;
    case 'reminder':return 'reminder';
  }
}
export function priority(n:Notice){
  if(n.kind==='result')return n.job.status==='done'?5:1;
  return {saved:0,choose:2,reminder:2,review:3,chat:4}[n.kind];
}
export function stamp(n:Notice,at=Date.now()):Card{return {...n,id:keyOf(n),at};}
export function fresh(card:Card,now=Date.now()){
  const keep=card.kind==='chat'?10000:card.kind==='choose'?20000:card.kind==='saved'?5000:30000;
  return now-card.at<keep;
}
export function insertNotice(list:Card[],item:Card,hold=false){
  const head=list[0];
  const keepHead=head&&(hold||head.kind==='choose'||head.kind==='saved'||head.id===item.id);
  const rest=list.filter(c=>c.id!==item.id&&(!keepHead||c!==head)&&fresh(c,item.at));
  if(!keepHead||head.id!==item.id)rest.push(item);
  rest.sort((a,b)=>priority(a)-priority(b));
  if(keepHead)rest.unshift(head.id===item.id?item:head);
  return rest.slice(0,12);
}
export function remember(list:Card[],c:Card){
  if(c.kind==='choose'||c.kind==='saved'||('demo' in c&&c.demo))return list;
  return [c,...list.filter(n=>n.id!==c.id)].slice(0,50);
}
export function category(n:Card){
  switch(n.kind){
    case 'chat':return n.app;
    case 'result':return n.job.upload?'上传':'下载';
    case 'review':return '反馈';
    default:return '日报';
  }
}
