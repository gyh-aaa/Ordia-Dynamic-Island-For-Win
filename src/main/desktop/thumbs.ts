import {nativeImage} from 'electron';
import fs from 'node:fs/promises';

// Only keep small previews. Large previews and originals are never retained here.
export class Thumbnails {
  private entries=new Map<string,string>();
  private pending=new Map<string,Promise<string>>();
  private bytes=0;
  private generation=0;
  clear(){
    this.generation++;this.entries.clear();this.pending.clear();this.bytes=0;
  }
  async read(file:string,width:number,height:number){
    const generation=this.generation;
    const stat=await fs.stat(file);
    const key=JSON.stringify([file,width,height,stat.mtimeMs,stat.size]);
    const cached=this.entries.get(key);
    if(cached){this.entries.delete(key);this.entries.set(key,cached);return cached;}
    const active=this.pending.get(key);
    if(active)return active;
    const task=nativeImage.createThumbnailFromPath(file,{width,height}).then(image=>{
      const uri=image.toDataURL();
      if(this.generation===generation&&uri.length<512*1024){
        this.entries.set(key,uri);this.bytes+=uri.length*2;
        while(this.bytes>6*1024*1024||this.entries.size>48){
          const oldest=this.entries.keys().next().value!;
          this.bytes-=this.entries.get(oldest)!.length*2;
          this.entries.delete(oldest);
        }
      }
      return uri;
    }).finally(()=>{if(this.pending.get(key)===task)this.pending.delete(key);});
    if(generation===this.generation)this.pending.set(key,task);
    return task;
  }
}
export const thumbnails=new Thumbnails();
