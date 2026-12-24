using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Windows.Media.Control;
using Windows.Storage.Streams;

partial class DesktopBridge {
    [DllImport("user32.dll")] static extern bool RegisterShellHookWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool DeregisterShellHookWindow(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int RegisterWindowMessage(string name);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int command);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    int shellId;
    readonly System.Collections.Generic.Dictionary<string,IntPtr> flashes=new System.Collections.Generic.Dictionary<string,IntPtr>();
    static string Messenger(IntPtr h){
        switch(AppName(WindowPid(h)).ToLowerInvariant()){
          case "wxwork":case "wecom":return "企业微信";
          case "wechat":case "weixin":return "微信";
          default:return "";
        }
    }
    bool ShellEvents(bool enabled){
        if(!enabled){if(shellId!=0)DeregisterShellHookWindow(Handle);shellId=0;flashes.Clear();return false;}
        if(shellId==0){
            int id=RegisterWindowMessage("SHELLHOOK");
            if(id==0||!RegisterShellHookWindow(Handle))throw new IOException("无法注册任务栏提醒");
            shellId=id;
        }
        return true;
    }
    void OnFlash(IntPtr h){
        string app=Messenger(h);
        if(app==""||Messenger(GetForegroundWindow())==app)return;
        flashes[app]=h;
        Send(new {eventName="flash",app});
    }
    void OnActivated(IntPtr h){
        string app=Messenger(h);
        if(app!=""&&flashes.Remove(app))Send(new {eventName="activated",app});
    }
    string AppIcon(string name){
        IntPtr h;
        if(!flashes.TryGetValue(name,out h)||Messenger(h)!=name)return null;
        using(var p=Process.GetProcessById(WindowPid(h)))
        using(var icon=Icon.ExtractAssociatedIcon(p.MainModule.FileName))
        using(var bmp=icon.ToBitmap())
        using(var buf=new MemoryStream()){
            bmp.Save(buf,ImageFormat.Png);
            return "data:image/png;base64,"+Convert.ToBase64String(buf.ToArray());
        }
    }
    bool Activate(string name){
        IntPtr h;
        if(!flashes.TryGetValue(name,out h)||!IsWindow(h)||Messenger(h)!=name)return false;
        if(!IsWindowVisible(h)){
            using(var p=Process.GetProcessById(WindowPid(h)))h=p.MainWindowHandle;
            if(h==IntPtr.Zero||Messenger(h)!=name)return false;
        }
        if(IsIconic(h))ShowWindowAsync(h,9);
        return SetForegroundWindow(h);
    }
    GlobalSystemMediaTransportControlsSessionManager manager;
    string artKey,art;
    static async Task<string> Thumbnail(IRandomAccessStreamReference thumbnail){
        if(thumbnail==null)return null;
        try{
            using(var stream=await thumbnail.OpenReadAsync()){
                if(stream.Size==0||stream.Size>4194304)return null;
                using(var input=stream.AsStreamForRead())
                using(var original=Image.FromStream(input))
                using(var small=new Bitmap(original,96,96))
                using(var buf=new MemoryStream()){
                    small.Save(buf,ImageFormat.Png);
                    return "data:image/png;base64,"+Convert.ToBase64String(buf.ToArray());
                }
            }
        }catch{return null;}
    }
    async Task<object> Media(Request req){
        if(manager==null)manager=await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        var s=manager.GetCurrentSession();
        if(s==null)return null;
        if(req.target=="next")return await s.TrySkipNextAsync();
        if(req.target=="prev")return await s.TrySkipPreviousAsync();
        if(req.target=="toggle")return await s.TryTogglePlayPauseAsync();
        var status=s.GetPlaybackInfo().PlaybackStatus;
        bool playing=status==GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
        if(!playing && status!=GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused)return null;
        var props=await s.TryGetMediaPropertiesAsync();
        if(props==null||String.IsNullOrWhiteSpace(props.Title))return null;
        var time=s.GetTimelineProperties();
        double seconds=time.Position.TotalSeconds;
        if(playing && time.LastUpdatedTime.Year>2000)seconds+=Math.Max(0,(DateTimeOffset.UtcNow-time.LastUpdatedTime).TotalSeconds);
        double duration=time.EndTime.TotalSeconds;
        string key=s.SourceAppUserModelId+props.Title+props.Artist;
        if(artKey!=key){art=await Thumbnail(props.Thumbnail);artKey=key;}
        return new {title=props.Title,artist=props.Artist,art,playing,seconds=Math.Max(0,Math.Min(seconds,duration)),duration,source=s.SourceAppUserModelId};
    }
    async void MediaReply(Request req){
        try{
            var value=await Media(req);
            Send(new {id=req.id,value});
        }catch(Exception e){manager=null;Send(new {id=req.id,error=e.Message});}
    }
}
