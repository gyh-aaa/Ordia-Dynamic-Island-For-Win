import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {PointerEvent as Pointer} from 'react';
import {createRoot} from 'react-dom/client';
import {Copy,Ellipsis,X,Columns2,Rows2,SquareSplitHorizontal,Layers,Check,Lock,RotateCw,Crop,Pipette,GripVertical} from 'lucide-react';
import {Box,Point,PinView,Edit,CompareMode,colorValues,clamp,margin,edges,Edge} from '../../shared/pins';
import '@fontsource-variable/inter';
import './pin.css';

type PinEvent={cmd:string;view:PinView};
declare global{interface Window{pinWindow:{
  call:(cmd:string,arg?:unknown)=>Promise<any>;
  listen:(cb:(e:PinEvent)=>void)=>()=>void;
}}}
const api=window.pinWindow;
const compareModes=[['horizontal','左右并排',Columns2],['vertical','上下排列',Rows2],
  ['wipe','滑动对比',SquareSplitHorizontal],['overlay','重叠对比',Layers]] as const;

function paint(canvas:HTMLCanvasElement,images:ImageBitmap[],view:PinView,ratio:number){
  const {width:w,height:h}=view.size;
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  const c=canvas.getContext('2d',{willReadFrequently:true})!;
  c.clearRect(0,0,w,h);c.save();
  const [a,b]=images;
  if(view.mode==='single'){
    // Compose crop/turn/flip in original pixel coordinates. A long edit
    // history still needs only the original bitmap and one output canvas.
    const matrix=new DOMMatrix();
    let width=a.width,height=a.height;
    for(const edit of view.edits){
      if(typeof edit==='object'){
        matrix.preMultiplySelf(new DOMMatrix().translate(-edit.x,-edit.y));
        width=edit.width;height=edit.height;
      }else if(edit==='cw'||edit==='ccw'){
        matrix.preMultiplySelf(new DOMMatrix(edit==='cw'?[0,1,-1,0,height,0]:[0,-1,1,0,0,width]));
        [width,height]=[height,width];
      }else matrix.preMultiplySelf(new DOMMatrix(edit==='flipX'?[-1,0,0,1,width,0]:[1,0,0,-1,0,height]));
    }
    c.setTransform(matrix);
    c.drawImage(a,0,0);
  }else if(view.mode==='horizontal'){
    c.drawImage(a,0,Math.floor((h-a.height)/2));c.drawImage(b,a.width,Math.floor((h-b.height)/2));
  }else if(view.mode==='vertical'){
    c.drawImage(a,Math.floor((w-a.width)/2),0);c.drawImage(b,Math.floor((w-b.width)/2),a.height);
  }else{
    const draw=(image:ImageBitmap)=>c.drawImage(image,Math.floor((w-image.width)/2),Math.floor((h-image.height)/2));
    draw(a);
    if(view.mode==='overlay')c.globalAlpha=ratio;
    else{
      const x=Math.round(ratio*w);c.clearRect(x,0,w-x,h);c.beginPath();c.rect(x,0,w-x,h);c.clip();
    }
    draw(b);
  }
  c.restore();
}
function png(canvas:HTMLCanvasElement){
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('导出失败'))));
}
function PinWindow(){
  const [v,view]=useState<PinView>(),[ratio,setRatio]=useState(.5),[dpi,setDpi]=useState(devicePixelRatio);
  const [tool,select]=useState<'crop'|'pick'|''>(''),[box,setBox]=useState<Box>();
  const [picker,setPicker]=useState<{x:number;y:number;colors:string[]}>(),[format,setFormat]=useState(0);
  const [tip,notify]=useState(''),[over,setOver]=useState(false),[peek,setPeek]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null),lens=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null);
  const images=useRef<ImageBitmap[]>([]),timer=useRef(0),ready=useRef(false);
  const drag=useRef<{kind:'move'|'pan'|'crop'|'slider';at:Point;scrollX:number;scrollY:number}|undefined>(undefined);
  const resizeDrag=useRef<{edge:Edge;pointer:number;at:Point;frame:number}|null>(null);
  const [resizing,setResizing]=useState(false);
  const command=useRef<(cmd:string)=>void>(()=>{});
  const latest=useRef<PinView|undefined>(undefined);
  function hint(message:string){
    notify(message);clearTimeout(timer.current);timer.current=window.setTimeout(()=>notify(''),1050);
  }
  function warn(e:Error){hint(e.message.replace(/^.*Error: /,''));}
  function call(cmd:string,arg?:unknown){void api.call(cmd,arg).catch(warn);}
  function cancelResize(){
    const d=resizeDrag.current;
    if(!d)return;
    cancelAnimationFrame(d.frame);
    resizeDrag.current=null;
    setResizing(false);
    call('cancel');
  }
  function startResize(e:Pointer,edge:Edge){
    if(e.altKey||e.button===1){down(e);return;}
    if(e.button!==0||resizeDrag.current||drag.current)return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDrag.current={edge,at:{x:e.screenX,y:e.screenY},frame:0,pointer:e.pointerId};
    setResizing(true);
  }
  function resizeTo(e:Pointer,done=false){
    const d=resizeDrag.current;
    if(!d){if(done)up();else if(drag.current)move(e);return;}
    if(e.pointerId!==d.pointer||(!done&&!(e.buttons&1)))return;
    const arg={edge:d.edge,x:e.screenX-d.at.x,y:e.screenY-d.at.y,done};
    cancelAnimationFrame(d.frame);
    if(done){
      resizeDrag.current=null;
      setResizing(false);
      call('resize',arg);
    }else d.frame=requestAnimationFrame(()=>call('resize',arg));
  }
  useEffect(()=>{
    const off=api.listen(({cmd,view:next})=>{
      latest.current=next;
      if(cmd==='view'){view(next);return;}
      if(cmd==='focus'){hint('已定位');return;}
      command.current(cmd);
    });
    const resize=()=>setDpi(devicePixelRatio);
    const blur=()=>{setPeek(false);cancelResize();};
    window.addEventListener('resize',resize);window.addEventListener('blur',blur);
    void api.call('load').then(async data=>{
      images.current=await Promise.all(data.images.map((bytes:Uint8Array)=>createImageBitmap(new Blob([new Uint8Array(bytes)]))));
      if(!data.motion)document.body.classList.add('still');
      latest.current=data.view;view(data.view);setRatio(data.view.ratio);
    }).catch(()=>call('fail'));
    return ()=>{off();images.current.forEach(i=>i.close());clearTimeout(timer.current);window.removeEventListener('resize',resize);window.removeEventListener('blur',blur);};
  },[]);
  const editKey=JSON.stringify(v?.edits);
  useLayoutEffect(()=>{
    if(!v||!canvas.current||!images.current.length)return;
    try{
      paint(canvas.current,images.current,v,ratio);
      if(!ready.current){ready.current=true;call('ready');}
    }catch{call('fail');}
  },[v?.mode,editKey,ratio]);
  useLayoutEffect(()=>{
    const el=stage.current;
    if(!el)return;
    el.scrollLeft=(el.scrollWidth-el.clientWidth)/2;el.scrollTop=(el.scrollHeight-el.clientHeight)/2;
  },[v?.zoom,v?.size.width,v?.size.height,dpi]);
  function clear(){select('');setBox(undefined);setPicker(undefined);}
  function change(edits:Edit[],mode:CompareMode='single'){clear();call('edit',{edits,mode});}
  async function action(cmd:string){
    const s=latest.current;
    if(!s||!canvas.current)return;
    if(resizeDrag.current){if(cmd==='close')cancelResize();return;}
    if(cmd==='close'){
      if(drag.current){call('cancel');drag.current=undefined;setOver(false);clear();return;}
      if(tool){clear();return;}
      document.body.classList.add('out');window.setTimeout(()=>call('close'),120);return;
    }
    if(cmd==='menu'){call('menu');return;}
    if(cmd==='actual'||cmd==='fit'){call('zoom',cmd==='fit'?'fit':1);hint(cmd==='fit'?'适应屏幕':'100%');return;}
    if(cmd==='copy'||cmd==='save'||cmd==='stash'){
      const content=await png(canvas.current);
      if(await api.call(cmd,new Uint8Array(await content.arrayBuffer())))hint(cmd==='copy'?'已复制':'已保存');
      return;
    }
    if(cmd.startsWith('color:')){
      clear();setFormat(Number(cmd.slice(6)));select('pick');hint('单击复制颜色 · Esc 取消');return;
    }
    if(cmd==='crop'&&s.mode==='single'){clear();select('crop');hint('拖动框选 · Enter 裁剪');return;}
    if(cmd==='apply'&&box?.width&&box.height){change([...s.edits,box]);return;}
    if(cmd==='undo'||cmd==='original'){change(cmd==='undo'?s.edits.slice(0,-1):[]);return;}
    if(['cw','ccw','flipX','flipY'].includes(cmd)){change([...s.edits,cmd as Edit]);return;}
    if(compareModes.some(([m])=>m===cmd)){change([],cmd as CompareMode);return;}
    if(cmd.startsWith('opacity:')){call('opacity',Number(cmd.split(':')[1]));return;}
    if(cmd==='through'){clear();call('through');return;}
    call(cmd);
  }
  command.current=cmd=>{void action(cmd).catch(warn);};
  useEffect(()=>{
    function key(e:KeyboardEvent){
      const k=e.key.toLowerCase();
      const cmd=k==='escape'?'close':e.ctrlKey?k==='c'?'copy':k==='s'?'save':k==='z'&&v?.mode==='single'?'undo':'':
        k==='enter'&&tool==='crop'?'apply':k==='r'&&v?.mode==='single'?'cw':k==='c'&&v?.mode==='single'?'crop':
        k==='i'?'color:0':k==='0'?'actual':k==='b'?'plain':k==='l'?'locked':'';
      if(k===' '){e.preventDefault();setPeek(true);}
      if(cmd){e.preventDefault();command.current(cmd);}
    }
    const release=(e:KeyboardEvent)=>{if(e.key===' ')setPeek(false);};
    window.addEventListener('keydown',key);window.addEventListener('keyup',release);
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',release);};
  },[tool,v?.mode]);
  if(!v)return null;
  const scale=v.zoom/dpi;
  function point(e:Pointer){
    const el=canvas.current!,r=el.getBoundingClientRect();
    return {x:clamp(Math.floor((e.clientX-r.left)*el.width/r.width),0,el.width-1),
      y:clamp(Math.floor((e.clientY-r.top)*el.height/r.height),0,el.height-1)};
  }
  function sample(p:Point){
    const data=canvas.current!.getContext('2d')!.getImageData(p.x,p.y,1,1).data;
    return colorValues(data[0],data[1],data[2],data[3]);
  }
  function down(e:Pointer,slider=false){
    if(e.button!==0&&e.button!==1)return;
    const at=point(e);
    if(tool==='pick'){
      void api.call('color',sample(at)[format]).then(()=>{clear();hint('颜色已复制');}).catch(warn);return;
    }
    const kind=slider?'slider':tool==='crop'?'crop':e.button===1||e.altKey?'pan':'move';
    if(kind==='move'&&v!.locked){hint('位置已锁定');return;}
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={kind,at:kind==='crop'?at:{x:e.clientX,y:e.clientY},scrollX:stage.current!.scrollLeft,scrollY:stage.current!.scrollTop};
    if(kind==='move')call('start');
    if(kind==='crop')setBox(undefined);
  }
  function move(e:Pointer){
    const p=point(e),d=drag.current;
    if(tool==='pick'){
      const c=lens.current!.getContext('2d')!;
      c.imageSmoothingEnabled=false;c.clearRect(0,0,99,99);
      c.drawImage(canvas.current!,p.x-5,p.y-5,11,11,0,0,99,99);
      setPicker({...p,colors:sample(p)});return;
    }
    if(!d)return;
    if(d.kind==='crop'){
      setBox({x:Math.min(p.x,d.at.x),y:Math.min(p.y,d.at.y),width:Math.abs(p.x-d.at.x)+1,height:Math.abs(p.y-d.at.y)+1});
    }else if(d.kind==='slider'){
      setRatio(p.x/v!.size.width);call('ratio',p.x/v!.size.width);
    }else if(d.kind==='pan'){
      stage.current!.scrollTo(d.scrollX+d.at.x-e.clientX,d.scrollY+d.at.y-e.clientY);
    }else if(Math.abs(e.clientX-d.at.x)+Math.abs(e.clientY-d.at.y)>2){
      void api.call('move').then(hit=>{if(drag.current===d)setOver(hit);}).catch(warn);
    }
  }
  function up(){
    if(drag.current?.kind==='move')void api.call('end').then(hit=>{if(hit)command.current('stash');}).catch(warn);
    drag.current=undefined;setOver(false);
  }
  const btn=(cmd:string,title:string,icon:React.ReactNode,active=false)=><button key={cmd} title={title} aria-label={title}
    className={active?'selected':''} onClick={()=>command.current(cmd)}>{icon}</button>;

  return <main className={(v.plain?'plain ':'')+(tool||'')+(peek?' peek':'')+(resizing?' resizing':'')} style={{inset:margin}}
    onContextMenu={e=>{e.preventDefault();if(tool)clear();else call('menu');}}
    onWheel={e=>{
      if(resizeDrag.current)return;
      const s=latest.current!;
      if(e.ctrlKey){
        const opacity=clamp(Math.round((s.opacity-Math.sign(e.deltaY)*.05)*100)/100,.1,1);
        call('opacity',opacity);hint('不透明度 '+Math.round(opacity*100)+'%');
      }else{
        const zoom=clamp(s.zoom*Math.pow(1.12,-Math.sign(e.deltaY)),.01,16);
        call('zoom',zoom);hint(Math.round(zoom*100)+'%');
      }
    }}>
    <div className="stage" ref={stage} onMouseDown={e=>{if(e.button===1)e.preventDefault();}}>
      <div className="image" style={{width:v.size.width*scale,height:v.size.height*scale}}>
        <canvas ref={canvas} onPointerDown={e=>down(e)} onPointerMove={move} onPointerUp={up}
          onPointerCancel={()=>{drag.current=undefined;call('cancel');setOver(false);clear();}}
          onDoubleClick={()=>{if(!tool)command.current('actual');}}/>
        {box&&<div className="selection" style={{left:box.x*scale,top:box.y*scale,width:box.width*scale,height:box.height*scale}}/>}
        {v.mode==='wipe'&&!tool&&<div className="wipe" style={{left:(ratio*100)+'%'}} onPointerDown={e=>down(e,true)}
          onPointerMove={move} onPointerUp={up}><GripVertical/></div>}
      </div>
    </div>
    {!tool&&!v.locked&&!v.through&&<div className="resizeEdges" style={{width:v.size.width*scale,height:v.size.height*scale}}>
      {edges.map(edge=><div key={edge} data-edge={edge} style={{cursor:edge+'-resize'}}
        onPointerDown={e=>startResize(e,edge)} onPointerMove={e=>resizeTo(e)} onPointerUp={e=>resizeTo(e,true)}
        onPointerCancel={cancelResize} onLostPointerCapture={cancelResize}/>)}
    </div>}
    {!tool&&<div className="controls">
      {v.locked&&btn('locked','解锁位置',<Lock/>,true)}
      {v.mode==='single'&&<>
        {btn('crop','裁剪 (C)',<Crop/>)}{btn('cw','顺时针旋转 (R)',<RotateCw/>)}
      </>}
      {btn('color:0','取色 (I)',<Pipette/>)}{btn('copy','复制图片 (Ctrl+C)',<Copy/>)}
      {btn('menu','更多操作',<Ellipsis/>)}{btn('close','关闭贴图 (Esc)',<X/>)}
    </div>}
    {tool==='crop'&&box&&<div className="lower">{box.width} × {box.height}
      {btn('apply','确认裁剪',<Check/>,true)}<button title="取消裁剪" onClick={clear}><X/></button></div>}
    {!tool&&v.mode!=='single'&&<div className="lower modes">
      {compareModes.map(([key,label,Icon])=>btn(key,label,<Icon/>,v.mode===key))}
      {v.mode==='overlay'&&<><input type="range" aria-label="叠加比例" min="0" max="100" value={Math.round(ratio*100)}
        onChange={e=>{const n=Number(e.target.value)/100;setRatio(n);call('ratio',n);}}/>{Math.round(ratio*100)}%</>}
    </div>}
    {tool==='pick'&&<div className="lens" style={picker&&picker.x<v.size.width/2?{right:6}:{left:6}}>
      <canvas ref={lens} width={99} height={99}/>
      {picker&&<><b style={{background:picker.colors[0]}}/>{picker.colors[format]}<small>{picker.x}, {picker.y} · {v.size.width} × {v.size.height}</small></>}
    </div>}
    {resizing?<div className="hint zoomHint">{Math.round(v.zoom*100)}%</div>:(over||tip)&&<div className="hint">{over?'松开收回暂存':tip}</div>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<PinWindow/>);
