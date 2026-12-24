import {thumbnails} from './thumbs';
import {app,BrowserWindow,dialog,globalShortcut,ipcMain,Menu,nativeImage,powerMonitor,safeStorage,screen,shell,Tray} from 'electron';
import type {Display} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {dockActivity} from '../../shared/dockShape';
import {insideIsland,chooseScene,dockClock,DockScene,DeskEvent,DeskState,desktopDefaults,DesktopPrefs,HotKey,metrics,Page,ShelfItem,shortcuts} from '../../shared/desktop';
import {asset,Bridge,Front} from './bridge';
import {Pins} from './pins';
import {History} from './history';
import {Library,makeZip,savePictures} from './library';

import {Journal,workbook} from './journal';
import {Activities} from './activity';
import {Feedback,reviewNotice,canAlert} from './feedback';
import {dateKey,Work,week,renderReport,Edition} from '../../shared/activities';
import type {Snapshot,Listing} from '../../shared/types';
export class Desktop {
  private journal:Journal;
  private activities:Activities;
  private snapshot?:Snapshot & {listing:Listing|null};
  private feedback:Feedback;
  private db:Library;
  private bridge:Bridge;
  private history:History;
  private pins:Pins;
  private dragging=false;
  private tray!:Tray;
  private win!:BrowserWindow;
  private active=false;
  private quick=false;
  private stopped=false;
  private locked=false;
  private hiddenFull=false;
  private scene:DockScene='desktop';
  private checking=false;
  private modal=false;
  private previous='';
  private caret?:Electron.Point;
  private display?:Display;
  private hit={x:0,y:0,width:0,height:0,sub:0,docked:false,radius:0};
  private ignoring=false;
  private cursor?:Electron.Point;
  private nextEnvironment=0;
  private near=false;
  private errors:string[]=[];
  private batch:string[]=[];
  private lastImage=0;
  private timeouts:NodeJS.Timeout[]=[];
  private get prefs(){return this.db.prefs;}
  constructor(private main:BrowserWindow, private root:string, private demo=false,private refreshWorkbench:()=>Promise<void>=async()=>{}){
    this.db=new Library(root,s=>safeStorage.encryptString(s),b=>safeStorage.decryptString(b));
    this.journal=new Journal(root,s=>safeStorage.encryptString(s),b=>safeStorage.decryptString(b));
    this.feedback=new Feedback(this.journal.db,s=>safeStorage.encryptString(s),b=>safeStorage.decryptString(b));
    this.bridge=new Bridge(seq=>this.history.change(seq),()=>{this.watch();this.activities.configure();},msg=>this.info(msg));
    this.activities=new Activities(this.prefs,this.journal,this.bridge,e=>this.send(e),
      ()=>!this.stopped&&!this.locked&&!this.hiddenFull&&this.prefs.enabled,msg=>this.info(msg));
    this.bridge.onEscape=()=>this.send({type:'dismiss'});
    this.history=new History(this.db,this.bridge,row=>this.changed(row),msg=>this.info(msg),text=>this.activities.recognize(text));
    this.pins=new Pins(this.db,this.history,()=>this.sync(),msg=>this.info(msg),point=>{
      if(!this.win.isVisible()||this.active)return false;
      const {x,y}=this.win.getBounds(),hit=this.hit;
      return Math.abs(point.x-x-hit.x-hit.width/2)<Math.max(68,hit.width/2)
        && point.y>=y && point.y<y+hit.y+Math.max(28,hit.height);
    });
    this.bridge.onPinHover=over=>this.send({type:'pinDrag',active:true,over});
  }
  get feedbackInterval(){
    if(!this.prefs.feedbackAuto||this.stopped)return 0;
    return Math.min(600,Math.max(30,Number(this.prefs.feedbackInterval)||60))*1000;
  }
  feedbackUpdate(origin:string,list?:Listing){
    if(this.stopped)return false;
    try{
      this.feedback.use(origin);
      if(!list){
        this.feedback.status.error='连接失败，已保留上次记录';
        this.sync();return false;
      }
      const {changes,changed}=this.feedback.accept(list);
      const notice=reviewNotice(changes,this.prefs.feedbackCompleteOnly);
      this.sync();
      if(notice&&canAlert(this.prefs))this.activities.notice(notice);
      return changed;
    }catch{
      this.feedback.status.error='反馈数据未更新，请重试';
      this.sync();return false;
    }
  }
  updateTasks(s:Snapshot&{listing:Listing|null}){
    if(this.stopped||!this.win)return;
    this.snapshot=s;
    try{this.feedback.use(s.settings.serviceUrl);}catch{this.feedback.status.error='无法读取本机复测记录';}
    try{if(this.activities.update(s))this.sync();}catch(e){console.warn('更新桌面任务失败',e);}
  }
  chooseWork(work:Work){
    if(!this.prefs.enabled)throw Error('请先开启常驻灵动岛');
    if(this.active)this.close();
    this.send({type:'notice',notice:{kind:'choose',work}});
  }
  private watch(){this.history.watch(!this.locked&&(this.prefs.record||this.prefs.reports)).catch(e=>this.info(e.message));}
  get quiet(){return this.prefs.quietStart;}
  showPanel(page:Page){return this.open(page);}
  get trayClose(){return this.prefs.closeToTray;}
  showWork(){
    if(this.main.isMinimized())this.main.restore();
    this.main.show();this.main.focus();
  }
  private send(event:DeskEvent){
    if(!this.stopped&&!this.win.isDestroyed())this.win.webContents.send('desk:event',event);
  }
  private info(message:string){this.send({type:'info',message});}
  private changed(row?:ShelfItem){
    this.sync();
    if(row?.kind!=='image'||this.prefs.images==='silent'||this.locked||this.hiddenFull||!this.prefs.enabled)return;
    if(this.prefs.privacy){this.info('已复制图片');return;}
    const now=Date.now();
    if(now-this.lastImage>6500)this.batch=[];
    this.lastImage=now;
    this.batch=[row.id,...this.batch.filter(id=>id!==row.id&&this.db.clips.some(c=>c.id===id))].slice(0,100);
    this.send({type:'images',ids:this.batch});
  }
  private layout(){
    const p=this.prefs;
    const screens=screen.getAllDisplays();
    const follow=this.quick||p.screen==='follow';
    const cursor=this.quick&&this.caret?this.caret:screen.getCursorScreenPoint();
    const display=follow?screen.getDisplayNearestPoint(cursor):
      screens.find(s=>String(s.id)===p.screen)||screen.getPrimaryDisplay();
    this.display=display;
    const area=display.workArea;
    const m=metrics(area.width,area.height,p.scale,p.smartSize);
    const width=Math.min(area.width,Math.ceil(m.panel+50)),height=Math.min(area.height,m.maxH+50);
    const anchor=this.quick?cursor.x:area.x+area.width/2+p.shift;
    const x=Math.round(Math.max(area.x,Math.min(area.x+area.width-width,anchor-width/2)));
    const y=this.quick?Math.max(area.y,Math.min(area.y+area.height-height,
      cursor.y+12+height<=area.y+area.height?cursor.y+12:cursor.y-height-12)):area.y;
    this.cursor=undefined;
    this.win.setBounds({x,y,width,height});
    this.win.setContentProtection(p.protect);
  }
  private state():DeskState{
    const screens=screen.getAllDisplays();
    const {width,height}=(this.display||screen.getPrimaryDisplay()).workArea;
    return {reviews:this.feedback.status,pins:this.pins.summaries(),scene:this.scene,catalog:this.journal.names.size,prefs:this.prefs, shelf:this.db.shelf, clips:this.db.clips.map(({html,...item})=>item),
      errors:this.errors,displays:screens.map((d,i)=>({id:String(d.id),label:d.label||'显示器 '+(i+1)})),
      width,height,factor:metrics(width,height,this.prefs.scale,this.prefs.smartSize).factor};
  }
  private sync(){
    if(!this.stopped&&!this.win.isDestroyed())this.win.webContents.send('desk:state',this.state());
  }
  private visible(){
    if(this.locked||(!this.active&&(!this.prefs.enabled||this.hiddenFull)))this.win.hide();
    else if(!this.win.isVisible()){this.cursor=undefined;this.win.showInactive();}
  }
  private pointer(force=false){
    if(this.stopped||!this.win.isVisible()||this.dragging)return;
    const pos=screen.getCursorScreenPoint();
    if(!force&&this.cursor?.x===pos.x&&this.cursor.y===pos.y)return;
    this.cursor=pos;
    const bounds=this.win.getBounds(),hit=this.hit;
    this.near=pos.y>=bounds.y-20&&pos.y<bounds.y+Math.max(120,hit.height+50)&&Math.abs(pos.x-bounds.x-bounds.width/2)<bounds.width*.7;
    const dx=pos.x-bounds.x-hit.x,dy=pos.y-bounds.y-hit.y;
    const inside=insideIsland(hit,dx,dy);
    if(inside===this.ignoring){
      this.ignoring=!inside;
      this.win.setIgnoreMouseEvents(this.ignoring);
      this.send({type:inside?'enter':'leave'});
    }
  }
  private async environment(){
    if(this.active||this.stopped||this.locked||this.dragging||!this.prefs.enabled)return;
    if(this.prefs.screen==='follow'&&screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id!==this.display?.id){
      this.layout();this.sync();
    }
    if(this.checking||!this.display)return;
    this.checking=true;
    try{
      const p=this.prefs,area=this.display.workArea;
      const box=this.win.getBounds();
      const factor=metrics(area.width,area.height,p.scale,p.smartSize).factor;
      const slots=this.activities.liveSlots,live=dockActivity(factor,true);
      const compactWidth=slots?live.width+(slots===2?live.height+(p.liquid?18*live.unit:0):0):dockClock(factor,p,'compact').width;
      const probe=screen.dipToScreenPoint({x:Math.round(box.x+box.width/2),y:area.y+16});
      const half=p.dock&&p.browserMode==='auto'?Math.round((compactWidth/2+10)*this.display.scaleFactor):0;
      const front=p.hideFull||p.dock?await this.bridge.call<Front>('front',{enabled:true,center:probe.x,y:probe.y,half}):null;
      if(this.active||this.stopped||this.locked||this.dragging)return;
      const here=front&&screen.getDisplayNearestPoint(screen.screenToDipPoint({x:front.x,y:front.y})).id===this.display.id?front:undefined;
      const hide=p.hideFull&&!!here?.full;
      const scene=chooseScene(p,here);
      if(scene!==this.scene){this.scene=scene;this.send({type:'scene',scene});}
      if(hide!==this.hiddenFull){
        this.hiddenFull=hide;if(hide){this.ignoring=true;this.win.setIgnoreMouseEvents(true);this.send({type:'suspend'});}
        this.cursor=undefined;this.visible();
      }
    }catch{ /* Keep the last known layout while the native helper reconnects. */ }
    finally{this.checking=false;}
  }
  private async open(page:Page,quick=false){
    if(this.locked)return;
    if(!this.active){
      this.active=true;
      this.previous='';
      const front=await this.bridge.call<Front>('front').catch(()=>null);
      if(!this.active||this.stopped)return;
      this.previous=front?.target||'';
      this.caret=front?.caret?screen.screenToDipPoint(front.caret):undefined;
    }
    this.quick=quick;
    this.layout();this.visible();
    this.win.setFocusable(true);
    this.win.focus();
    this.sync();this.send({type:'open',page,quick});
    void this.db.check().then(()=>this.sync());
  }
  private close(){
    this.active=false;
    this.win.setFocusable(false);
    if(this.quick){this.quick=false;this.layout();this.sync();}
    this.send({type:'close'});this.visible();
  }
  private async shortcut(key:HotKey){
    if(this.locked)return;
    if(key==='hotPins')return this.pins.manage('toggle');
    if(key==='hotUnlock'){this.pins.manage('unlock');this.info('已解除鼠标穿透');return;}
    if(key==='hotShelf'||key==='hotHistory'){
      if(this.active&&this.win.isFocused()){this.close();return;}
      return this.open(key==='hotShelf'?'shelf':'history',key==='hotHistory');
    }
    if(key==='hotAdd')await this.addCurrent();
    if(key==='hotSave'){
      const img=await this.history.capture(false);
      if(img?.kind!=='image')throw new Error('剪贴板中没有图片');
      await this.save(img);
    }
  }
  private keys(){
    globalShortcut.unregisterAll();this.errors=[];
    if(this.demo)return;
    for(const key of Object.keys(shortcuts) as HotKey[]){
      const combo=this.prefs[key];
      if(!combo)continue;
      try{
        if(globalShortcut.register(combo,()=>this.shortcut(key).catch(e=>this.info(e.message))))continue;
      }catch{}
      this.errors.push(shortcuts[key]+' · '+combo+' 已被占用或不可用');
    }
  }
  private menu(){
    const p=this.prefs;
    this.tray.setContextMenu(Menu.buildFromTemplate([
      {label:'打开组件工作台',click:()=>this.showWork()},
      {label:'桌面灵动岛',type:'checkbox',checked:p.enabled,click:()=>this.set({enabled:!p.enabled})},
      {label:'文件暂存',click:()=>void this.open('shelf')},
      {label:'管理桌面贴图',click:()=>void this.open('pins')},
      {label:'显示 / 隐藏全部贴图',click:()=>this.pins.manage('toggle')},
      {label:'解除贴图鼠标穿透',click:()=>this.pins.manage('unlock')},
      ...(p.center?[{label:'消息中心',click:()=>void this.open('messages')}]:[]),
      {label:'反馈复测',click:()=>void this.open('reviews')},
      {label:'工作日报',click:()=>void this.open('reports')},
      {label:'剪贴板历史',click:()=>void this.open('history')},
      {label:'记录剪贴板',type:'checkbox',checked:p.record,click:()=>this.set({record:!p.record})},
      {label:'隐藏图片提醒预览',type:'checkbox',checked:p.privacy,click:()=>this.set({privacy:!p.privacy})},
      {label:'桌面助手设置',click:()=>void this.open('settings')},
      {type:'separator'},{label:'彻底退出',click:()=>app.quit()}
    ]));
  }
  private set(update:Partial<DesktopPrefs>){
    for(const [key,value] of Object.entries(update)){
      if(!Object.hasOwn(desktopDefaults,key)||typeof value!==typeof desktopDefaults[key as keyof DesktopPrefs])throw new Error('偏好项无效');
      if(typeof value==='number'&&!Number.isFinite(value))throw new Error('请输入有效的数值');
    }
    if(update.autoStart!==undefined&&!this.demo)app.setLoginItemSettings({openAtLogin:update.autoStart,path:process.execPath,
      args:app.isPackaged?[]:[app.getAppPath()]});
    if(update.motionStyle!==undefined&&!['natural','fast','minimal'].includes(update.motionStyle))throw Error('动效无效');
    if(update.motionStyle!==undefined)update.motion=update.motionStyle!=='minimal';
    if(update.motion===true&&update.motionStyle===undefined&&this.prefs.motionStyle==='minimal')update.motionStyle='natural';
    if(update.chatSeconds!==undefined)update.chatSeconds=Math.min(12,Math.max(2,update.chatSeconds));
    if(update.hoverDelay!==undefined)update.hoverDelay=Math.min(800,Math.max(0,update.hoverDelay));
    Object.assign(this.prefs,update);
    if(update.enabled===false)this.send({type:'suspend'});
    if(update.record===false||update.privacy)thumbnails.clear();
    this.db.savePrefs();
    if(update.protect!==undefined||update.restorePins!==undefined)this.pins.refresh();
    if(update.record!==undefined||update.reports!==undefined)this.watch();
    if(['tasks','media','wechat','wecom','enabled'].some(k=>k in update))this.activities.configure();
    if(update.record===false||update.privacy||update.images==='silent')this.batch=[];
    if(Object.keys(update).some(k=>k.startsWith('hot')))this.keys();
    const keys=Object.keys(update);
    if(keys.some(k=>['textDays','imageDays','maxCount','maxMB'].includes(k)))this.db.prune();
    if(keys.some(k=>['screen','scale','smartSize','shift','protect','dock'].includes(k)))this.layout();
    if(keys.some(k=>['enabled','record','privacy','center'].includes(k)))this.menu();
    this.nextEnvironment=0;this.visible();this.sync();
  }
  private async addCurrent(){
    const item=await this.history.capture(false);
    if(!item)throw new Error('没有可用的剪贴板内容');
    await this.history.stash(item);this.sync();this.info('已加入暂存');
  }
  private async save(item:ShelfItem){
    const file=item.paths[0];
    const name=file?path.basename(file):'片段.'+(['json','xml'].includes(item.kind)?item.kind:'txt');
    this.modal=true;
    try{
      const output=path.join(this.root,'导出');
      await fs.mkdir(output,{recursive:true});
      const result=await dialog.showSaveDialog({defaultPath:path.join(output,name)});
      if(result.filePath){
        if(file)await fs.copyFile(file,result.filePath);
        else await fs.writeFile(result.filePath,item.text||'');
        this.info('已保存');
      }
    }finally{this.modal=false;if(this.active)this.win.focus();}
  }
  private async action(method:string,arg:any){
    const db=this.db;
    const items:ShelfItem[]=(arg?.ids||[]).map((id:string)=>db.get(id));
    const item=items[0];
    switch(method){
      case 'clearThumbs':thumbnails.clear();this.info('已释放内存中的缩略图');return;
      case 'chatDemo':
        if(!this.prefs.enabled)throw Error('请先开启常驻灵动岛');
        this.close();this.activities.notice({kind:'chat',app:'企业微信',demo:true});return;
      case 'escape':return this.bridge.call('escape',{enabled:arg===true});
      case 'media':return this.activities.control(arg);
      case 'activate':
        if(!['企业微信','微信'].includes(arg)||!await this.bridge.call('activate',{target:arg}))throw Error('请从任务栏打开'+arg);
        return;
      case 'task':{
        const key=arg.key;
        const job=(arg.upload?this.snapshot?.uploads:this.snapshot?.jobs)?.find(j=>j.key===key);
        if(!job)throw Error('任务已移除');
        if(arg.action==='folder'||arg.action==='stash'){
          const folder=this.snapshot?.archives.find(a=>a.key===key)?.path;
          if(!folder)throw Error('未找到本地归档');
          if(arg.action==='stash')return this.addFiles([folder]);
          const err=await shell.openPath(folder);if(err)throw Error(err);
        }else{
          this.close();this.showWork();
          this.main.webContents.send('app:locate',{tab:arg.upload?'uploads':'downloads',key,retry:arg.action==='retry'&&!arg.upload&&job.status==='failed',login:arg.action==='login'&&arg.upload&&job.status==='waiting-login'});
        }
        return;
      }
      case 'reviews':return this.feedback.rows();
      case 'review':{
        const {cmd,id}=arg;
        if(cmd==='refresh'){
          try{await this.refreshWorkbench();}catch{throw Error('无法连接工作台，请稍后重试');}
          return;
        }
        if(cmd==='demo'){
          const sample={id:'demo',platform:'vivo' as const,taskId:'demo',title:'灵感光影 · 演示',open:0,
            resolved:3,count:3,unread:false,at:Date.now()};
          if(!this.prefs.enabled)throw Error('请先开启常驻灵动岛');
          this.close();
          this.activities.notice({kind:'review',items:[sample],count:3,works:1,demo:true});
          return;
        }
        if(cmd==='copy'){
          await this.history.writePin(this.feedback.get(id).title);this.info('已复制作品名');return;
        }
        if(cmd==='visit'){
          const row=this.feedback.get(id);
          const present=()=>this.snapshot?.listing?.groups.some(g=>g.taskId===row.taskId&&g.platform===row.platform);
          if(!present()){
            try{await this.refreshWorkbench();}catch{throw Error('工作台连接失败，请稍后重试');}
            this.feedback.get(id);
            if(!present())throw Error('工作台暂未提供该平台作品');
          }
          this.feedback.change('read',id);this.sync();
          this.close();this.showWork();
          this.main.webContents.send('app:locate',{tab:'work',taskId:row.taskId,platform:row.platform,title:row.title});
          return;
        }
        this.feedback.change(cmd,id);this.sync();return;
      }
      case 'reportPick':{
        const title=item?.text?.trim();
        if(!title||title.length>512||/[\r\n]/.test(title))throw Error('请选择单行作品名称');
        return this.chooseWork(this.journal.match(title)||{title});
      }
      case 'reportRows':return this.journal.rows(arg.start,arg.end);
      case 'reportSave':{
        const row=this.journal.put({...arg,day:arg.day||dateKey()});
        if(arg.quick)this.activities.notice({kind:'saved',entry:row,count:this.journal.rows(row.day,row.day).length});
        return row;
      }
      case 'reportDelete':return this.journal.remove(arg.id);
      case 'reportClear':return this.journal.clear(arg.day);
      case 'reportOrder':return this.journal.reorder(arg.day,arg.order);
      case 'reportCopy':{
        const day=dateKey(),[a,b]=arg.week?week(day):[arg.start||day,arg.end||day];
        const rows=this.journal.rows(a,b).filter(r=>!arg.selected||arg.selected.includes(r.id));
        if(!rows.length)throw Error('还没有记录');
        const text=renderReport(rows,this.prefs.reportStyle as Edition);
        await this.history.write([{id:'',name:'日报',text,kind:'text',source:'',time:Date.now(),paths:[],size:0}],'plain');
        this.info('已复制 '+rows.length+' 条记录');return;
      }
      case 'reportExport':{
        const rows=this.journal.rows(arg.start,arg.end);
        if(!rows.length)throw Error('还没有记录');
        this.modal=true;
        try{
          const ext=arg.xlsx?'xlsx':'json';
          const result=await dialog.showSaveDialog(this.win,{defaultPath:path.join(this.root,'工作日报-'+arg.start+'-'+arg.end+'.'+ext),filters:[{name:ext,extensions:[ext]}]});
          if(result.filePath){
            if(arg.xlsx)await workbook(result.filePath,rows);
            else await fs.writeFile(result.filePath,JSON.stringify(rows,null,2));
            this.info('已导出 '+rows.length+' 条记录');
          }
        }finally{this.modal=false;}
        return;
      }
      case 'stick':case 'compare':{
        if(!items.length||items.some(i=>i.kind!=='image'))throw Error('请先选择图片');
        await this.pins.open(db.files(items),method==='compare');
        if(this.active)this.close();return;
      }
      case 'pinThumb':return this.pins.thumb(arg.id);
      case 'pinManage':
        this.pins.manage(arg.cmd,arg.id);
        if(arg.cmd==='focus'||arg.cmd==='arrange')this.close();
        return;
      case 'state':return this.state();
      case 'open':
        if(!['shelf','history','settings','messages','pins','reviews','reports'].includes(arg?.page))throw Error('页面无效');
        return this.open(arg.page,arg.quick);
      case 'close':return this.close();
      case 'work':this.close();this.showWork();return;
      case 'set':return this.set(arg);
      case 'current':return this.addCurrent();
      case 'pick':{
        this.modal=true;
        try{
          const res=await dialog.showOpenDialog(this.win,{properties:[arg.folder?'openDirectory':'openFile','multiSelections']});
          if(!res.canceled)await this.addFiles(res.filePaths);
        }finally{this.modal=false;}
        return;
      }
      case 'drop':return this.addFiles(arg.paths,arg.copy||this.prefs.duplicate);
      case 'thumb':{
        if(item.kind!=='image'||item.missing)return '';
        const file=item.paths[0];
        if(!arg.large)return thumbnails.read(file,240,180);
        const thumb=await nativeImage.createThumbnailFromPath(file,{width:1200,height:900});
        return thumb.toDataURL();
      }
      case 'preview':{
        if(!item.paths.length)return item.text;
        if(item.kind==='folder')return (await fs.readdir(item.paths[0])).slice(0,250).join('\n')||'空文件夹';
        if(/\.(txt|md|log|ini|[tj]sx?|xml|css|html|json|csv|py|yml|yaml)$/i.test(item.name)){
          const handle=await fs.open(item.paths[0]);
          try{const res=await handle.read(Buffer.alloc(64000),0,64000,0);return res.buffer.subarray(0,res.bytesRead).toString();}
          finally{await handle.close();}
        }
        return item.paths.join('\n');
      }
      case 'save':return this.save(item);
      case 'savePictures':{
        if(!items.length||items.some(row=>row.kind!=='image'))throw new Error('请选择图片');
        const files=db.files(items);
        this.modal=true;
        try{
          const result=await dialog.showOpenDialog(this.win,{title:'选择图片保存位置',defaultPath:this.root,properties:['openDirectory','createDirectory']});
          if(!result.canceled){
            const saved=await savePictures(files,result.filePaths[0]);
            this.info('已保存 '+saved+' 张图片');
          }
        }finally{this.modal=false;}
        return;
      }
      case 'launch':{
        if(item.kind==='link'&&item.text&&/^https?:$/.test(new URL(item.text).protocol))return shell.openExternal(item.text.trim());
        const file=item.kind==='path'?item.text!.trim():db.files(items)[0];
        if(item.kind==='path'&&!(await fs.stat(file)).isDirectory()){shell.showItemInFolder(file);return;}
        const err=await shell.openPath(file);if(err)throw new Error(err);return;
      }
      case 'reveal':shell.showItemInFolder(db.files(items)[0]);return;
      case 'copy':
      case 'paste':{
        const seq=await this.history.write(items,arg.mode);
        if(method==='copy'){this.info('已复制');return;}
        const target=this.previous;
        this.close();
        const ok=target&&await this.bridge.call('paste',{target,seq}).catch(()=>false);
        if(!ok)this.info('已复制，请按 Ctrl + V');
        return;
      }
      case 'text':await this.history.write([{...item,text:arg.text,html:'',kind:'text'}]);this.info('已复制');return;
      case 'stash':for(const row of items)await this.history.stash(row);this.info('已加入暂存');break;
      case 'pin':for(const row of items)db.put(db.clips.includes(row)?'clips':'shelf',{...row,pinned:!row.pinned});break;
      case 'remove':thumbnails.clear();db.remove(items);break;
      case 'zip':{
        const files=db.files(items);
        const file=await db.create('暂存-'+Date.now()+'.zip',p=>makeZip(files,p));
        await db.stash([file]);this.info('压缩包已加入暂存');break;
      }
      default:throw new Error('未知操作');
    }
    this.sync();
  }
  async addFiles(paths:string[],copy=this.prefs.duplicate){
    if(!Array.isArray(paths)||!paths.length)throw new Error('请拖入本地文件或文件夹');
    try{const rows=await this.db.stash(paths,copy);this.info('已暂存 '+rows.length+' 项');}
    finally{this.sync();}
  }
  async start(){
    await this.db.cleanOrphans();
    this.win=new BrowserWindow({show:false,frame:false,transparent:true,alwaysOnTop:true,skipTaskbar:true,
      focusable:false,hasShadow:false,resizable:false,fullscreenable:false,backgroundColor:'#00000000',
      webPreferences:{preload:path.join(__dirname,'../../preload/desktop.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
    const win=this.win;
    win.setAlwaysOnTop(true,'floating');
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.on('blur',()=>{if(this.active&&!this.modal)win.webContents.send('desk:blur');});
    win.on('close',e=>{if(!this.stopped){e.preventDefault();this.close();}});
    this.tray=new Tray(nativeImage.createFromPath(asset('assets/app.ico')).resize({width:24,height:24}));
    this.tray.setToolTip('桌面助手 · 文件暂存与剪贴板');
    this.tray.on('double-click',()=>this.showWork());
    this.menu();
    this.layout();
    ipcMain.handle('desk:call',async(e,method,arg)=>{
      if(e.sender!==win.webContents)throw new Error('调用来源无效');
      try{return await this.action(method,arg);}
      catch(err){this.sync();if(['activate','media','task','review','reportCopy','reportSave'].includes(method))this.info((err as Error).message);throw err;}
    });
    ipcMain.on('desk:hit',(e,rect)=>{
      if(e.sender!==win.webContents)return;
      this.hit=rect;this.pointer(true);
    });
    ipcMain.on('desk:drag',async(e,ids:string[],shift:boolean)=>{
      if(this.dragging||this.locked)return;
      if(e.sender!==win.webContents)return;
      try{
        const rows=ids.map(id=>this.db.get(id)),files=this.db.files(rows);
        if(!rows.every(i=>i.kind==='image')){
          e.sender.startDrag({file:files[0],files,icon:this.trayIcon()});return;
        }
        this.dragging=true;
        const box=this.win.getBounds(),mid=Math.round(box.x+box.width/2);
        const center=screen.dipToScreenPoint({x:mid,y:box.y+68});
        const right=screen.dipToScreenPoint({x:mid+116,y:box.y+68});
        this.send({type:'pinDrag',active:true,over:!!shift});
        this.win.setIgnoreMouseEvents(true);this.ignoring=true;
        const point=await this.bridge.call<Electron.Point|null>('pinDrag',{
          files,center:center.x,y:center.y,half:right.x-center.x,enabled:!!shift});
        if(point&&!this.stopped&&!this.locked){
          if(this.active)this.close();
          await this.pins.open(files,false,screen.screenToDipPoint(point),true);
        }
      }catch(err){this.info((err as Error).message);}
      finally{
        if(this.dragging&&!this.stopped){
          this.dragging=false;this.send({type:'pinDrag',active:false,over:false});this.send({type:'leave'});this.pointer(true);
        }
      }
    });
    this.keys();
    this.bridge.start();
    const dev=process.env.VITE_DEV_SERVER_URL;
    if(dev)await win.loadURL(dev+'#desktop');
    else await win.loadFile(path.join(app.getAppPath(),'dist/index.html'),{hash:'desktop'});
    await this.environment();this.visible();await this.pins.start();
    const layout=()=>{if(!this.stopped){this.layout();this.pins.refresh(true);this.sync();}};
    screen.on('display-added',layout);screen.on('display-removed',layout);screen.on('display-metrics-changed',layout);
    powerMonitor.on('lock-screen',()=>{this.locked=true;thumbnails.clear();this.send({type:'suspend'});this.pins.lock(true);this.batch=[];this.watch();this.close();});
    powerMonitor.on('unlock-screen',()=>{this.locked=false;this.cursor=undefined;this.pins.lock(false);this.watch();this.visible();});
    const watchCursor=()=>{
      if(this.stopped)return;
      this.pointer();
      const now=Date.now();
      if(now>=this.nextEnvironment){
        this.nextEnvironment=now+(this.prefs.eco?960:500);
        void this.environment();
      }
      const delay=this.locked||!this.win.isVisible()?450:this.near||this.active?26:this.prefs.eco?105:62;
      this.pointerTimer=setTimeout(watchCursor,delay);
    };
    watchCursor();
    this.timeouts.push(setInterval(()=>void this.activities.poll().catch(e=>this.info(e.message)),1000),
      setInterval(()=>{this.db.prune();this.sync();},3600000));
  }
  private trayIcon(){return nativeImage.createFromPath(asset('assets/app.ico')).resize({width:32,height:32});}
  private pointerTimer?:NodeJS.Timeout;
  stop(){
    clearTimeout(this.pointerTimer);thumbnails.clear();
    this.stopped=true;
    this.timeouts.forEach(clearInterval);
    globalShortcut.unregisterAll();
    this.pins.stop();this.bridge.stop();this.tray?.destroy();
    this.journal.db.close();this.db.db.close();
  }
}
