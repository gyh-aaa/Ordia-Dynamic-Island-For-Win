import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Library,makeZip,expired,savePictures} from './library';
import {desktopDefaults,detectText,metrics,ShelfItem} from '../../shared/desktop';
import {extractArchive} from '../archive';

let home:string;
let lib:Library;
function open(){ return new Library(home,s=>Buffer.from(s),b=>b.toString()); }
beforeEach(async()=>{home=await fs.mkdtemp(path.join(os.tmpdir(),'island-'));lib=open();});
afterEach(async()=>{lib.db.close();await fs.rm(home,{force:true,recursive:true});});
describe('desktop shelf',()=>{
  it('exports multiple screenshots without overwriting same names',async()=>{
    const source=await lib.create('截图.png',file=>fs.writeFile(file,'shot'));
    const original=path.join(home,'截图.png');
    await fs.writeFile(original,'original');
    expect(await savePictures([source,source],home)).toBe(2);
    expect(await fs.readFile(original,'utf8')).toBe('original');
    expect(await fs.readFile(path.join(home,'截图 (3).png'),'utf8')).toBe('shot');
  });
  it('persists pins, deduplicates files, clears references without deleting originals',async()=>{
    const original=path.join(home,'hello.txt');
    await fs.writeFile(original,'hello');
    const [item]=await lib.stash([original,original]);
    lib.put('shelf',{...item,pinned:true});
    await lib.stash([original]);
    lib.db.close();lib=open();
    expect(lib.shelf).toHaveLength(1);expect(lib.shelf[0].pinned).toBe(true);
    lib.remove(lib.shelf);expect(await fs.readFile(original,'utf8')).toBe('hello');
  });
  it('protects shared screenshots when clipboard history is removed',async()=>{
    const file=await lib.create('image.png',p=>fs.writeFile(p,'test'));
    const [item]=await lib.stash([file]);
    lib.put('clips',{...item,id:'clip'});
    lib.remove(lib.clips);
    await lib.cleanOrphans();expect(await fs.readFile(file,'utf8')).toBe('test');
    lib.remove(lib.shelf);await lib.cleanOrphans();
    await expect(fs.stat(file)).rejects.toThrow();
  });
  it('reports lost references while keeping an independent copy',async()=>{
    const original=path.join(home,'a.txt');await fs.writeFile(original,'a');
    const [ref]=await lib.stash([original]);const [copy]=await lib.stash([original],true);
    await fs.unlink(original);await lib.check();expect(ref.missing).toBe(true);expect(copy.missing).toBe(false);
  });
  it('packages same-name files without replacement',async()=>{
    const files=await Promise.all(['a','b'].map(async dir=>{
      await fs.mkdir(path.join(home,dir));const file=path.join(home,dir,'同名.txt');
      await fs.writeFile(file,dir);return file;
    }));
    const zip=path.join(home,'test.zip');await makeZip(files,zip);
    const data=await extractArchive(zip,path.join(home,'out'),{folderName:'test'});
    expect(data.files.map(f=>f.path)).toEqual(['同名.txt','同名 (2).txt']);
  });
  it('retains pinned items while enforcing limits',()=>{
    const items=[{time:1000},{time:900,pinned:true},{time:800}] as ShelfItem[];
    expect(expired(items,{...desktopDefaults,maxCount:1},1200)).toEqual([items[2]]);
  });
  it('recognizes clipboard content',()=>{
    expect(['https://a.cn','#abc','F:\\Project','<items/>','{"a":1}','hello'].map(detectText)).toEqual(['link','color','path','xml','json','text']);
  });
  it('scales with usable desktop and clamps ultrawide layouts',()=>{
    expect(metrics(1920,1080,100).pill).toBe(168);
    expect(metrics(3840,1080,100).panel).toBeLessThan(600);
    expect(metrics(390,720,130).panel).toBeLessThan(390);
  });
});
