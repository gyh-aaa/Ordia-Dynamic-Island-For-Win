// Device-pixel alignment includes the window centre, which may sit on half a pixel.
export function dockFrame(viewport:number,width:number,height:number,side:number,dpr:number){
  const align=(n:number)=>Math.round(n*dpr)/dpr;
  const w=Math.max(1,align(width)),h=Math.max(1,align(height)),span=align(side);
  const left=align((viewport-w-span)/2);
  return {w,h,span,left};
}

// One closed silhouette. The signed top radius passes through zero as the
// concave shoulders retract and the upper corners of the floating panel appear.
export function dockOutline(w:number,h:number,bend:number,lift:number,shoulderLimit=17){
  const r=Math.min(w/2,h,Math.max(0,bend));
  const shoulder=Math.min(h-r,shoulderLimit,r*.67);
  const top=Math.min(h-r,r*lift)-shoulder*(1-lift);
  const a=Math.abs(top),y=h-r;
  // Bleed above the window while attached. Fractional compositor sampling at
  // y=0 otherwise leaves a faint horizontal line on some scaled displays.
  const bleed=lift===0?-1:0;
  const path=[
    'M',top,bleed,'V',0,'C',top*.32,0,0,a*.35,0,a,'V',y,
    'C',0,y+r*.64,r*.34,h,r,h,'H',w-r,
    'C',w-r*.34,h,w,y+r*.64,w,y,'V',a,
    'C',w,a*.35,w-top*.32,0,w-top,0,'V',bleed,'Z'
  ].join(' ');
  return {path,r,cap:Math.max(0,top)};
}

export function dockActivity(factor:number,single:boolean,media=false){
  const unit=single?Math.min(1.08,Math.max(.92,factor)):Math.max(.78,factor);
  return {unit,width:Math.round((single?198:media?248:278)*unit),
    height:Math.round((single?42:56)*unit),radius:Math.round((single?18:24)*unit)};
}
