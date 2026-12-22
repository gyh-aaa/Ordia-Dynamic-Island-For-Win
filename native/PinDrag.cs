using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

partial class DesktopBridge {
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window,uint flags);

    // A desktop ListView lives under Progman or WorkerW. Folder windows do not.
    static bool IsDesktop(Point p){
        IntPtr root=GetAncestor(WindowFromPoint(p),2);
        if(root==IntPtr.Zero)return false;
        var name=new StringBuilder(64);
        GetClassName(root,name,name.Capacity);
        return (name.ToString()=="Progman"||name.ToString()=="WorkerW") &&
            AppName(WindowPid(root)).Equals("explorer",StringComparison.OrdinalIgnoreCase);
    }
    sealed class Preview : Form {
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams {
            get { var p=base.CreateParams;p.ExStyle|=0x08000000|0x80|0x20;return p; }
        }
        public Preview(Image image){
            FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;
            TopMost=true;ShowInTaskbar=false;Opacity=.85;BackColor=Color.FromArgb(22,24,30);
            BackgroundImage=image;BackgroundImageLayout=ImageLayout.Zoom;
            double ratio=Math.Min(138.0/image.Width,100.0/image.Height);
            Size=new Size(Math.Max(18,(int)(image.Width*ratio)),Math.Max(18,(int)(image.Height*ratio)));
            using(var shape=new GraphicsPath()){
                shape.AddArc(0,0,16,16,180,90);shape.AddArc(Width-16,0,16,16,270,90);
                shape.AddArc(Width-16,Height-16,16,16,0,90);shape.AddArc(0,Height-16,16,16,90,90);
                shape.CloseFigure();Region=new Region(shape);
            }
        }
        public void Follow(Point p){
            var a=Screen.FromPoint(p).WorkingArea;
            Location=new Point(p.X+Width+18>a.Right?p.X-Width-15:p.X+15,p.Y+Height+18>a.Bottom?p.Y-Height-15:p.Y+15);
        }
    }
    bool dragging;
    object DragImages(Request req){
        if(dragging||req.files==null||req.files.Length==0)return null;
        dragging=true;
        var data=new DataObject();
        data.SetData(DataFormats.FileDrop,req.files);
        object result=null;
        bool hover=false;
        var zone=new Rectangle(req.center-req.half,req.y,2*req.half,Math.Max(1,req.half/2));
        QueryContinueDragEventHandler decide=delegate(object sender,QueryContinueDragEventArgs e){
            if(e.EscapePressed||(e.KeyState&2)!=0){e.Action=DragAction.Cancel;return;}
            Point p=Cursor.Position;
            bool force=req.enabled||(e.KeyState&4)!=0||GetAsyncKeyState(16)<0;
            bool pin=force||zone.Contains(p);
            if(hover!=pin){hover=pin;Send(new {eventName="pinHover",active=hover});}
            if((e.KeyState&1)!=0)return;
            if(pin||IsDesktop(p)){
                result=new {x=p.X,y=p.Y};
                // Cancel the OLE file drop before returning a pin location.
                e.Action=DragAction.Cancel;
            }else e.Action=DragAction.Drop;
        };
        QueryContinueDrag+=decide;
        Preview ghost=null;
        Image image=null;
        var follow=new System.Windows.Forms.Timer{Interval=16};
        try{
            try{
                image=Image.FromFile(req.files[0]);
                ghost=new Preview(image);ghost.Follow(Cursor.Position);ghost.Show();
                follow.Tick+=delegate{ghost.Follow(Cursor.Position);};follow.Start();
            }catch{ /* A format without a GDI+ preview can still be dragged. */ }
            // Loading a large preview may outlast a short drag. Do not start an
            // OLE loop with the button already up: it may wait for another click.
            if(GetAsyncKeyState(1)>=0){
                var released=new QueryContinueDragEventArgs(0,GetAsyncKeyState(27)<0,DragAction.Drop);
                decide(this,released);
            }else DoDragDrop(data,DragDropEffects.Copy);
            return result;
        }finally{
            follow.Dispose();if(ghost!=null)ghost.Dispose();if(image!=null)image.Dispose();
            QueryContinueDrag-=decide;dragging=false;
        }
    }
}
