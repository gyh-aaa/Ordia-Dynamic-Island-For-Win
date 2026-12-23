import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {ReviewItem,ReviewNotice,ReviewStatus} from '../../shared/activities';
import {clockTime,during} from '../../shared/activities';
import type {DesktopPrefs} from '../../shared/desktop';
import {Listing,Group,workKey} from '../../shared/types';
import {describeWork} from './activity';

type Counter={open:number;resolved:number;stamp:number};
type Stored={counters:[string,Counter][];items:ReviewItem[];generated:number};
function summary(g:Group):Counter|undefined{
  const s=g.feedbackSummary;
  if(!s||![s.open,s.resolved,s.total].every(n=>Number.isSafeInteger(n)&&n>=0)||s.open+s.resolved!==s.total)return;
  return {open:s.open,resolved:s.resolved,stamp:Date.parse(s.updatedAt||'')||0};
}
export function reviewNotice(items:ReviewItem[],completeOnly:boolean):ReviewNotice|undefined{
  const shown=items.filter(r=>!completeOnly||!r.open);
  if(!shown.length)return;
  return {kind:'review',works:new Set(shown.map(r=>r.taskId)).size,
    count:shown.reduce((sum,r)=>sum+r.count,0),items:shown.slice(0,3)};
}
export function canAlert(p:DesktopPrefs,now=new Date()){
  return p.feedbackAlerts&&p.muteUntil<=+now&&!(p.dnd&&during(clockTime(now),p.quietFrom,p.quietTo));
}

// One encrypted checkpoint per workbench. Counts and the review queue commit together.
export class Feedback {
  private origin='';
  private counters=new Map<string,Counter>();
  private items:ReviewItem[]=[];
  private generated=0;
  status:ReviewStatus={unread:0,waiting:0,revision:0,checked:0,error:''};
  constructor(private db:DatabaseSync,private encrypt:(s:string)=>Buffer,private decrypt:(b:Buffer)=>string){
    db.exec('CREATE TABLE IF NOT EXISTS feedback(origin TEXT PRIMARY KEY, snapshot BLOB NOT NULL)');
  }
  use(origin:string){
    if(this.origin===origin)return;
    this.origin='';
    this.counters.clear();this.items=[];this.generated=0;
    this.status={unread:0,waiting:0,revision:this.status.revision+1,checked:0,error:''};
    const row=this.db.prepare('SELECT snapshot FROM feedback WHERE origin=?').get(origin);
    if(row){
      const data:Stored=JSON.parse(this.decrypt(Buffer.from(row.snapshot as Uint8Array)));
      this.counters=new Map(data.counters);this.items=data.items;this.generated=data.generated;
    }
    this.origin=origin;this.summarize();
  }
  private summarize(){
    this.status.unread=this.items.filter(i=>i.unread).length;
    this.status.waiting=this.items.filter(i=>i.count&&!i.doneAt).length;
    this.status.revision++;
  }
  private save(counters:Map<string,Counter>,items:ReviewItem[],generated:number){
    if(!this.origin)throw Error('请先连接工作台');
    const snapshot=this.encrypt(JSON.stringify({counters:[...counters],items,generated}));
    this.db.prepare('INSERT OR REPLACE INTO feedback VALUES (?,?)').run(this.origin,snapshot);
    this.counters=counters;this.items=items;this.generated=generated;
    this.summarize();
  }
  rows(){return this.items.slice().sort((a,b)=>Number(b.unread)-Number(a.unread)||(b.doneAt||b.at)-(a.doneAt||a.at));}
  get(id:string){
    const item=this.items.find(r=>r.id===id);
    if(!item)throw Error('记录已变化，请重新查看');
    return item;
  }
  change(cmd:string,id?:string){
    let items=this.items;
    if(cmd==='clear')items=items.filter(r=>!r.doneAt);
    else if(cmd==='readAll')items=items.map(r=>({...r,unread:false}));
    else{
      const item=this.get(id||'');
      if(cmd==='done'){
        if(!item.count||item.doneAt)throw Error('此项无需复测');
        items=items.map(r=>r===item?{...r,doneAt:Date.now(),unread:false}:r);
        if(item.open)items.push({...item,id:randomUUID(),count:0,unread:false});
      }else if(cmd==='read')items=items.map(r=>r===item?{...r,unread:false}:r);
      else throw Error('无效的复测操作');
    }
    this.save(this.counters,items,this.generated);
  }
  accept(list:Listing,now=Date.now()){
    const generated=Date.parse(list.generatedAt||'')||0;
    if(generated&&generated<this.generated)throw Error('工作台返回了较早的数据');
    const incoming=new Map<string,{g:Group;next:Counter}>();
    for(const g of list.groups){
      const next=summary(g);
      if(!next)continue;
      const key=workKey(g);
      if(!incoming.has(key)||incoming.get(key)!.next.stamp<next.stamp)incoming.set(key,{g,next});
    }
    if(!incoming.size&&list.groups.length)throw Error('工作台未提供有效反馈数据');
    const counters=new Map(this.counters);
    const active=new Map(this.items.filter(r=>!r.doneAt).map(r=>[workKey(r),r]));
    const changes:ReviewItem[]=[];
    let changed=false;
    for(const [key,{g,next}] of incoming){
      const prev=counters.get(key),old=active.get(key);
      if(prev?.stamp&&next.stamp&&next.stamp<prev.stamp)continue;
      const delta=prev?Math.max(0,next.resolved-prev.resolved):0;
      if(!prev||prev.open!==next.open||prev.resolved!==next.resolved||prev.stamp!==next.stamp){
        counters.set(key,next);changed=true;
      }
      // Disappearance, removal or reopening alone is never proof of a resolution.
      const count=Math.min(next.resolved,(old?.count||0)+delta);
      if(!next.open&&!count){if(active.delete(key))changed=true;continue;}
      const row:ReviewItem={id:old?.id||randomUUID(),taskId:g.taskId,platform:g.platform,
        ...describeWork(g,this.origin),open:next.open,resolved:next.resolved,count,
        at:delta?now:old?.at||next.stamp||now,unread:!!count&&(!!delta||!!old?.unread)};
      if(!old||old.missing||old.title!==row.title||old.cover!==row.cover||old.open!==row.open||
         old.resolved!==row.resolved||old.count!==row.count){active.set(key,row);changed=true;}
      if(delta)changes.push({...row,count:delta});
    }
    // Missing groups may be temporarily unavailable. Retain their baseline.
    for(const [key,row] of active)if(!incoming.has(key)&&!row.missing){
      active.set(key,{...row,missing:true});changed=true;
    }
    if(changed)this.save(counters,[...active.values(),...this.items.filter(i=>i.doneAt)],generated||this.generated);
    else if(generated)this.generated=generated;
    this.status.checked=now;
    this.status.error=incoming.size<list.groups.length?'部分反馈数据缺失，已保留上次记录':'';
    return {changes,changed};
  }
}
