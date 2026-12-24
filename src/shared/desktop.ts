import type {PinSummary} from './pins';
import type {Notice,Song,Activity} from './activities';
export type Kind = 'image' | 'file' | 'folder' | 'text' | 'link' | 'path' | 'color' | 'xml' | 'json';
export type ShelfItem = {
  id: string; name: string; kind: Kind; paths: string[]; size: number; time: number; source: string;
  pinned?: boolean; text?: string; html?: string; detail?: string; missing?: boolean;
};
export type Page = 'shelf' | 'history' | 'settings' | 'reports' | 'pins' | 'reviews' | 'messages';
export const desktopDefaults = {
  feedbackAuto:true,feedbackAlerts:true,feedbackInterval:'60',feedbackCompleteOnly:false,
  restorePins:false,plainPins:false,snapPins:true,hotPins:'Alt+Shift+H',hotUnlock:'Alt+Shift+U',
  reports:true, promptSeconds:6, reminder:false, reminderAt:'17:50', reportStyle:'plain',
  tasks:true, wecom:true, wechat:true, muteUntil:0, dnd:false, quietFrom:'22:00', quietTo:'08:00',
  workOnly:false, media:true, split:true,
  motionStyle:'natural', liquid:false, hoverDelay:200, chatSeconds:4, center:true, eco:false, smartSize:true, compactApps:true, quietTabs:true,
  dock:true, browserMode:'auto',
  enabled:true, autoStart:false, quietStart:false, closeToTray:true, screen:'primary', scale:100, top:8, shift:0,
  seconds:true, twelve:false, decor:true, side:'weekday', hover:true, idleFade:false, autoHide:false,
  hideFull:true, protect:false, motion:true, record:false, images:'notify', privacy:false,
  ignore:'1Password, KeePass, KeePassXC, Bitwarden', duplicate:false, textDays:30, imageDays:7,
  maxCount:1000, maxMB:500, hotHistory:'Alt+V', hotShelf:'Alt+Z', hotAdd:'Alt+Q', hotSave:'Alt+Shift+S'
};
export type DesktopPrefs=typeof desktopDefaults;
export type DeskState = {
  reviews:import('./activities').ReviewStatus;
  pins:PinSummary[]; scene:DockScene; catalog:number; prefs:DesktopPrefs; shelf:ShelfItem[]; clips:ShelfItem[]; errors:string[];
  displays:{id:string; label:string}[]; width:number; height:number; factor:number;
};
export type DockScene='desktop'|'compact'|'strip';
export function chooseScene(p:DesktopPrefs,front?:{maximized:boolean;browser:boolean;crowded:boolean}):DockScene {
  if(!p.dock||!front?.maximized)return 'desktop';
  if(front.browser&&(p.browserMode==='strip'||(p.browserMode==='auto'&&front.crowded)))return 'strip';
  return front.browser||p.compactApps?'compact':'desktop';
}
export function dockClock(factor:number,p:DesktopPrefs,scene:DockScene){
  const small=scene!=='desktop';
  const unit=small?Math.min(1.08,Math.max(.92,factor)):Math.max(.82,factor);
  const seconds=!small&&p.seconds;
  const width=(small?128:139)+(seconds?19:0)+(p.twelve?20:0)+(p.side==='date'?10:p.side==='count'?14:0)-(p.decor?0:22)-(p.side==='none'?37:0);
  return {seconds,width:Math.round(width*unit),height:Math.max(28,Math.round((small?28:32)*unit)),unit};
}
export type DeskEvent = {type:'clearChat';app:import('./activities').Conversation}|{type:'suspend'}|{type:'chatIcon';app:import('./activities').Conversation;icon:string}|{type:'pinDrag';active:boolean;over:boolean}|{type:'scene';scene:DockScene}|{type:'notice';notice:Notice}|{type:'song';song?:Song}|{type:'job';job?:Activity}|{type:'open'; page: Page; quick?:boolean} | {type:'close'|'leave'|'enter'|'dismiss'} |
  {type:'info'; message:string} | {type:'images'; ids:string[]};
export function metrics(width:number,height:number,scale:number,smart=true) {
  // Electron workArea is already in DIP. Never apply the monitor scale factor twice.
  const base = smart?Math.min(width,height*2):1920;
  const points = [[1000,128,32,400],[1280,128,32,400],[1440,144,34,440],[1600,152,36,460],[1920,168,40,500],[2560,192,44,560],[3200,208,48,600]];
  const i=Math.max(1,points.findIndex(row=>row[0]>=Math.min(base,3200)));
  const a=points[i-1], b=points[i];
  const t=Math.min(1,Math.max(0,(base-a[0])/(b[0]-a[0])));
  const zoom=Math.min(1.3,Math.max(.8,scale/100),Math.max(.78,(width-32)/420));
  const value=(j:number)=>Math.round((a[j]+(b[j]-a[j])*t)*zoom);
  return {pill:value(1), bar:value(2), panel:Math.min(value(3),width-32), maxH:Math.floor(height*.65), factor:value(2)/40};
}
export function detectText(s:string):Kind {
  const v=s.trim();
  if(/^https?:\/\/[^\s]+$/i.test(v))return 'link';
  if(/^(?:[a-z]:[\\/]|\\\\)[^\r\n]+$/i.test(v))return 'path';
  if(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)||/^rgba?\([\d., %]+\)$/i.test(v))return 'color';
  if(/^<[\w?!][\s\S]*>$/.test(v))return 'xml';
  if(/^[\[{]/.test(v)){try{JSON.parse(v);return 'json';}catch{}}
  return 'text';
}
export const shortcuts = {hotHistory:'剪贴板', hotShelf:'文件暂存', hotAdd:'暂存剪贴板内容', hotSave:'保存当前图片',hotPins:'隐藏 / 显示全部贴图',hotUnlock:'解除所有贴图穿透'};
export type HotKey=keyof typeof shortcuts;
export const isPath=(item:ShelfItem)=>item.paths.length>0;

export type HitArea={width:number;height:number;sub:number;docked:boolean;radius:number};
export function insideIsland(hit:HitArea,x:number,y:number){
  const {width,height,sub,docked}=hit;
  if(y<0||y>=height||x<0)return false;
  const side=x>=width;
  const length=side?height:width;
  const local=side?x-width-sub+height:x;
  if(side&&(sub<=0||local<0||local>=length))return false;
  const r=Math.min(docked?height:height/2,length/2,side&&!docked?height/2:hit.radius);
  const dx=Math.max(0,r-local,local-length+r);
  const dy=Math.max(0,docked?0:r-y,y-height+r);
  return dx*dx+dy*dy<=r*r;
}
