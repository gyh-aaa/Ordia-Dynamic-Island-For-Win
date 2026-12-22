import {contextBridge,ipcRenderer} from 'electron';

contextBridge.exposeInMainWorld('pinWindow',{
  call:(method:string,arg?:unknown)=>ipcRenderer.invoke('pin:call',method,arg),
  listen:(cb:(event:unknown)=>void)=>{
    const fn=(_:unknown,event:unknown)=>cb(event);
    ipcRenderer.on('pin:event',fn);
    return ()=>ipcRenderer.removeListener('pin:event',fn);
  }
});
