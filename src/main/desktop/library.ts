import type {PinRecord} from '../../shared/pins';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import {createWriteStream,mkdirSync,existsSync,constants} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {ZipFile} from 'yazl';
import {desktopDefaults,DesktopPrefs,ShelfItem} from '../../shared/desktop';

type Area='clips'|'shelf';
export const isPhoto=(file:string)=>/\.(png|webp|jpe?g|gif|bmp|avif|ico)$/i.test(file);
export function uniqueName(name:string, used:Set<string>) {
  const ext=path.extname(name), stem=path.basename(name,ext);
  let candidate=name;
  for(let n=2;used.has(candidate.toLowerCase());n++)candidate=stem+' ('+n+')'+ext;
  used.add(candidate.toLowerCase());
  return candidate;
}
export async function savePictures(files:string[],folder:string) {
  const names=new Set((await fs.readdir(folder)).map(name=>name.toLowerCase()));
  let saved=0;
  for(const source of files){
    const name=uniqueName(path.basename(source),names);
    try{
      await fs.copyFile(source,path.join(folder,name),constants.COPYFILE_EXCL);
      saved++;
    }catch{
      throw new Error('已保存 '+saved+' 张，保存 '+name+' 时失败，请检查目标目录');
    }
  }
  return saved;
}
export async function makeZip(files:string[],dest:string) {
  const entries:{source:string;target:string;folder:boolean}[]=[];
  const used=new Set<string>();
  async function walk(source:string,target:string) {
    const stat=await fs.lstat(source);
    if(stat.isSymbolicLink())throw new Error('请移除符号链接后再打包');
    if(entries.length>=50000)throw new Error('一次最多打包 5 万个文件和目录');
    if(stat.isFile())entries.push({source,target,folder:false});
    if(stat.isDirectory()){
      entries.push({source,target,folder:true});
      for(const name of await fs.readdir(source))await walk(path.join(source,name),target+'/'+name);
    }
  }
  for(const source of files)await walk(source,uniqueName(path.basename(source),used));
  const zip=new ZipFile();
  const output=createWriteStream(dest,{flags:'wx'});
  zip.on('error',error=>output.destroy(error));
  const done=pipeline(zip.outputStream,output);
  try {
    for(const e of entries){
      if(e.folder)zip.addEmptyDirectory(e.target);
      else zip.addFile(e.source,e.target);
    }
    zip.end();
  }catch(e){output.destroy(e as Error);}
  await done;
}
export async function describe(paths:string[],source='本地'):Promise<ShelfItem>{
  const first=paths[0], name=path.basename(first);
  const stats=await Promise.all(paths.map(p=>fs.stat(p)));
  const kind=paths.length>1?'file':stats[0].isDirectory()?'folder':isPhoto(first)?'image':'file';
  return {id:randomUUID(),paths,name:paths.length===1?name:name+' 等 '+paths.length+' 项',time:Date.now(),source,
    size:stats.reduce((sum,s)=>sum+(s.isFile()?s.size:0),0),kind};
}
export function expired(items:ShelfItem[],prefs:DesktopPrefs,now=Date.now()){
  let count=0,bytes=0;
  return items.filter(row=>{
    if(row.pinned)return false;
    const image=row.kind==='image';
    if(now-row.time>86400000*(image?prefs.imageDays:prefs.textDays))return true;
    if(image&&row.detail){
      if(bytes+row.size>prefs.maxMB*1048576)return true;
      bytes+=row.size;
    }
    return ++count>prefs.maxCount;
  });
}
export class Library {
  readonly db:DatabaseSync;
  readonly cache:string;
  readonly pins=new Map<string,PinRecord>();
  prefs={...desktopDefaults};
  shelf:ShelfItem[]=[];
  clips:ShelfItem[]=[];
  constructor(root:string, private encode:(v:string)=>Buffer, private decode:(v:Buffer)=>string){
    this.cache=path.join(root,'media');
    mkdirSync(this.cache,{recursive:true});
    this.db=new DatabaseSync(path.join(root,'desktop.sqlite'));
    this.db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY, area TEXT, data BLOB); CREATE TABLE IF NOT EXISTS options(id INTEGER PRIMARY KEY, prefs TEXT)');
    const row=this.db.prepare('SELECT prefs FROM options WHERE id=1').get();
    const saved=row?JSON.parse(String(row.prefs)):{};
    Object.assign(this.prefs,saved);
    if(!Object.hasOwn(saved,'reports'))this.prefs.reports=this.prefs.record;
    for(const entry of this.db.prepare('SELECT * FROM items').all()){
      const item=JSON.parse(decode(Buffer.from(entry.data as Uint8Array))) as ShelfItem;
      this[entry.area as Area].push(item);
    }
    this.db.exec('CREATE TABLE IF NOT EXISTS pin_session(id INTEGER PRIMARY KEY, data BLOB)');
    const session=this.db.prepare('SELECT data FROM pin_session WHERE id=1').get();
    if(session&&this.prefs.restorePins){
      for(const pin of JSON.parse(this.decode(Buffer.from(session.data as Uint8Array))) as PinRecord[])
        this.pins.set(pin.id,pin);
    }
    this.sort('clips');this.sort('shelf');this.prune();
  }
  savePins(){
    if(!this.prefs.restorePins||!this.pins.size)this.db.exec('DELETE FROM pin_session');
    else this.db.prepare('INSERT OR REPLACE INTO pin_session VALUES (1,?)').run(this.encode(JSON.stringify([...this.pins.values()])));
  }
  releasePin(id:string){
    const record=this.pins.get(id);
    if(!record)return;
    this.pins.delete(id);
    for(const file of record.paths){
      const dir=this.managedDir(file);
      if(dir&&!this.referenced(dir))void this.discard(dir);
    }
  }
  savePrefs(){this.db.prepare('INSERT OR REPLACE INTO options VALUES (1,?)').run(JSON.stringify(this.prefs));}
  get(id:string){
    const item=this.shelf.find(i=>i.id===id)||this.clips.find(i=>i.id===id);
    if(!item)throw new Error('项目已移除，请重新选择');
    return item;
  }
  private sort(area:Area){this[area].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.time-a.time);}
  put(area:Area,item:ShelfItem){
    this.db.prepare('INSERT OR REPLACE INTO items VALUES (?,?,?)').run(item.id,area,this.encode(JSON.stringify(item)));
    this[area]=[item,...this[area].filter(i=>i.id!==item.id)];
    this.sort(area);
  }
  remove(items:ShelfItem[]){
    const ids=new Set(items.map(i=>i.id));
    if(!ids.size)return;
    this.db.exec('BEGIN');
    try{
      const del=this.db.prepare('DELETE FROM items WHERE id=?');
      ids.forEach(id=>del.run(id));
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
    this.shelf=this.shelf.filter(i=>!ids.has(i.id));
    this.clips=this.clips.filter(i=>!ids.has(i.id));
    for(const dir of new Set(items.flatMap(i=>i.paths.map(file=>this.managedDir(file))))){
      if(dir&&!this.referenced(dir))void this.discard(dir);
    }
  }
  owns(file:string){return !!this.managedDir(file);}
  private managedDir(file:string){
    const first=path.relative(this.cache,file).split(path.sep)[0];
    return /^[a-f0-9-]{36}$/.test(first)?path.join(this.cache,first):null;
  }
  private referenced(dir:string){
    return [...this.clips,...this.shelf,...this.pins.values()].some(row=>row.paths.some(f=>this.managedDir(f)===dir));
  }
  private async discard(dir:string){
    if(path.dirname(dir)===this.cache && /^[a-f0-9-]{36}$/.test(path.basename(dir)))
      await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});
  }
  async cleanOrphans(){
    for(const name of await fs.readdir(this.cache)){
      const dir=path.join(this.cache,name);
      if(!this.referenced(dir))await this.discard(dir);
    }
  }
  prune(){this.remove(expired(this.clips,this.prefs));}
  async create(name:string,write:(file:string)=>Promise<unknown>){
    const dir=path.join(this.cache,randomUUID());
    if(!name||path.basename(name)!==name || /^[.]+$/.test(name))throw new Error('文件名无效');
    const dest=path.join(dir,name);
    await fs.mkdir(dir);
    try{await write(dest);return dest;}
    catch(error){await this.discard(dir);throw error;}
  }
  async stash(paths:string[],copy=false){
    const result:ShelfItem[]=[];
    for(const original of new Set(paths)){
      if(!path.isAbsolute(original)||path.parse(original).root===original)throw new Error('请拖入具体文件或文件夹');
      if(copy&&path.resolve(this.cache).toLowerCase().startsWith(path.resolve(original).toLowerCase()+path.sep))
        throw new Error('无法复制包含缓存的目录');
      const file=copy?await this.create(path.basename(original),dest=>fs.cp(original,dest,{recursive:true})):original;
      const existing=this.shelf.find(i=>i.paths[0].toLowerCase()===file.toLowerCase());
      const row=await describe([file],this.managedDir(file)?'副本':'引用');
      if(existing){row.id=existing.id;row.pinned=existing.pinned;}
      this.put('shelf',row);result.push(row);
    }
    return result;
  }
  async check(){
    const items=[...this.shelf,...this.clips.filter(i=>i.paths.length>0)];
    await Promise.all(items.map(async item=>{
      item.missing=await Promise.all(item.paths.map(p=>fs.access(p).then(()=>false,()=>true))).then(values=>values.some(Boolean));
    }));
  }
  files(items:ShelfItem[]){
    const files=[...new Set(items.flatMap(i=>i.paths))];
    if(!files.length||files.some(p=>!existsSync(p)))throw new Error('文件已移动或失效');
    return files;
  }
}
