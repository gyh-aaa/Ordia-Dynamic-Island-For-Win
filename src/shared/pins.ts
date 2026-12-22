export type Point={x:number;y:number};
export type Size={width:number;height:number};
export type Box=Point&Size;
export type CompareMode='single'|'horizontal'|'vertical'|'wipe'|'overlay';
export type Edit='cw'|'ccw'|'flipX'|'flipY'|Box;
export type PinView={
  id:string; name:string; size:Size; zoom:number; opacity:number; top:boolean; locked:boolean;
  through:boolean; plain:boolean; mode:CompareMode; ratio:number; edits:Edit[]; hidden:boolean;
};
export type PinRecord=PinView&{paths:string[];bounds:Box};
export type PinSummary=Pick<PinView,'id'|'name'|'through'|'hidden'|'mode'|'locked'|'top'|'size'>;
export const pinLimit=12;
export const margin=12;
export const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
export function validBox(b:Box){
  return b&&[b.x,b.y,b.width,b.height].every(Number.isSafeInteger)&&b.width>0&&b.height>0;
}
export function editedSize(base:Size,edits:Edit[]):Size{
  let {width,height}=base;
  for(const e of edits){
    if(e==='cw'||e==='ccw')[width,height]=[height,width];
    else if(typeof e==='object'){
      if(!validBox(e)||e.x<0||e.y<0||e.width+e.x>width||e.height+e.y>height)throw Error('裁剪范围无效');
      width=e.width;height=e.height;
    }else if(e!=='flipX'&&e!=='flipY')throw Error('未知变换');
  }
  return {width,height};
}
export function layoutSize(sizes:Size[],mode:CompareMode,edits:Edit[]){
  const a=sizes[0],b=sizes[1];
  if(mode==='single')return editedSize(a,edits);
  if(!b||!['horizontal','vertical','wipe','overlay'].includes(mode))throw Error('请选择两张图片进行对比');
  if(mode==='horizontal')return {width:a.width+b.width,height:Math.max(a.height,b.height)};
  if(mode==='vertical')return {width:Math.max(a.width,b.width),height:a.height+b.height};
  return {width:Math.max(a.width,b.width),height:Math.max(a.height,b.height)};
}
export function cells(work:Box,n:number):Box[]{
  if(!n)return [];
  const columns=n<=3?n:Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/columns);
  const gap=12, w=Math.floor((work.width-gap)/columns),h=Math.floor((work.height-gap)/rows);
  return Array.from({length:n},(_,i)=>{
    const row=Math.floor(i/columns),count=Math.min(columns,n-row*columns);
    return {x:work.x+Math.floor((work.width-count*w+gap)/2)+i%columns*w,y:work.y+gap+row*h,width:w-gap,height:h-gap};
  });
}
export function center(b:Box){return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};}
export function fitZoom(size:Size,area:Size,dpi:number,initial=false){
  const limit=initial ? 0.7 : 1;
  return Math.min(1,Math.max(1,area.width*limit-2*margin)*dpi/size.width,Math.max(1,area.height*limit-2*margin)*dpi/size.height);
}
export function placeBox(size:Size,zoom:number,dpi:number,work:Box,point:Point,snap=false):Box{
  const width=Math.min(work.width,Math.max(120,Math.round(size.width*zoom/dpi))+margin*2);
  const height=Math.min(work.height,Math.max(72,Math.round(size.height*zoom/dpi))+margin*2);
  function place(value:number,min:number,max:number){
    if(snap&&Math.abs(value-min)<14)return min;
    if(snap&&Math.abs(value-max)<14)return max;
    return clamp(Math.round(value),min,max);
  }
  return {x:place(point.x-width/2,work.x,work.x+work.width-width),y:place(point.y-height/2,work.y,work.y+work.height-height),width,height};
}
export const edges=['n','ne','e','se','s','sw','w','nw'] as const;
export type Edge=typeof edges[number];

// Measure all deltas from pointer-down in screen DIPs. The window can move
// during the gesture, and for tiny images its minimum size exceeds the photo.
export function resizePin(start:Pick<PinRecord,'bounds'|'size'|'zoom'>,edge:Edge,delta:Point,dpi:number,work:Box){
  const {bounds,size,zoom}=start;
  const sx=edge.includes('w')?-1:edge.includes('e')?1:0;
  const sy=edge.includes('n')?-1:edge.includes('s')?1:0;
  const w=Math.min(bounds.width-2*margin,size.width*zoom/dpi);
  const h=Math.min(bounds.height-2*margin,size.height*zoom/dpi);
  // Project corner movement onto the diagonal to preserve the aspect ratio.
  const dx=sx*w,dy=sy*h;
  const ratio=1+(delta.x*dx+delta.y*dy)/(dx*dx+dy*dy);
  const min=Math.min(zoom,Math.max(.01,72*dpi/Math.max(size.width,size.height)));
  const max=Math.max(zoom,Math.min(16,(work.width-2*margin)*dpi/size.width,(work.height-2*margin)*dpi/size.height));
  const next=clamp(zoom*ratio,min,max);
  if(next===zoom)return {zoom,bounds};
  const nextW=Math.min(work.width-2*margin,size.width*next/dpi);
  const nextH=Math.min(work.height-2*margin,size.height*next/dpi);
  const anchor={
    x:bounds.x+(bounds.width+sx*(nextW-w))/2,
    y:bounds.y+(bounds.height+sy*(nextH-h))/2
  };
  return {zoom:next,bounds:placeBox(size,next,dpi,work,anchor)};
}

export function colorValues(r:number,g:number,b:number,a:number){
  const hex=(n:number)=>n.toString(16).padStart(2,'0').toUpperCase();
  const rgb=hex(r)+hex(g)+hex(b);
  return ['#'+rgb,'rgb('+r+', '+g+', '+b+')','#'+hex(a)+rgb];
}
