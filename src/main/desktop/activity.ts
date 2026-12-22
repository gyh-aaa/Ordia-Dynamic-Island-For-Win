import type {Activity,Conversation,Notice,Song,Work} from '../../shared/activities';
import {clockTime,dateKey,during} from '../../shared/activities';
import type {DeskEvent,DesktopPrefs} from '../../shared/desktop';
import {Group,Job,HuaweiUploadJob,Snapshot,Listing} from '../../shared/types';
import {workCoverPaths,workCoverUrl} from '../../shared/covers';
import type {Bridge} from './bridge';
import type {Journal} from './journal';

export function describeWork(group:Group,origin:string):Work{
  const path=workCoverPaths(group)[0];
  return {title:group.title.trim(),cover:path&&workCoverUrl(path,origin)};
}
export function muted(p:DesktopPrefs,app:Conversation,now:Date){
  const time=clockTime(now);
  return (app==='企业微信'?!p.wecom:!p.wechat)||now.getTime()<p.muteUntil||
    (app==='微信'&&p.workOnly&&during(time,'09:00','18:00'))||
    (p.dnd&&during(time,p.quietFrom,p.quietTo));
}
export class Activities {
  private lastList?:Listing|null;
  private lastOrigin='';
  private lastFlash=new Map<string,number>();
  private states?:Map<Job|HuaweiUploadJob,string>;
  private rates=new Map<Job,{at:number;bytes:number;speed:number}>();
  private busy=false;
  private current?:Activity;
  private song?:Song;
  private lastTick='';
  private mediaAfter=0;
  private lastSummary='';
  constructor(private p:DesktopPrefs,private book:Journal,private bridge:Bridge,
    private send:(e:DeskEvent)=>void,private available:()=>boolean,private warn:(s:string)=>void){
    bridge.onFlash=app=>void this.flash(app);
  }
  notice(notice:Notice){if(this.available())this.send({type:'notice',notice});}
  recognize(text:string){
    const work=this.book.match(text);if(work)this.notice({kind:'choose',work});
  }
  configure(){
    void this.bridge.call('events',{enabled:this.p.wecom||this.p.wechat}).catch(e=>this.warn(e.message));
    if(!this.p.media){this.song=undefined;this.send({type:'song'});}
    this.send({type:'job',job:this.p.tasks?this.current:undefined});
    this.mediaAfter=0;
  }
  private async flash(app:Conversation){
    const now=new Date();
    if(!this.available()||muted(this.p,app,now)||+now-(this.lastFlash.get(app)||0)<12000)return;
    this.lastFlash.set(app,+now);
    const icon=await this.bridge.call<string>('appIcon',{target:app}).catch(()=>undefined);
    this.notice({kind:'chat',app,icon});
  }
  async poll(){
    if(!this.available())return;
    const now=new Date(),day=dateKey(now),time=clockTime(now);
    if(this.p.reminder&&time===this.p.reminderAt&&this.lastTick!==day+time){
      this.lastTick=day+time;
      const count=this.book.rows(day,day).length;
      if((count||now.getDay()===5)&&this.book.remindOnce(day))this.notice({kind:'reminder',count,friday:now.getDay()===5});
    }
    if(this.busy||!this.p.media||+now<this.mediaAfter)return;
    this.busy=true;
    try{
      const song=await this.bridge.call<Song|null>('media');
      this.mediaAfter=+now+(song?.playing?1700:3800);
      if(this.p.media&&this.available()&&(song||this.song)){
        this.song=song||undefined;this.send({type:'song',song:this.song});
      }
    }catch{
      this.mediaAfter=+now+20000;
      if(this.song){this.song=undefined;this.send({type:'song'});}
    }finally{this.busy=false;}
  }
  async control(target:string){
    if(!['prev','toggle','next'].includes(target)||!this.p.media)return;
    if(!await this.bridge.call('media',{target}))throw Error('播放器不支持此操作');
    this.mediaAfter=0;
  }
  update(s:Snapshot&{listing:Listing|null}){
    const origin=s.settings.serviceUrl;
    const changed=this.lastList!==s.listing||this.lastOrigin!==origin;
    if(changed){
      this.book.catalog(origin,s.listing?.groups.map(g=>describeWork(g,origin)));
      this.lastList=s.listing;this.lastOrigin=origin;
    }
    const jobs=[...s.jobs,...s.uploads].filter(j=>!j.historyHidden);
    const pending=jobs.filter(j=>['running','queued','paused'].includes(j.status));
    const now=Date.now();
    let sum=0,total=0;
    for(const j of s.jobs.filter(j=>j.status==='running'||j.status==='paused')){
      sum+=j.received;total+=j.total;
      if(j.status==='paused')continue;
      const stat=this.rates.get(j);
      if(!stat||now-stat.at>=550)this.rates.set(j,{at:now,bytes:j.received,speed:stat?Math.max(0,(j.received-stat.bytes)*1000/(now-stat.at)):0});
    }
    for(const j of this.rates.keys())if(!pending.includes(j))this.rates.delete(j);
    const describe=(j:Job|HuaweiUploadJob):Activity=>{
      const download='received' in j;
      return {...describeWork(j.group,origin),key:j.key,upload:!download,status:j.status,
        stage:j.error||(s.queuePaused&&j.status==='queued'?'队列暂停':j.stage),platform:j.group.platform,
        progress:download?(j.total?Math.min(1,j.received/j.total):j.progress):0,
        speed:download&&j.received!==j.total?this.rates.get(j)?.speed||0:0,overall:total?sum/total:0,count:pending.length,
        folder:!!s.archives.find(a=>a.key===j.key)};
    };
    const issue=(j:Job|HuaweiUploadJob)=>j.status.startsWith('waiting-')||j.status==='needs-review';
    if(this.states&&this.p.tasks)for(const j of jobs){
      if(this.states.get(j)!==j.status&&(['done','failed'].includes(j.status)||issue(j)))this.notice({kind:'result',job:describe(j)});
    }
    this.states=new Map(jobs.map(j=>[j,j.status]));
    const active=jobs.find(issue)||pending.find(j=>j.status==='running')||pending.find(j=>j.status==='paused')||pending[0];
    this.current=active?describe(active):undefined;
    const summary=JSON.stringify(this.current||null);
    if(this.lastSummary!==summary&&this.p.tasks)this.send({type:'job',job:this.current});
    this.lastSummary=summary;
    return changed;
  }
}
