import {useState} from 'react';
import {DeskState,DesktopPrefs,shortcuts,HotKey} from '../../shared/desktop';
type Input={state:DeskState;change:(update:Partial<DesktopPrefs>)=>void};
export function Settings({state,change}:Input){
  const p=state.prefs;
  const [editing,setEditing]=useState('');
  const toggle=(key:keyof DesktopPrefs,title:string)=><label className="setting">{title}<input type="checkbox" role="switch" checked={!!p[key]} onChange={e=>change({[key]:e.target.checked})}/></label>;
  const range=(key:keyof DesktopPrefs,title:string,min:number,max:number,unit:string)=><label className="setting">{title}
    <span><input type="range" min={min} max={max} value={Number(p[key])} onChange={e=>change({[key]:Number(e.target.value)})}/><b>{p[key]}{unit}</b></span></label>;
  const select=(key:keyof DesktopPrefs,title:string,values:string[][])=><label className="setting">{title}
    <select value={String(p[key])} onChange={e=>change({[key]:e.target.value})}>{values.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>;
  const time=(key:'reminderAt'|'quietFrom'|'quietTo',title:string)=><label className="setting">{title}<input type="time" value={p[key]} onChange={e=>e.target.value&&change({[key]:e.target.value})}/></label>;
  return <div className="scroll preferences">
    <h3>工作日报</h3>
    {toggle('reports','复制作品名时提示日报')}
    <p>已同步 {state.catalog} 个作品名。关闭剪贴板历史后仍可单独匹配新复制的文字，仅在选择平台后写入日报。</p>
    {range('promptSeconds','选择提示停留',3,20,' 秒')}
    {select('reportStyle','复制格式',[['plain','纯文本'],['number','自动编号'],['date','按日期分组']])}
    {toggle('reminder','下班提醒 · 周五附周报')}{p.reminder&&time('reminderAt','提醒时间')}
    <h3>工作台反馈</h3>
    {toggle('feedbackAuto','后台自动检查')}
    {p.feedbackAuto&&select('feedbackInterval','检查间隔',[['60','1 分钟'],['120','2 分钟'],['300','5 分钟'],['600','10 分钟']])}
    {toggle('feedbackAlerts','反馈已解决时提醒')}
    {p.feedbackAlerts&&toggle('feedbackCompleteOnly','仅在全部解决时弹出')}
    <p>首次同步仅建立基准。免打扰时仍记录到「复测」，可手动检查。工作台按作品和平台返回汇总，包含所有人的反馈。</p>
    <footer><button onClick={()=>window.desk.call('open',{page:'reviews'})}>查看复测</button>
      <button disabled={!p.enabled} onClick={()=>window.desk.call('review',{cmd:'demo'}).catch(()=>{})}>预览提醒</button></footer>
    <h3>实时活动</h3>
    {toggle('tasks','工作台下载和上传')}{toggle('media','媒体信息与控制')}{toggle('split','同时显示主副岛')}
    <h3>消息提醒</h3>
    {toggle('wecom','企业微信')}{toggle('wechat','微信')}
    <p>根据任务栏闪烁提示，不读取正文。应用未发出闪烁信号时可能没有提醒。</p>
    {toggle('workOnly','09:00 – 18:00 只提醒企业微信')}
    {toggle('dnd','定时免打扰')}{p.dnd&&<>{time('quietFrom','开始')}{time('quietTo','结束')}</>}
    <footer>{[30,60].map(n=><button key={n} onClick={()=>change({muteUntil:Date.now()+n*60000})}>静音 {n} 分钟</button>)}
    {p.muteUntil>Date.now()&&<button onClick={()=>change({muteUntil:0})}>取消静音</button>}</footer>
    <h3>桌面与启动</h3>
    {toggle('enabled','常驻灵动岛')}{toggle('quietStart','启动时隐藏工作台')}{toggle('closeToTray','关闭工作台时保留托盘')}{toggle('autoStart','登录 Windows 时启动')}
    {select('screen','显示位置',[['primary','主显示器'],['follow','跟随鼠标'],...state.displays.map((d,i)=>[d.id,(i+1)+' · '+d.label])])}
    {toggle('dock','贴合屏幕顶部')}
    {p.dock?<>{select('browserMode','浏览器最大化时',[['auto','标签占位时收成细条'],['strip','始终显示细条'],['clock','始终显示时钟']])}<p>窗口最大化时自动隐藏秒数。鼠标停在细条上可展开，点击可打开暂存。</p></>:range('top','顶部间距',0,30,' px')}
    {range('scale','整体大小',80,130,'%')}{range('shift','水平偏移',-Math.round(state.width/2),Math.round(state.width/2),' px')}
    {toggle('hover','悬停展开快捷入口')}{toggle('idleFade','空闲时降低透明度')}{toggle('autoHide','空闲时收成细条')}{toggle('hideFull','全屏时隐藏')}
    {toggle('protect','尝试从屏幕捕获中隐藏')}{toggle('motion','弹性动效')}
    <h3>时钟</h3>
    {toggle('twelve','12 小时制')}{toggle('seconds','显示秒数')}{toggle('decor','昼夜图标')}
    {select('side','右侧信息',[['weekday','星期'],['date','日期'],['count','暂存数量'],['none','留空']])}
    <h3>桌面贴图</h3>
    {toggle('restorePins','下次启动恢复贴图')}{toggle('snapPins','拖动时吸附屏幕边缘')}{toggle('plainPins','新贴图使用直角无边框')}
    <p>按住 Shift 拖出图片可在任意窗口上贴图。拖动贴图边缘或滚动滚轮缩放，Ctrl + 滚轮调整透明度，Alt + 拖动查看局部。启用穿透后可在贴图管理中解除。</p>
    <h3>文件和剪贴板</h3>
    {toggle('duplicate','默认暂存独立副本')}{toggle('record','记录本机剪贴板')}
    {select('images','复制图片时',[['notify','显示缩略图'],['silent','仅记录'],['stash','自动加入暂存']])}
    {toggle('privacy','提醒中隐藏图片')}
    <label className="appList">忽略这些来源进程（逗号分隔）
      <input key={p.ignore} defaultValue={p.ignore} onBlur={e=>change({ignore:e.target.value})} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/></label>
    {range('textDays','文字与文件保留',1,90,' 天')}{range('imageDays','图片保留',1,30,' 天')}
    {range('maxCount','历史上限',50,3000,' 条')}{range('maxMB','图片缓存',50,2000,' MB')}
    <p>保留期限和上限只约束未收藏的记录。调整后立即生效。</p>
    <h3>全局快捷键</h3>
    {(Object.keys(shortcuts) as HotKey[]).map(key=><div key={key} className="setting">{shortcuts[key]}
      <button className="key" onClick={()=>setEditing(key)} onBlur={()=>setEditing('')} onKeyDown={e=>{
        if(editing!==key)return;
        e.preventDefault();e.stopPropagation();
        if(e.key==='Escape'){setEditing('');return;}
        if(e.key==='Delete'||e.key==='Backspace'){change({[key]:''});setEditing('');return;}
        if(!(e.altKey||e.ctrlKey||e.metaKey)||!/^[a-z0-9]$/i.test(e.key))return;
        change({[key]:[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.metaKey&&'Super',e.key.toUpperCase()].filter(Boolean).join('+')});setEditing('');
      }}>{editing===key?'按下组合键':p[key]||'未设置'}</button></div>)}
    <p>点击后按下修饰键与字母或数字。按 Delete 禁用。</p>
    {state.errors.map(e=><p className="warn" key={e}>{e}</p>)}
    <button className="wide" onClick={()=>window.desk.call('work')}>打开组件工作台</button>
  </div>;
}
