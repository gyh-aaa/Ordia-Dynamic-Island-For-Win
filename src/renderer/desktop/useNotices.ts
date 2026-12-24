import {useEffect,useRef,useState} from 'react';
import type {DeskEvent,DeskState,Page} from '../../shared/desktop';
import type {Notice} from '../../shared/activities';
import {type Card,insertNotice,remember,stamp,chatMuted,quiet,fresh} from '../../shared/notices';

export function useNotices(state:DeskState|undefined,page:Page|undefined,entry:boolean){
  const [queue,update]=useState<Card[]>([]);
  const [messages,save]=useState<Card[]>([]);
  const [seen,read]=useState(0);
  const p=state?.prefs;
  const next=queue[0];
  const dismiss=()=>update(q=>q.filter(n=>n.id!==next?.id));
  const clear=(id?:string)=>{
    const keep=(n:Card)=>n.id!==id&&!!id;
    save(rows=>rows.filter(keep));
    update(rows=>rows.filter(n=>n.kind==='choose'||n.kind==='saved'||keep(n)));
  };
  const push=(n:Notice)=>{
    const card=stamp(n);
    if(p?.center)save(rows=>remember(rows,card));
    if((page==='messages'&&n.kind!=='choose'&&n.kind!=='saved')||(n.kind==='review'&&page==='reviews'))return;
    if(p&&quiet(p)&&!('demo' in n&&n.demo)&&n.kind!=='choose'&&n.kind!=='saved')return;
    if(n.kind==='chat'&&!n.demo&&p?.quietTabs&&state?.scene==='strip'&&p.center)return;
    update(rows=>insertNotice(rows,card,entry));
  };
  const receive=useRef<(e:DeskEvent)=>void>(()=>{});
  receive.current=e=>{
    if(e.type==='notice')push(e.notice);
    if(e.type==='suspend')update([]);
    if(e.type==='clearChat')clear('chat/'+e.app);
    if(e.type==='chatIcon'){
      const change=(rows:Card[])=>rows.map(n=>n.kind==='chat'&&n.app===e.app?{...n,icon:e.icon}:n);
      update(change);save(change);
    }
  };
  useEffect(()=>{
    if(!p)return;
    if(!p.center)save([]);
    const allowed=(n:Card)=>n.kind==='chat'?(n.demo||(n.app==='微信'?p.wechat:p.wecom)):
      n.kind==='result'?p.tasks:n.kind==='review'?p.feedbackAlerts||n.demo:n.kind==='reminder'?p.reminder:true;
    save(rows=>rows.filter(allowed));
    update(rows=>rows.filter(n=>allowed(n)&&(
      n.kind==='chat'?(n.demo||!chatMuted(p,n.app)):
      n.kind==='review'?(n.demo||state.reviews.unread&&page!=='reviews'&&!quiet(p)):true)));
  },[p?.center,p?.wechat,p?.wecom,p?.tasks,p?.feedbackAlerts,p?.reminder,p?.dnd,p?.quietFrom,p?.quietTo,p?.muteUntil,p?.workOnly,state?.reviews.unread,page]);
  useEffect(()=>{
    if(page==='messages'){
      read(Date.now());
      update(rows=>rows.filter(n=>n.kind==='choose'||n.kind==='saved'));
    }
  },[page,messages]);
  return {next,dismiss,push,receive,update,inbox:{messages,clear,unseen:messages.some(n=>n.at>seen)}};
}

export function useBannerTimer(next:Card|undefined,visible:boolean,hover:boolean,seconds:number,done:()=>void){
  // Expiry applies to pending banners. Once shown, preserve the user's remaining hover time.
  const current=useRef<{id:string;at:number;remaining:number}|undefined>(undefined);
  useEffect(()=>{
    if(!next){current.current=undefined;return;}
    if(!visible){
      current.current=undefined;
      return;
    }
    if(!current.current||current.current.id!==next.id||current.current.at!==next.at){
      if(!fresh(next)){done();return;}
      current.current={id:next.id,at:next.at,remaining:seconds*1000};
    }
    if(hover)return;
    const item=current.current,start=performance.now();
    const timer=setTimeout(done,item.remaining);
    return ()=>{clearTimeout(timer);item.remaining=Math.max(0,item.remaining-(performance.now()-start));};
  },[next?.id,next?.at,visible,hover,seconds]);
}
