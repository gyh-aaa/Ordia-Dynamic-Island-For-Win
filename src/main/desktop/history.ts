import {clipboard,nativeImage} from 'electron';
import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import {Library,describe} from './library';
import {Bridge} from './bridge';
import {detectText,ShelfItem} from '../../shared/desktop';

type Meta={source:string;seq:number;blocked:boolean;files?:string[]};
type Capture=ShelfItem & {fingerprint?:string};
const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const stamp=()=>{
  const now=new Date();
  return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,-1).replace('T',' ').replace(/[:.]/g,'-');
};
export class History{
  private skip=0;
  private activeWrite=false;
  private lastRead=-1;
  private session=0;
  private chain=Promise.resolve();
  constructor(private db:Library,private bridge:Bridge,private changed:(row?:ShelfItem)=>void,private warn:(message:string)=>void,private recognize?:(text:string)=>void){}
  async watch(enabled=this.db.prefs.record||this.db.prefs.reports){
    this.session++;
    await this.bridge.call('watch',{enabled});
  }
  async capture(automatic:boolean,expected?:number):Promise<Capture|undefined>{
    const meta=await this.bridge.call<Meta>('read');
    const {source,seq}=meta;
    if(expected!==undefined&&seq!==expected)return;
    if(meta.blocked)return;
    const skipApps=this.db.prefs.ignore.split(/[,，;\n]/).map(n=>n.trim().toLowerCase().replace(/\.exe$/,'')).filter(Boolean);
    if(automatic&&(skipApps.includes(source.toLowerCase())||this.activeWrite||seq===this.skip||seq===this.lastRead))return;
    const time=Date.now();
    if(meta.files?.length){
      if(automatic&&!this.db.prefs.record)return;
      const row=await describe(meta.files,source||'文件');
      return {...row,fingerprint:sha(JSON.stringify(meta.files))};
    }
    if(automatic&&!this.db.prefs.record){
      const text=clipboard.readText();
      if(!text||text.length>1024)return;
      return {id:'',kind:'text',name:'',text,paths:[],source,time,size:0};
    }
    const image=clipboard.readImage();
    if(!image.isEmpty()){
      const {width,height}=image.getSize();
      const png=image.toPNG();
      const fingerprint=sha(png);
      const prior=this.db.clips.find(i=>(i as Capture).fingerprint===fingerprint);
      if(prior&&await fs.access(prior.paths[0]).then(()=>true,()=>false))return {...prior,time,source};
      const name='截图-'+stamp()+'.png';
      const file=await this.db.create(name,p=>fs.writeFile(p,png));
      return {id:randomUUID(),time,source,paths:[file],size:png.length,kind:'image',detail:width+' × '+height,name,fingerprint};
    }
    const text=clipboard.readText();
    if(!text.trim()||text.length>1500000)return;
    const html=clipboard.readHTML();
    return {id:randomUUID(),time,source,paths:[],size:Buffer.byteLength(text),kind:detectText(text),
      text,html:html.length<1500000?html:'',name:text.trim().replace(/\s+/g,' ').slice(0,180),fingerprint:sha(text)};
  }
  change(seq:number){
    if((!this.db.prefs.record&&!this.db.prefs.reports)||this.activeWrite||seq===this.skip)return;
    const session=this.session;
    this.chain=this.chain.then(async()=>{
      if(session!==this.session)return;
      const row=await this.capture(true,seq);
      if(!row||session!==this.session||seq===this.skip)return;
      if(!row.paths.length&&seq!==await this.bridge.call('seq'))return;
      this.lastRead=seq;
      if(row.text&&this.db.prefs.reports)this.recognize?.(row.text);
      if(!this.db.prefs.record)return;
      const prior=this.db.clips.find(i=>(i as Capture).fingerprint===row.fingerprint);
      if(prior){row.id=prior.id;row.pinned=prior.pinned;}
      this.db.put('clips',row);
      this.db.prune();
      if(this.db.clips.some(i=>i.id===row.id)){
        if(row.kind==='image'&&this.db.prefs.images==='stash')await this.db.stash(row.paths);
        this.changed(row);
      }else this.warn('图片超出缓存限额');
    }).catch(e=>this.warn(e.message));
  }
  async writePin(value:string|Buffer){
    this.activeWrite=true;
    try{
      if(typeof value==='string')clipboard.writeText(value);
      else{
        const image=nativeImage.createFromBuffer(value);
        if(image.isEmpty())throw Error('无法复制图片');
        clipboard.writeImage(image);
      }
      this.skip=await this.bridge.call<number>('seq');
    }finally{this.activeWrite=false;}
  }
  async write(items:ShelfItem[],mode='normal'){
    const item=items[0];
    this.activeWrite=true;
    try{
      if(mode==='path')clipboard.writeText(items.flatMap(i=>i.paths).join('\r\n'));
      else if(mode==='files'||items.length>1||item.kind==='file'||item.kind==='folder'||(item.kind==='image'&&!item.detail&&mode!=='image')){
        await this.bridge.call('files',{files:this.db.files(items)});
      }else if(item.kind==='image'){
        const image=nativeImage.createFromPath(this.db.files(items)[0]);
        if(image.isEmpty())throw new Error('此图片无法解码，请复制文件');
        clipboard.writeImage(image);
      }else if(mode==='plain'||!item.html)clipboard.writeText(item.text||'');
      else clipboard.write({text:item.text||'',html:item.html});
      this.skip=await this.bridge.call<number>('seq');
      return this.skip;
    }finally{this.activeWrite=false;}
  }
  async stash(row:ShelfItem){
    if(row.paths.length)return this.db.stash(row.paths,this.db.prefs.duplicate&&!row.detail);
    const ext=row.kind==='xml'||row.kind==='json'?row.kind:'txt';
    const file=await this.db.create('片段-'+stamp()+'.'+ext,p=>fs.writeFile(p,row.text||''));
    return this.db.stash([file]);
  }
}
