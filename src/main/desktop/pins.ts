import {app,BrowserWindow,dialog,ipcMain,Menu,nativeImage,screen} from 'electron';
import type {MenuItemConstructorOptions as MenuItem} from 'electron';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import type {Library} from './library';
import type {History} from './history';
import {Box,Point,Size,PinRecord,PinSummary,center,cells,clamp,fitZoom,layoutSize,placeBox,pinLimit,edges,resizePin} from '../../shared/pins';

interface Tile {
  win:BrowserWindow;
  state:PinRecord;
  sizes:Size[];
  moving?:{offset:Point;returned:boolean};
  ready:boolean;
}
function publicView({paths,bounds,...view}:PinRecord){return view;}
function checkSize(size:Size){
  if(!size.width||!size.height||Math.max(size.width,size.height)>16000||size.width*size.height>36000000)
    throw Error('图片无法解码或过大，请先裁剪至 3600 万像素以内');
  return size;
}

export class Pins{
  private tiles=new Map<string,Tile>();
  private locked=false;
  private stopped=false;
  private busy=false;
  private saveTimer?:NodeJS.Timeout;
  constructor(private db:Library,private history:History,private sync:()=>void,private info:(s:string)=>void,private overIsland:(point:Point)=>boolean){}
  private save(){
    if(this.stopped||this.busy)return;
    clearTimeout(this.saveTimer);
    this.saveTimer=setTimeout(()=>{try{this.db.savePins();}catch{this.info('贴图状态保存失败');}},260);
  }
  summaries():PinSummary[]{
    return [...this.tiles.values()].map(({state:{id,name,mode,through,hidden,locked,top,size}})=>({id,name,mode,through,hidden,locked,top,size}));
  }
  thumb(id:string){
    const t=this.get(id);
    return nativeImage.createThumbnailFromPath(t.state.paths[0],{width:224,height:148}).then(i=>i.toDataURL());
  }
  private get(id:string){
    const tile=this.tiles.get(id);
    if(!tile)throw Error('贴图已关闭');
    return tile;
  }
  private send(t:Tile,cmd:string,view=publicView(t.state)){
    if(!t.win.isDestroyed())t.win.webContents.send('pin:event',{cmd,view});
  }
  private sizeOf(file:string){
    return checkSize(nativeImage.createFromPath(file).getSize());
  }
  private frame(t:Tile,point=center(t.state.bounds),snap=false){
    const d=screen.getDisplayNearestPoint(point);
    const b=t.state.bounds=placeBox(t.state.size,t.state.zoom,d.scaleFactor,d.workArea,point,snap);
    t.win.setBounds(b);
  }
  private visibility(t:Tile){
    if(t.state.hidden||this.locked)t.win.hide();
    else if(t.ready&&!t.win.isVisible())t.win.showInactive();
  }
  private apply(t:Tile){
    const {win,state:s}=t;
    win.setAlwaysOnTop(s.top,'floating');
    win.setIgnoreMouseEvents(s.through);
    win.setFocusable(!s.through);
    win.setContentProtection(this.db.prefs.protect);
    win.setOpacity(s.opacity);
    this.visibility(t);
    this.send(t,'view');
  }
  private async attach(state:PinRecord,sizes:Size[]){
    if(this.stopped)throw Error('程序已退出');
    const win=new BrowserWindow({show:false,frame:false,transparent:true,skipTaskbar:true,resizable:false,
      fullscreenable:false,maximizable:false,minimizable:false,hasShadow:false,backgroundColor:'#00000000',
      title:'序屿 · 贴图',webPreferences:{preload:path.join(__dirname,'../../preload/pin.js'),
        sandbox:true,contextIsolation:true,nodeIntegration:false}});
    const tile:Tile={state,win,sizes,ready:false};
    this.tiles.set(state.id,tile);
    this.frame(tile);
    this.apply(tile);
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.webContents.once('render-process-gone',()=>{if(!win.isDestroyed())win.destroy();});
    win.once('closed',()=>{
      this.tiles.delete(state.id);
      if(this.stopped)return;
      this.db.releasePin(state.id);this.save();this.sync();
    });
    const dev=process.env.VITE_DEV_SERVER_URL;
    try{
      if(dev)await win.loadURL(dev+'#pin');
      else await win.loadFile(path.join(app.getAppPath(),'dist/index.html'),{hash:'pin'});
    }catch(e){if(!win.isDestroyed())win.destroy();throw e;}
  }

  async start(){
    ipcMain.handle('pin:call',async(e,method,arg)=>{
      const tile=[...this.tiles.values()].find(t=>t.win.webContents===e.sender);
      if(!tile||this.stopped)throw Error('贴图不可用');
      return this.action(tile,method,arg);
    });
    for(const state of [...this.db.pins.values()]){
      try{
        const sizes=state.paths.map(file=>this.sizeOf(file));
        state.size=checkSize(layoutSize(sizes,state.mode,state.edits));
        state.through=false;
        await this.attach(state,sizes);
      }catch{this.db.releasePin(state.id);this.info('有贴图未能恢复');}
    }
    this.sync();this.save();
  }
  async open(files:string[],compare=false,point=screen.getCursorScreenPoint(),atPointer=false){
    if(this.busy)throw Error('正在打开贴图，请稍候');
    if(!files.length||compare&&files.length!==2)throw Error('请选择要贴出的图片');
    const groups=compare?[files]:files.map(f=>[f]);
    if(groups.length+this.tiles.size>pinLimit)throw Error('最多同时打开 '+pinLimit+' 张贴图');
    clearTimeout(this.saveTimer);
    this.busy=true;
    const created:string[]=[];
    try{
      const display=screen.getDisplayNearestPoint(point),work=display.workArea;
      const areas=groups.length===1?[work]:cells(work,groups.length);
      for(const [index,paths] of groups.entries()){
        if(this.stopped)throw Error('程序已退出');
        const sizes=paths.map(f=>this.sizeOf(f));
        const mode=compare?'horizontal':'single';
        const size=checkSize(layoutSize(sizes,mode,[]));
        const area=areas[index],zoom=fitZoom(size,area,display.scaleFactor,groups.length===1);
        const anchor=atPointer&&groups.length===1?point:center(area);
        if(!atPointer&&groups.length===1){
          const offset=(this.tiles.size%6)*20;anchor.x+=offset;anchor.y+=offset;
        }
        const state:PinRecord={id:randomUUID(),name:compare?'双图对比':path.basename(paths[0]),paths:[...paths],
          size,mode,zoom,opacity:1,top:true,locked:false,through:false,hidden:false,plain:this.db.prefs.plainPins,
          ratio:.5,edits:[],bounds:placeBox(size,zoom,display.scaleFactor,work,anchor)};
        this.db.pins.set(state.id,state);created.push(state.id);
        // Own a snapshot of external files. Existing cache files are shared with history.
        for(const [i,file] of paths.entries()){
          if(!this.db.owns(file))state.paths[i]=await this.db.create(path.basename(file),p=>fs.copyFile(file,p));
        }
        await this.attach(state,sizes);
      }
      this.sync();
    }catch(e){
      for(const id of created){this.tiles.get(id)?.win.destroy();this.db.releasePin(id);}
      throw e;
    }finally{this.busy=false;this.save();}
  }
  refresh(layout=false){
    for(const t of this.tiles.values()){
      if(layout)this.frame(t);
      t.win.setContentProtection(this.db.prefs.protect);
    }
    this.save();
  }
  lock(value:boolean){
    this.locked=value;
    for(const t of this.tiles.values())this.visibility(t);
  }
  manage(cmd:string,id?:string){
    const targets=id?[this.get(id)]:[...this.tiles.values()];
    if(!targets.length)return;
    const hide=targets.some(t=>!t.state.hidden);
    const display=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const movable=targets.filter(t=>!t.state.locked);
    const grid=cells(display.workArea,movable.length);
    for(const t of targets){
      const s=t.state;
      switch(cmd){
        case 'close':t.win.destroy();continue;
        case 'toggle':s.hidden=hide;break;
        case 'unlock':s.through=false;break;
        case 'focus':
          s.hidden=false;s.through=false;
          this.frame(t);this.apply(t);t.win.moveTop();t.win.focus();this.send(t,'focus');continue;
        case 'arrange':{
          if(s.locked)continue;
          const area=grid[movable.indexOf(t)];
          s.hidden=false;s.zoom=fitZoom(s.size,area,display.scaleFactor);
          this.frame(t,center(area));break;
        }
        case 'through':case 'locked':case 'top':case 'plain':s[cmd]=!s[cmd];break;
        default:throw Error('未知贴图操作');
      }
      this.apply(t);
    }
    if(cmd==='through'&&targets.some(t=>t.state.through))this.info('已穿透 · '+(this.db.prefs.hotUnlock||'托盘菜单')+' 解除');
    this.save();this.sync();
  }
  private menu(t:Tile){
    const s=t.state;
    const item=(label:string,cmd:string,checked?:boolean):MenuItem=>({label,
      ...(checked===undefined?{}:{type:'checkbox' as const,checked}),click:()=>this.send(t,cmd)});
    const sep:MenuItem={type:'separator'};
    const compare:MenuItem[]=[item('左右并排','horizontal',s.mode==='horizontal'),item('上下排列','vertical',s.mode==='vertical'),
      item('滑动对比','wipe',s.mode==='wipe'),item('半透明重叠','overlay',s.mode==='overlay')];
    const edit:MenuItem[]=[item('裁剪  C','crop'),item('向右旋转  R','cw'),item('向左旋转','ccw'),
      item('水平翻转','flipX'),item('垂直翻转','flipY'),item('撤销上一步  Ctrl+Z','undo'),item('还原图片','original')];
    Menu.buildFromTemplate([
      item('复制图片    Ctrl+C','copy'),item('另存为 PNG    Ctrl+S','save'),item('收回暂存','stash'),sep,
      item('原始尺寸    双击','actual'),item('适应屏幕','fit'),item('无边框原图模式','plain',s.plain),
      {label:'透明度',submenu:[1,.8,.5,.3,.1].map(value=>item(Math.round(value*100)+'%','opacity:'+value,s.opacity===value))},
      item('保持置顶','top',s.top),item('锁定位置','locked',s.locked),
      item('鼠标穿透'+(this.db.prefs.hotUnlock?'    '+this.db.prefs.hotUnlock+' 解除':''),'through',s.through),
      sep,{label:'放大取色',submenu:['HEX','RGB','ARGB'].map((label,i)=>item(label,'color:'+i))},
      ...(s.mode==='single'?edit:compare),sep,item('关闭贴图    Esc','close')
    ]).popup({window:t.win});
  }

  private async action(t:Tile,cmd:string,arg:any){
    const s=t.state,win=t.win;
    switch(cmd){
      case 'load':return {view:publicView(s),images:await Promise.all(s.paths.map(p=>fs.readFile(p))),motion:this.db.prefs.motion};
      case 'ready':t.ready=true;this.visibility(t);return;
      case 'fail':this.info('贴图加载失败，请检查图片格式');win.destroy();return;
      case 'menu':this.menu(t);return;
      case 'start':{
        if(s.locked)return;
        const p=screen.getCursorScreenPoint();
        t.moving={offset:{x:p.x-s.bounds.x,y:p.y-s.bounds.y},returned:false};return;
      }
      case 'move':case 'end':{
        if(!t.moving)return false;
        const p=screen.getCursorScreenPoint(),{offset}=t.moving;
        const x=p.x-offset.x,y=p.y-offset.y;
        const hit=this.overIsland(p);
        if(cmd==='end'){
          const moved=t.moving.returned;
          t.moving=undefined;
          if(!moved)return false;
          if(hit){win.setBounds(s.bounds);return true;}
          const d=screen.getDisplayNearestPoint(p);
          s.bounds=placeBox(s.size,s.zoom,d.scaleFactor,d.workArea,
            {x:x+s.bounds.width/2,y:y+s.bounds.height/2},this.db.prefs.snapPins);
          win.setBounds(s.bounds);this.save();return false;
        }
        t.moving.returned=true;
        win.setPosition(x,y);
        return hit;
      }
      case 'resize':{
        if(s.locked||s.through||t.moving||!edges.includes(arg?.edge)||
          !Number.isFinite(arg.x)||!Number.isFinite(arg.y))return;
        const display=screen.getDisplayMatching(s.bounds);
        const next=resizePin(s,arg.edge,arg,display.scaleFactor,display.workArea);
        win.setBounds(next.bounds);
        // The stored frame is the anchor until mouse-up, so Esc can undo the drag.
        if(arg.done){Object.assign(s,next);this.save();}
        this.send(t,'view',{...publicView(s),zoom:next.zoom});
        return;
      }
      case 'cancel':t.moving=undefined;win.setBounds(s.bounds);this.send(t,'view');return;
      case 'close':case 'plain':case 'through':case 'locked':case 'top':return this.manage(cmd,s.id);
      case 'opacity':if(Number.isFinite(arg)){s.opacity=clamp(arg,.1,1);win.setOpacity(s.opacity);}break;
      case 'ratio':if(Number.isFinite(arg))s.ratio=clamp(arg,0,1);this.save();return;
      case 'zoom':{
        const d=screen.getDisplayMatching(s.bounds);
        s.zoom=arg==='fit'?fitZoom(s.size,d.workArea,d.scaleFactor):Number.isFinite(arg)?clamp(arg,.01,16):s.zoom;
        this.frame(t);break;
      }
      case 'edit':{
        if(!Array.isArray(arg.edits)||arg.edits.length>60||((arg.mode==='single')!==(s.paths.length===1)))
          throw Error('无法应用修改，请先还原图片');
        const size=checkSize(layoutSize(t.sizes,arg.mode,arg.edits));
        s.edits=arg.edits;s.mode=arg.mode;s.size=size;
        const d=screen.getDisplayMatching(s.bounds);
        s.zoom=Math.min(s.zoom,fitZoom(s.size,d.workArea,d.scaleFactor));
        this.frame(t);this.sync();break;
      }
      case 'color':
        if(typeof arg!=='string'||!/^#[\da-f]{6}([\da-f]{2})?$|^rgb\(\d+, \d+, \d+\)$/i.test(arg))throw Error('无效颜色');
        await this.history.writePin(arg);return;
      case 'copy':case 'save':case 'stash':{
        if(!(arg instanceof Uint8Array)||arg.byteLength>160*1024*1024)throw Error('图片太大');
        const png=Buffer.from(arg);
        if(!png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))throw Error('无效图片');
        if(cmd==='copy'){await this.history.writePin(png);return true;}
        const name='贴图-'+Date.now()+'.png';
        if(cmd==='save'){
          const result=await dialog.showSaveDialog(win,{defaultPath:name,filters:[{name:'PNG',extensions:['png']}]});
          if(!result.filePath)return false;
          await fs.writeFile(result.filePath,png);return true;
        }
        const dest=await this.db.create(name,p=>fs.writeFile(p,png));
        await this.db.stash([dest]);win.destroy();this.info('已收回暂存');return;
      }
      default:throw Error('未知操作');
    }
    this.send(t,'view');this.save();
  }
  stop(){
    this.stopped=true;clearTimeout(this.saveTimer);ipcMain.removeHandler('pin:call');
    if(!this.db.prefs.restorePins)for(const id of this.db.pins.keys())this.db.releasePin(id);
    try{this.db.savePins();}catch{console.warn('无法保存贴图状态');}
    for(const t of [...this.tiles.values()])t.win.destroy();
  }
}
