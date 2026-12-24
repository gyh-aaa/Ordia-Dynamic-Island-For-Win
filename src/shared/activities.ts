// Report rows store the array index. Append new platforms to preserve existing records.
export const reportPlatforms=[
  {label:'小米小部件',short:'小米',color:'#ff9748'},
  {label:'OPPO小组件',short:'OPPO',color:'#55da9f'},
  {label:'荣耀小组件',short:'荣耀',color:'#9390ff'},
  {label:'华为百变卡片',short:'华为',color:'#ff6369'},
  {label:'vivo小组件',short:'vivo',color:'#5595ff'},
] as const;
export const labels=reportPlatforms.map(p=>p.label);
export interface Entry {id:string;day:string;at:number;title:string;brand:number}
export type Work={title:string;cover?:string};
export type Activity=Work & {key:string;upload:boolean;status:string;stage:string;platform:string;progress:number;speed:number;count:number;overall:number;folder:boolean};
export interface Song {title:string;artist:string;art?:string;seconds:number;duration:number;playing:boolean;source:string}
export type Conversation='企业微信'|'微信';
export type ReviewItem=Work & {
  id:string;taskId:string;platform:import('./types').Platform;open:number;resolved:number;
  count:number;at:number;unread:boolean;doneAt?:number;missing?:boolean;
};
export type ReviewStatus={unread:number;waiting:number;checked:number;error:string;revision:number};
export type ReviewNotice={kind:'review';items:ReviewItem[];works:number;count:number;demo?:boolean};
export type Notice=
  |ReviewNotice
  |{kind:'choose';work:Work}
  |{kind:'saved';entry:Entry;count:number}
  |{kind:'chat';app:Conversation;icon?:string;demo?:boolean}
  |{kind:'result';job:Activity}
  |{kind:'reminder';count:number;friday:boolean};
export type Edition='plain'|'number'|'date';
export function dateKey(d=new Date()){
  return [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
export function dateOf(day:string){return new Date(day+'T12:00:00');}
export function advance(day:string,offset:number){
  const d=dateOf(day);d.setDate(d.getDate()+offset);return dateKey(d);
}
export function week(day:string){
  const monday=advance(day,-((dateOf(day).getDay()+6)%7));return [monday,advance(monday,6)];
}
export const line=(row:Entry)=>row.title+(labels[row.brand]?'-'+labels[row.brand]:'');
export function caption(day:string){return day.slice(5).replace('-','/')+' 周'+'日一二三四五六'[dateOf(day).getDay()];}
export function renderReport(rows:Entry[],format:Edition){
  return rows.map((r,i)=>{
    const prefix=format==='number'?String(i+1)+'. ':format==='date'&&r.day!==rows[i-1]?.day?(i?'\n':'')+caption(r.day)+'\n':'';
    return prefix+line(r);
  }).join('\n');
}
export function normalize(s:string){
  const key=s.trim();
  return !key||key.length>512||/[\n\r\u2028\u2029]/.test(key)||/^https?:\/\//i.test(key)||labels.some(x=>key.endsWith('-'+x))?'':key.toLowerCase();
}
export function during(now:string,start:string,end:string){
  return start<=end?now>=start&&now<end:now>=start||now<end;
}
export function clockTime(d:Date){return d.toTimeString().slice(0,5);}
