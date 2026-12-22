import {useEffect,useState} from 'react';
import {Eye,EyeOff,Grid2X2,MousePointer2,Pin,PinOff,Lock,Unlock,X,Images} from 'lucide-react';
import type {DeskState} from '../../shared/desktop';
import type {PinSummary} from '../../shared/pins';

function Photo({item}:{item:PinSummary}){
  const [src,set]=useState('');
  useEffect(()=>{
    let live=true;
    window.desk.call('pinThumb',{id:item.id}).then(s=>{if(live)set(s);}).catch(()=>{});
    return ()=>{live=false;};
  },[item.id]);
  return src?<img src={src} draggable={false}/>:<Images/>;
}
export function PinBoard({state,warn}:{state:DeskState;warn:(m:string)=>void}){
  const [confirm,ask]=useState(false);
  const {pins}=state;
  const show=pins.every(p=>p.hidden);
  const manage=(cmd:string,id?:string)=>void window.desk.call('pinManage',{cmd,id}).catch(e=>warn(e.message));
  return <>
    <div className="pinActions">
      <button disabled={!pins.length} onClick={()=>manage('toggle')}>{show?<Eye/>:<EyeOff/>}{show?'全部显示':'全部隐藏'}</button>
      <button disabled={!pins.length} onClick={()=>manage('arrange')}><Grid2X2/>自动排列</button>
      <button disabled={!pins.some(p=>p.through)} onClick={()=>manage('unlock')}>解除穿透</button>
      <button className="warn" disabled={!pins.length} onClick={()=>ask(true)}>全部关闭</button>
    </div>
    {pins.length?<div className="pinList scroll">{pins.map(item=><div className="pinRow" key={item.id}>
      <button className="findPin" title="定位并解除穿透" onClick={()=>manage('focus',item.id)}>
        <Photo item={item}/><span className="entryText"><strong>{item.name}</strong>
        <small>{item.size.width} × {item.size.height}{item.hidden?' · 已隐藏':''}{item.through?' · 穿透':''}</small></span>
      </button>
      <button className="round" title={item.hidden?'显示':'隐藏'} onClick={()=>manage('toggle',item.id)}>{item.hidden?<EyeOff/>:<Eye/>}</button>
      <button className={'round '+(item.top?'on':'')} title={item.top?'取消置顶':'置顶'} onClick={()=>manage('top',item.id)}>{item.top?<Pin/>:<PinOff/>}</button>
      <button className={'round '+(item.locked?'on':'')} title={item.locked?'解锁位置':'锁定位置'} onClick={()=>manage('locked',item.id)}>{item.locked?<Lock/>:<Unlock/>}</button>
      <button className={'round '+(item.through?'on':'')} title={item.through?'解除穿透':'鼠标穿透'} onClick={()=>manage('through',item.id)}><MousePointer2/></button>
      <button className="round" title="关闭贴图" onClick={()=>manage('close',item.id)}><X/></button>
    </div>)}</div>:<div className="empty"><Pin/><strong>还没有桌面贴图</strong><small>将截图拖到桌面，或按住 Shift 拖到任意窗口</small></div>}
    <small className="hint">点击缩略图定位 · 拖回灵动岛可收回暂存</small>
    {confirm&&<div className="veil"><div className="confirm">
      <h2>关闭全部贴图？</h2><p>未另存的编辑会丢失，剪贴板和暂存记录不变。</p>
      <footer><button onClick={()=>ask(false)}>取消</button><button className="warn" onClick={()=>{ask(false);manage('close');}}>确认关闭</button></footer>
    </div></div>}
  </>;
}
