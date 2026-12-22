import {contextBridge,ipcRenderer,webUtils} from 'electron';
function listen(channel:string,cb:(value:any)=>void){
  const listener=(_e:unknown,arg:unknown)=>cb(arg);
  ipcRenderer.on(channel,listener);
  return ()=>ipcRenderer.removeListener(channel,listener);
}
contextBridge.exposeInMainWorld('desk',{
  call:(method:string,arg?:unknown)=>ipcRenderer.invoke('desk:call',method,arg),
  state:(cb:(s:unknown)=>void)=>listen('desk:state',cb),
  event:(cb:(e:unknown)=>void)=>listen('desk:event',cb),
  blur:(cb:()=>void)=>listen('desk:blur',cb),
  path:(file:File)=>webUtils.getPathForFile(file),
  hit:(rect:unknown)=>ipcRenderer.send('desk:hit',rect),
  drag:(ids:string[],shift:boolean)=>ipcRenderer.send('desk:drag',ids,shift)
});
