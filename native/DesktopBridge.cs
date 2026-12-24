using System;
using System.Collections.Specialized;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

sealed partial class DesktopBridge : Form {
    [DllImport("user32.dll")] static extern bool AddClipboardFormatListener(IntPtr h);
    [DllImport("user32.dll")] static extern bool RemoveClipboardFormatListener(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out WinRect r);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint SendInput(uint n,KeyInput[] keys,int size);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread,ref GuiThread info);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point point);
    [StructLayout(LayoutKind.Sequential)] struct GuiThread {
        public int size,flags;
        public IntPtr active,focus,capture,menu,move,caret;
        public WinRect rect;
    }
    static object CaretPosition(){
        GuiThread info=new GuiThread{size=Marshal.SizeOf(typeof(GuiThread))};
        if(!GetGUIThreadInfo(0,ref info) || info.caret==IntPtr.Zero)return null;
        Point position=new Point(info.rect.left,info.rect.bottom);
        if(!ClientToScreen(info.caret,ref position))return null;
        return new {x=position.X,y=position.Y};
    }
    [StructLayout(LayoutKind.Sequential)] struct WinRect { public int left,top,right,bottom; }
    // x64 INPUT union is 32 bytes, aligned at offset 8.
    [StructLayout(LayoutKind.Explicit, Size=40)] struct KeyInput {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public ushort key;
        [FieldOffset(12)] public uint flags;
        public KeyInput(ushort code,bool up):this(){type=1;key=code;flags=up?2u:0u;}
    }
    public sealed class Request {
        public int id {get;set;}
        public string cmd {get;set;}
        public string[] files {get;set;}
        public string target {get;set;}
        public bool enabled {get;set;}
        public uint seq {get;set;}
        public int center {get;set;}
        public int half {get;set;}
        public int y {get;set;}
    }
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    bool watching;
    readonly int parent;
    readonly System.Windows.Forms.Timer debounce = new System.Windows.Forms.Timer{Interval=60};
    readonly System.Windows.Forms.Timer escape = new System.Windows.Forms.Timer{Interval=40};
    DesktopBridge(int pid){
        escape.Tick+=delegate{
            if(GetAsyncKeyState(27)<0){escape.Stop();Send(new {eventName="dismiss"});}
        };
        parent=pid;
        debounce.Tick+=delegate{
            debounce.Stop();
            if(watching)Send(new {eventName="change",seq=GetClipboardSequenceNumber()});
        };
    }
    static int WindowPid(IntPtr h){int pid;GetWindowThreadProcessId(h,out pid);return pid;}
    static string AppName(int pid){
        try{using(var p=Process.GetProcessById(pid))return p.ProcessName;}catch{return "";}
    }
    void Send(object data){Console.WriteLine(json.Serialize(data));}
    protected override void WndProc(ref Message m){
        if(shellId!=0 && m.Msg==shellId){
            long code=m.WParam.ToInt64()&65535;
            if(code==0x8006)OnFlash(m.LParam);
            else if((code==4 || code==0x8004)&&flashes.Count!=0)OnActivated(m.LParam);
        }
        if(m.Msg==0x031D && watching){debounce.Stop();debounce.Start();}
        base.WndProc(ref m);
    }
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder value,int length);
    [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SendMessageTimeout(
        IntPtr h,uint message,IntPtr wParam,IntPtr lParam,uint flags,uint timeout,out IntPtr result);

    // Ask only which areas of the title strip are draggable. Never read tab names or page content.
    static bool Occupied(IntPtr h,int center,int half,int y){
        foreach(int x in new[]{center-half,center,center+half}){
            IntPtr hit;
            var point=new IntPtr((x&0xffff)|((y&0xffff)<<16));
            if(SendMessageTimeout(h,0x84,IntPtr.Zero,point,2,20,out hit)==IntPtr.Zero)return false;
            if(hit.ToInt64()==1)return true; // HTCLIENT, rather than blank HTCAPTION
        }
        return false;
    }
    static bool Browser(int pid){
        switch(AppName(pid).ToLowerInvariant()){
            case "chrome":case "msedge":case "firefox":case "brave":case "vivaldi":case "opera":return true;
            default:return false;
        }
    }
    static bool Maximized(IntPtr h,Rectangle area){
        if(h==IntPtr.Zero||IsIconic(h))return false;
        var name=new StringBuilder(64);
        GetClassName(h,name,name.Capacity);
        if(name.ToString()=="Progman"||name.ToString()=="WorkerW"||name.ToString()=="Shell_TrayWnd")return false;
        WinRect r;
        return IsZoomed(h)||(GetWindowRect(h,out r)&&r.left<=area.Left&&r.top<=area.Top&&r.right>=area.Right&&r.bottom>=area.Bottom);
    }
    static bool FullScreen(IntPtr h,int pid){
        if(h==IntPtr.Zero||IsIconic(h)||AppName(pid).Equals("explorer",StringComparison.OrdinalIgnoreCase))return false;
        WinRect r;
        if(!GetWindowRect(h,out r))return false;
        Rectangle b=Screen.FromHandle(h).Bounds;
        return r.left==b.Left && r.top==b.Top && r.right==b.Right && r.bottom==b.Bottom;
    }
    static string Target(IntPtr h,int pid){return h.ToInt64()+"/"+pid;}
    bool Paste(string target,uint sequence){
        if(String.IsNullOrEmpty(target))return false;
        var parts=target.Split('/');
        IntPtr h=new IntPtr(long.Parse(parts[0]));
        int pid=WindowPid(h);
        if(pid==parent||pid==0||Target(h,pid)!=target||!IsWindowVisible(h)||IsIconic(h))return false;
        IntPtr current=GetForegroundWindow();
        if(current!=h && current!=IntPtr.Zero && WindowPid(current)!=parent)return false;
        if(current!=h && !SetForegroundWindow(h))return false;
        for(int i=0;i<25;i++){
            if(GetForegroundWindow()==h && GetAsyncKeyState(18)>=0 && GetAsyncKeyState(16)>=0 &&
                GetAsyncKeyState(17)>=0 && GetAsyncKeyState(91)>=0 && GetAsyncKeyState(92)>=0){
                if(GetClipboardSequenceNumber()!=sequence||WindowPid(h)!=pid)return false;
                var keys=new[]{new KeyInput(17,false),new KeyInput(86,false),new KeyInput(86,true),new KeyInput(17,true)};
                return SendInput(4,keys,Marshal.SizeOf(typeof(KeyInput)))==4;
            }
            Thread.Sleep(12);
        }
        return false;
    }
    object ReadClip(){
        uint seq=GetClipboardSequenceNumber();
        int pid=WindowPid(GetClipboardOwner());
        string source=AppName(pid);
        if(source=="")source=AppName(WindowPid(GetForegroundWindow()));
        var data=Clipboard.GetDataObject();
        if(data==null)throw new IOException("剪贴板暂不可用");
        bool blocked=data.GetDataPresent("ExcludeClipboardContentFromMonitorProcessing",false);
        var flag=data.GetData("CanIncludeInClipboardHistory",false);
        if(flag is Stream && ((Stream)flag).ReadByte()==0)blocked=true;
        string[] paths=blocked?null:data.GetData(DataFormats.FileDrop,true) as string[];
        return new {seq,source,blocked,files=paths};
    }
    object Call(Request req){
        switch(req.cmd){
            case "pinDrag":return DragImages(req);
            case "escape":escape.Enabled=req.enabled;return escape.Enabled;
            case "events":return ShellEvents(req.enabled);
            case "activate":return Activate(req.target);
            case "appIcon":return AppIcon(req.target);
            case "watch":
                if(req.enabled!=watching){
                    if(req.enabled && !AddClipboardFormatListener(Handle))throw new IOException("无法监听系统剪贴板");
                    if(!req.enabled)RemoveClipboardFormatListener(Handle);
                    watching=req.enabled;
                }
                return watching;
            case "read":return ReadClip();
            case "files":
                var files=new StringCollection();
                files.AddRange(req.files);
                Clipboard.SetFileDropList(files);
                return GetClipboardSequenceNumber();
            case "seq":return GetClipboardSequenceNumber();
            case "front":
                IntPtr h=GetForegroundWindow();
                int pid=WindowPid(h);
                var monitor=Screen.FromHandle(h);
                var rect=monitor.Bounds;
                bool full=pid!=parent&&FullScreen(h,pid);
                bool maximized=!full&&Maximized(h,monitor.WorkingArea);
                bool browser=maximized&&Browser(pid);
                bool crowded=browser&&req.half>0&&rect.Contains(req.center,req.y)&&Occupied(h,req.center,req.half,req.y);
                return new {target=pid==0||pid==parent?"":Target(h,pid),caret=req.enabled?null:CaretPosition(),full,maximized,browser,crowded,x=rect.Left+rect.Width/2,y=rect.Top+rect.Height/2};
            case "paste":return Paste(req.target,req.seq);
            default:throw new ArgumentException("未知请求");
        }
    }
    void HandleLine(string line){
        Request req=null;
        try{req=json.Deserialize<Request>(line);if(req.cmd=="media"){MediaReply(req);return;}Send(new {id=req.id,value=Call(req)});}
        catch(Exception e){Send(new {id=req==null?0:req.id,error=e.Message});}
    }
    void Listen(){
        try{
            string line;
            while((line=Console.ReadLine())!=null){
                string input=line;
                BeginInvoke(new Action(delegate{HandleLine(input);}));
            }
        }finally{if(!IsDisposed)BeginInvoke(new Action(Application.ExitThread));}
    }
    [STAThread] public static void Main(string[] args){
        if(args.Length!=1)return;
        Console.InputEncoding=new UTF8Encoding(false);
        Console.OutputEncoding=new UTF8Encoding(false);
        SetProcessDPIAware();
        using(var bridge=new DesktopBridge(int.Parse(args[0]))){
            var handle=bridge.Handle;
            new Thread(bridge.Listen){IsBackground=true}.Start();
            Application.Run();
        }
    }
}

