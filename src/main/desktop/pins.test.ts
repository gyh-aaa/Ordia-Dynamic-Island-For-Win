import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Library} from './library';
import {cells,center,colorValues,editedSize,fitZoom,layoutSize,placeBox,PinRecord,edges,resizePin} from '../../shared/pins';

const work={x:-1920,y:32,width:1920,height:1048};
const size={width:640,height:400};
it('uses physical pixels for 100% zoom and keeps off-screen pins accessible',()=>{
  const b=placeBox(size,1,2,work,center(work));
  expect(b).toMatchObject({width:344,height:224});
  expect(center(b)).toEqual(center(work));
  const overflow=placeBox(size,10,1,work,{x:2000,y:-500});
  expect(overflow).toEqual(work);
  const snapped=placeBox(size,1,1,work,{x:-1920+332+8,y:250},true);
  expect(snapped.x).toBe(work.x);
  expect(fitZoom({width:4000,height:2400},work,1)).toBeLessThan(.5);
});
describe('edge resize',()=>{
  for(const edge of edges){
    it('anchors the opposite side for '+edge+' on a scaled secondary display',()=>{
      const dpi=1.25;
      const zoom=1;
      const bounds=placeBox(size,zoom,dpi,work,center(work));
      const sx=edge.includes('e')?1:edge.includes('w')?-1:0;
      const sy=edge.includes('s')?1:edge.includes('n')?-1:0;
      const a=center(bounds);
      for(const direction of [-1,1]){
        const delta={x:128*sx*direction,y:80*sy*direction};
        const r=resizePin({bounds,size,zoom},edge,delta,dpi,work);
        expect(r.zoom).toBe(zoom+direction*.25);
        expect(center(r.bounds)).toEqual({x:a.x+delta.x/2,y:a.y+delta.y/2});
        expect((r.bounds.width-24)/(r.bounds.height-24)).toBe(size.width/size.height);
      }
    });
  }
  it('anchors the photo instead of the transparent padding of a small window',()=>{
    const start={size,zoom:.125,bounds:placeBox(size,.125,1,work,center(work))};
    const tiny=resizePin(start,'w',{x:5,y:0},1,work);
    expect(tiny.bounds.width).toBe(start.bounds.width);
    expect(Math.abs(center(tiny.bounds).x+size.width*tiny.zoom/2-(center(start.bounds).x+40))).toBeLessThanOrEqual(.5);
  });
  it('limits extreme drags, stays on screen and does not jump on click',()=>{
    const start={size,zoom:1,bounds:placeBox(size,1,1,work,center(work))};
    const small=resizePin(start,'se',{x:-10000,y:-10000},1,work);
    expect(small.zoom*size.width).toBe(72);
    const big=resizePin(start,'se',{x:20000,y:8000},1,work);
    expect(big.bounds.height).toBe(work.height);
    expect(big.bounds.x+big.bounds.width).toBeLessThanOrEqual(work.x+work.width);
    const fixed=resizePin({...start,...big},'n',{x:15,y:0},1,work);
    expect(fixed).toEqual(big);
  });
});
it('lays out 1 through 12 pictures without overlaps on a secondary monitor',()=>{
  for(let count=1;count<=12;count++){
    const boxes=cells(work,count);
    expect(boxes).toHaveLength(count);
    for(const [i,a] of boxes.entries()){
      expect(a.x).toBeGreaterThanOrEqual(work.x);expect(a.y).toBeGreaterThanOrEqual(work.y);
      expect(a.x+a.width).toBeLessThanOrEqual(0);expect(a.y+a.height).toBeLessThanOrEqual(1080);
      for(const b of boxes.slice(i+1)){
        expect(a.x>=b.x+b.width||b.x>=a.x+a.width||a.y>=b.y+b.height||b.y>=a.y+a.height).toBe(true);
      }
    }
  }
  expect(new Set(cells(work,4).map(b=>b.y)).size).toBe(2);
});
it('keeps comparison pixels aligned and checks crops against the last rotation',()=>{
  const images=[size,{width:420,height:600}];
  expect(layoutSize(images,'horizontal',[])).toEqual({width:1060,height:600});
  expect(layoutSize(images,'vertical',[])).toEqual({width:640,height:1000});
  expect(layoutSize(images,'overlay',[])).toEqual({width:640,height:600});
  expect(layoutSize(images,'wipe',[])).toEqual({width:640,height:600});
  expect(editedSize(size,['cw','flipX',{x:0,y:500,width:350,height:120},'ccw'])).toEqual({width:120,height:350});
  expect(()=>editedSize(size,['cw',{x:390,y:0,width:20,height:100}])).toThrow('裁剪');
  expect(()=>layoutSize([size],'wipe',[])).toThrow('两张');
  expect(colorValues(0,15,240,128)).toEqual(['#000FF0','rgb(0, 15, 240)','#80000FF0']);
});

describe('active picture ownership',()=>{
  let dir:string,db:Library;
  const open=()=>new Library(dir,s=>Buffer.from(s),b=>b.toString());
  beforeEach(async()=>{dir=await mkdtemp(join(tmpdir(),'pin-'));db=open();});
  afterEach(async()=>{db.db.close();await rm(dir,{recursive:true,force:true,maxRetries:3});});
  async function fixture(){
    const file=await db.create('shot.png',p=>writeFile(p,'picture'));
    const s:PinRecord={id:'p',name:'picture',paths:[file],bounds:work,size,zoom:1,opacity:.7,
      top:true,locked:false,through:false,plain:true,mode:'single',ratio:.5,edits:['cw'],hidden:false};
    db.pins.set(s.id,s);
    db.put('clips',{id:'clip',name:'shot',size:1,source:'a',time:1,kind:'image',paths:[file]});
    db.remove(db.clips);
    return s;
  }
  it('protects shared files until the last pin closes even after history is cleared',async()=>{
    const pin=await fixture();db.pins.set('p2',{...pin,id:'p2'});
    db.releasePin('p');await db.cleanOrphans();
    expect(await readFile(pin.paths[0],'utf8')).toBe('picture');
    db.releasePin('p2');
    await expect.poll(async()=>readFile(pin.paths[0]).then(()=>true,()=>false)).toBe(false);
  });
  it('only restores when opted in and forgets records when disabled',async()=>{
    db.prefs.restorePins=true;db.savePrefs();
    const pin=await fixture();db.savePins();db.db.close();db=open();
    await db.cleanOrphans();
    expect(db.pins.get(pin.id)).toEqual(pin);
    expect(await readFile(pin.paths[0],'utf8')).toBe('picture');
    db.prefs.restorePins=false;db.savePrefs();db.savePins();db.db.close();db=open();
    expect(db.pins.size).toBe(0);await db.cleanOrphans();
    await expect(readFile(pin.paths[0])).rejects.toMatchObject({code:'ENOENT'});
  });
});
