import {useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {AnimatedValue,type Transition} from '../islandcn/spring';

import {dockFrame,dockOutline} from '../../shared/dockShape';

export function DockSkin(){
  return <svg aria-hidden="true" className="dockSkin"><path/></svg>;
}

type Shape={w:number;h:number;sub:number;radius:number;top:number;compact:number;gap:number;docked:boolean;lifted:boolean;panel:boolean;style:string;viewport:string};
export function useShell(ref:RefObject<HTMLDivElement|null>,shape:Shape){
  const {w,h,sub,radius,top,compact,gap,docked,lifted,panel,style,viewport}=shape;
  const [values]=useState(()=>({width:new AnimatedValue(160,.1),height:new AnimatedValue(38,.1),
    side:new AnimatedValue(0,.01),bend:new AnimatedValue(16,.1),lift:new AnimatedValue(0,.005)}));
  const last=useRef('');
  useLayoutEffect(()=>{
    const el=ref.current;
    if(!el)return;
    const shell=el.parentElement!,now=performance.now()/1000;
    const instant=style==='minimal',speed=style==='fast'?.66:1;
    const closing=h<values.height.target;
    const move=(v:AnimatedValue,to:number,response:number,delay=0,dampingFraction=.89)=>{
      if(!instant&&v.target===to)return;
      const motion:Transition=instant?{kind:'instant'}:{kind:'spring',spring:{response:response*speed,dampingFraction},delay:delay*speed};
      v.set(to,now,motion);
    };
    const delay=!closing&&h===values.height.target&&w<values.width.target&&h===compact?.12:0;
    move(values.width,w,panel?.41:closing?.255:.34,delay);
    move(values.height,h,panel?.435:closing?.26:.36,0,.93);
    move(values.bend,radius,closing?.245:.34);
    move(values.lift,lifted?1:0,lifted?.36:.24);
    move(values.side,sub?1:0,sub?.48:.29,sub&&values.height.valueAt(now)<compact*.8?.13:0,.97);
    let frame=0;
    const skin=shell.querySelector<SVGPathElement>(':scope > .dockSkin path');
    const satellite=shell.querySelector<SVGPathElement>('.satellite .dockSkin path');
    function draw(){
      const t=performance.now()/1000;
      const resting=Object.values(values).map(v=>v.isAtRest(t)).every(Boolean);
      const rawW=values.width.valueAt(t),rawH=Math.max(1,values.height.valueAt(t));
      const out=Math.min(1,Math.max(0,values.side.valueAt(t)));
      const rawSpan=out*(Math.min(rawH,compact)+gap);
      const {w:width,h:height,span,left}=docked?
        dockFrame(window.innerWidth,rawW,rawH,rawSpan,window.devicePixelRatio||1):
        {w:rawW,h:rawH,span:rawSpan,left:-rawSpan/2};
      const bend=Math.max(0,Math.min(height,values.bend.valueAt(t)));
      const diameter=Math.min(height,compact+1);
      el!.style.width=width+'px';el!.style.height=height+'px';
      shell.style.marginLeft=left+'px';
      shell.style.setProperty('--bend',bend+'px');
      const lift=docked?Math.min(1,Math.max(0,values.lift.valueAt(t))):0;
      if(docked&&skin){
        const limit=sub?gap/2:17;
        const outline=dockOutline(width,height,bend,lift,limit);
        skin.setAttribute('d',outline.path);
        shell.style.setProperty('--cap',outline.cap+'px');
        if(satellite) satellite.setAttribute('d',dockOutline(diameter,diameter,bend,0,gap/2).path);
      }
      shell.style.setProperty('--lift',lift*Math.round(Math.min(12,compact*.14))+'px');
      shell.style.setProperty('--diameter',diameter+'px');
      shell.style.setProperty('--slide',span-diameter+'px');
      shell.style.setProperty('--orbVisibility',String(Math.max(0,Math.min(1,(out-.35)*2,(compact+18-height)/16))));
      shell.style.setProperty('--neck',String(Math.min(1,Math.max(0,(1-out)*6))*Math.min(1,out*2)));
      const box=el!.getBoundingClientRect();
      const hit={x:box.x,y:box.y,width:box.width,height:box.height,docked:docked&&lift<.5,radius:docked?bend:radius,sub:sub&&out>.85&&height<=compact+3?span:0};
      const fingerprint=JSON.stringify(hit);
      if(fingerprint!==last.current){last.current=fingerprint;window.desk.hit(hit);}
      if(!resting)frame=requestAnimationFrame(draw);
    }
    const resize=()=>{cancelAnimationFrame(frame);draw();};
    window.addEventListener('resize',resize);
    draw();return ()=>{window.removeEventListener('resize',resize);cancelAnimationFrame(frame);};
  },[ref,values,w,h,sub,radius,top,compact,gap,docked,lifted,panel,style,viewport]);
}

export function Satellite({content,split,style}:{content:ReactNode;split:boolean;style:string}){
  const previous=useRef<ReactNode>(null);
  const [leaving,setLeaving]=useState(false);
  useLayoutEffect(()=>{
    if(content){previous.current=split?content:null;setLeaving(false);return;}
    if(!previous.current||style==='minimal'){previous.current=null;setLeaving(false);return;}
    setLeaving(true);
    const timer=setTimeout(()=>{previous.current=null;setLeaving(false);},style==='fast'?210:330);
    return ()=>clearTimeout(timer);
  },[!!content,split,style]);
  if(!content&&!leaving)return null;
  return <div className={'satellite'+(split||leaving?' separate':'')+(leaving?' retiring':'')} inert={leaving}>
    {(split||leaving)&&<><DockSkin/><i className="islandNeck"/></>}
    {content||previous.current}
  </div>;
}
