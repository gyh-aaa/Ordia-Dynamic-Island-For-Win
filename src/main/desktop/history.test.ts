import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {History} from './history';
import {Library} from './library';
import type {Bridge} from './bridge';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const fake=vi.hoisted(()=>({seq:1,image:'',text:'',source:'WXWork',blocked:false,files:[] as string[]}));
vi.mock('electron',()=>({
  clipboard:{
    readImage:()=>({isEmpty:()=>!fake.image,toPNG:()=>Buffer.from(fake.image),getSize:()=>({width:720,height:480})}),
    readText:()=>fake.text,readHTML:()=>'',writeText:(text:string)=>{fake.text=text;fake.seq++;}
  }
}));
const bridge={call:async(cmd:string)=>cmd==='read'?{...fake}:fake.seq} as Bridge;
let db:Library,history:History,root:string;
const changed=vi.fn();
const error=vi.fn();
beforeEach(async()=>{
  root=await fs.mkdtemp(path.join(os.tmpdir(),'clip-'));
  db=new Library(root,s=>Buffer.from(s),b=>b.toString());
  history=new History(db,bridge,changed,error);
  Object.assign(fake,{seq:1,image:'',text:'',source:'WXWork',blocked:false,files:[]});
  changed.mockClear();error.mockClear();
});
afterEach(async()=>{
  db.db.close();await fs.rm(root,{recursive:true,force:true});
  expect(error).not.toHaveBeenCalled();
});
it('batches distinct screenshot inputs into deduplicated clipboard and shelf records',async()=>{
  db.prefs.record=true;db.prefs.images='stash';
  for(const [i,img] of ['first','second','first'].entries()){
    fake.image=img;
    history.change(++fake.seq);
    await vi.waitFor(()=>expect(changed).toHaveBeenCalledTimes(i+1),{timeout:5000});
  }
  expect(db.clips).toHaveLength(2);
  expect(db.shelf).toHaveLength(2);
  expect(db.clips[0].source).toBe('WXWork');
  expect(db.clips[0].detail).toBe('720 × 480');
  expect(await fs.readFile(db.clips[0].paths[0],'utf8')).toBe('first');
  db.remove(db.clips);await db.cleanOrphans();
  expect(await fs.readFile(db.shelf[0].paths[0],'utf8')).toBe('first');
});
it('recognizes repeated copies even without storing history, respecting exclusion flags',async()=>{
  const recognize=vi.fn();
  const listener=new History(db,bridge,changed,error,recognize);
  db.prefs.record=false;db.prefs.reports=true;fake.text='灵感光影';
  listener.change(++fake.seq);
  await vi.waitFor(()=>expect(recognize).toHaveBeenCalledTimes(1));
  listener.change(++fake.seq);
  await vi.waitFor(()=>expect(recognize).toHaveBeenCalledTimes(2));
  fake.blocked=true;listener.change(++fake.seq);
  await new Promise(r=>setTimeout(r,30));
  expect(recognize).toHaveBeenCalledTimes(2);
  expect(db.clips).toHaveLength(0);
});
it('blocks private content, disabled recording, excluded apps and repeat writes',async()=>{
  fake.text='first';history.change(1);
  db.prefs.record=true;fake.blocked=true;
  expect(await history.capture(true)).toBeUndefined();
  fake.blocked=false;fake.source='KeePassXC';
  expect(await history.capture(true)).toBeUndefined();
  fake.source='Notepad';history.change(++fake.seq);
  await vi.waitFor(()=>expect(db.clips).toHaveLength(1));
  await history.write(db.clips);
  history.change(fake.seq);
  expect(await history.capture(true)).toBeUndefined();
  expect(changed).toHaveBeenCalledTimes(1);
});
it('preserves multiple copied files, converts text into a shelf file',async()=>{
  fake.text='{"hello":"world"}';
  const row=await history.capture(false);
  const [saved]=await history.stash(row!);
  expect(saved.name).toMatch(/\.json$/);
  const second=path.join(root,'b.txt');await fs.writeFile(second,'b');
  fake.files=[saved.paths[0],second];
  expect((await history.capture(false))?.paths).toEqual(fake.files);
});
