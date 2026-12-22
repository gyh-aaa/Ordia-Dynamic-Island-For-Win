import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('archiveApi', {
  call: (method: string, arg?: unknown) => ipcRenderer.invoke('app:call', method, arg),
  locate:(cb:(target:unknown)=>void)=>{
    const fn=(_:Electron.IpcRendererEvent,t:unknown)=>cb(t);
    ipcRenderer.on('app:locate',fn);return ()=>ipcRenderer.removeListener('app:locate',fn);
  },
  onState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
    ipcRenderer.on('app:state', listener);
    return () => ipcRenderer.removeListener('app:state', listener);
  }
});
