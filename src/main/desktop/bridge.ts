import {spawn,ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {app} from 'electron';
import path from 'node:path';

export function asset(file:string){
  return path.join(app.isPackaged?process.resourcesPath:app.getAppPath(),file);
}
export type Front={target:string;full:boolean;maximized:boolean;browser:boolean;crowded:boolean;x:number;y:number;caret:Electron.Point|null};
export class Bridge{
  onPinHover?:(over:boolean)=>void;
  onEscape?:()=>void;
  onActivated?:(app:'企业微信'|'微信')=>void;
  onFlash?:(app:'企业微信'|'微信')=>void;
  private child?:ChildProcessWithoutNullStreams;
  private pending=new Map<number,(value:any,error?:string)=>void>();
  private id=0;
  private closed=false;
  private retries=0;
  constructor(private onChange:(seq:number)=>void,private ready:()=>void,private problem:(err:string)=>void){}
  start(){
    if(this.closed)return;
    const child=this.child=spawn(asset('native/DesktopBridge.exe'),[String(process.pid)],{windowsHide:true});
    child.stdin.on('error',()=>{});
    createInterface({input:child.stdout}).on('line',line=>{
      try{
        const msg=JSON.parse(line);
        if(msg.eventName==='change')this.onChange(msg.seq);
        else if(msg.eventName==='pinHover')this.onPinHover?.(msg.active);
        else if(msg.eventName==='dismiss')this.onEscape?.();
        else if(msg.eventName==='activated')this.onActivated?.(msg.app);
        else if(msg.eventName==='flash')this.onFlash?.(msg.app);
        else this.pending.get(msg.id)?.(msg.value,msg.error);
      }catch{this.problem('无法读取 Windows 辅助程序的响应');}
    });
    child.once('spawn',()=>this.ready());
    child.once('error',()=>this.problem('Windows 辅助程序无法启动'));
    child.once('close',()=>{
      this.child=undefined;
      for(const reply of this.pending.values())reply(null,'Windows 辅助程序已关闭');
      if(!this.closed&&this.retries++<3)setTimeout(()=>this.start(),1200);
      else if(!this.closed)this.problem('Windows 辅助程序离线，请重新启动应用');
    });
  }
  stop(){this.closed=true;this.child?.stdin.end();}
  call<T=any>(cmd:string,options:object={}):Promise<T>{
    return new Promise((resolve,reject)=>{
      if(!this.child?.stdin.writable)return reject(new Error('Windows 辅助程序未就绪'));
      const id=++this.id;
      const timer=setTimeout(()=>this.pending.get(id)?.(null,'Windows 操作超时'),cmd==='pinDrag'?120000:4000);
      this.pending.set(id,(value,error)=>{
        clearTimeout(timer);this.pending.delete(id);
        if(error)reject(new Error(error));else resolve(value);
      });
      this.child.stdin.write(JSON.stringify({cmd,id,...options})+'\n');
    });
  }
}
