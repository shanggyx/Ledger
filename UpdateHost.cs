// Headless installer and relauncher. All progress is shown inside Ledger.
// A validation launch never creates a visible window. No credential is passed to this process.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

internal sealed class LedgerUpdateJob {
    internal string Folder, Root, Version, Hash, Mode, Kind, Id, InstalledExe, Package, LogFile;
    internal long Started;
    internal bool Installed;
    internal bool Test { get { return Mode=="verify" || Mode=="apply-check" || Mode=="verify-reopen"; } }
    internal bool Apply { get { return Mode=="apply" || Mode=="apply-check"; } }
    internal double Elapsed { get { return Math.Max(0,(DateTime.UtcNow.Ticks/10000 - 62135596800000L - Started)/1000.0); } }
    private int Last=-1;
    private readonly JavaScriptSerializer json=new JavaScriptSerializer();
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();

    internal LedgerUpdateJob(string[] args){
        if(args.Length!=5)throw new ArgumentException("Invalid update arguments");
        Version=args[0]; Kind=args[1]; Hash=args[2]; Mode=args[3];
        Started=Int64.Parse(args[4],CultureInfo.InvariantCulture);
        if(!Regex.IsMatch(Version,@"^\d{1,4}\.\d{1,4}\.\d{1,4}$") ||
           (Kind!="Update" && Kind!="Setup") || !Regex.IsMatch(Hash,"^[a-f0-9]{64}$") ||
           (!Test && !Apply && Mode!="finish" && Mode!="reopen"))throw new ArgumentException("Invalid update plan");
        var dir=new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
        Folder=dir.FullName; Id=dir.Name;
        if(!Regex.IsMatch(Id,"^[0-9a-f]{32}$") || dir.Parent.Name!="Updates" || dir.Parent.Parent.Name!="Temp")throw new ArgumentException("Invalid job path");
        Root=dir.Parent.Parent.Parent.FullName.TrimEnd('\\');
        string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string pointer=Path.Combine(local,"PersonalAppPaths","Ledger.path");
        string expected=Path.Combine(local,"Ledger");
        try{expected=File.ReadAllLines(pointer)[1];}
        catch(FileNotFoundException){}catch(DirectoryNotFoundException){}
        if(!String.Equals(Root,expected,StringComparison.OrdinalIgnoreCase))throw new ArgumentException("Invalid workspace");
        LogFile=Path.Combine(Root,Test?"QA":"Logs","restart-"+Version+".log");
        Directory.CreateDirectory(Path.GetDirectoryName(LogFile));
        var install=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.shanggyx.Ledger_is1","InstallLocation",null) as string;
        if(String.IsNullOrEmpty(install)||!Path.IsPathRooted(install))throw new IOException("未找到拾账安装目录。请使用完整安装包。");
        InstalledExe=Path.Combine(install,"Ledger.exe");
        string pack=Path.Combine(Kind=="Update"?Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Ledger","Updates"):Path.Combine(Root,"Builds",Version),"Ledger-"+Kind+"-"+Version+"-x64.exe");
        Package=Path.GetFullPath(pack);
    }

    internal void Log(string line){
        try{File.AppendAllText(LogFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff")+" "+Id.Substring(0,8)+" "+Mode+" "+line+Environment.NewLine,new UTF8Encoding(false));}catch{}
    }
    internal void Mark(int value,string phase,string detail){
        if(value<Last)return;
        if(Last!=value)Log(value+"% "+phase+" "+detail);
        Last=value;
    }
    internal void Record(string status,string note){
        var payload=new {status=status,message=note,version=Version,id=Id,mode=Mode,seconds=Math.Round(Elapsed,2)};
        try{
            File.WriteAllText(Path.Combine(Folder,"result.json"),json.Serialize(payload),new UTF8Encoding(false));
            if(!Test)File.WriteAllText(Path.Combine(Root,"Logs","last-update.json"),json.Serialize(payload),new UTF8Encoding(false));
        }catch(Exception ex){Log("记录结果失败 "+ex.GetType().Name);}
    }
    private bool Current(){
        var path=Path.Combine(Path.GetDirectoryName(InstalledExe),"resources","app","package.json");
        if(!File.Exists(path)||!File.Exists(InstalledExe))return false;
        var meta=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(path));
        return meta.ContainsKey("version") && (string)meta["version"]==Version;
    }
    private void ReadProgress(){
        try{
            int n;
            if(!Int32.TryParse(File.ReadAllText(Path.Combine(Folder,"setup-progress.txt")).Trim(),out n)||n<35||n>90||n<=Last)return;
            if(n<59)Mark(n,"正在检查安装环境","校验运行时和共享依赖");
            else if(n<87)Mark(n,"正在安装更新","写入应用文件，保留原有账本和设置");
            else Mark(n,"正在完成安装","检查程序文件和系统入口");
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    private ProcessStartInfo StartInfo(string filename,string args,bool background){
        var info=new ProcessStartInfo(filename,args);
        info.UseShellExecute=false;
        info.CreateNoWindow=true;
        info.WorkingDirectory=Path.GetDirectoryName(filename);
        if(background)info.WindowStyle=ProcessWindowStyle.Hidden;
        info.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        info.EnvironmentVariables["TEMP"]=info.EnvironmentVariables["TMP"]=Path.Combine(Root,"Temp");
        return info;
    }
    private void Install(){
        if(Mode=="reopen" || Mode=="verify-reopen"){
            if(!Current())throw new IOException("请先完成安装再打开拾账。");
            Installed=true; return;
        }
        Mark(30,"正在校验安装包","确认版本 "+Version+" 和安装包完整性");
        if(!File.Exists(Package))throw new IOException("找不到更新包，请在拾账中重新检查更新。");
        // Hold the checked file read-only until setup has completed.
        using(var locked=new FileStream(Package,FileMode.Open,FileAccess.Read,FileShare.Read,1024*1024,FileOptions.SequentialScan)){
            using(var sha=SHA256.Create()){
                string actual=BitConverter.ToString(sha.ComputeHash(locked)).Replace("-","").ToLowerInvariant();
                if(actual!=Hash)throw new IOException("安装包校验未通过。未安装，请重新检查更新。");
            }
            Mark(35,"正在启动安装程序",Kind=="Update"?"复用现有运行时，仅更新程序文件":"安装完整应用和运行时");
            var args="/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /SP- /LOG=\""+LogFile+".setup\"";
            var info=StartInfo(Package,args,true);
            info.EnvironmentVariables["LEDGER_PROGRESS_ID"]=Id;
            info.EnvironmentVariables["LEDGER_PROGRESS_DIR"]=Folder.TrimEnd('\\');
            using(var child=Process.Start(info)){
                while(!child.WaitForExit(100))ReadProgress();
                ReadProgress();
                Log("Installer exit "+child.ExitCode);
                if(child.ExitCode!=0)throw new IOException("安装未完成（代码 "+child.ExitCode+"）。请检查剩余空间或关闭仍在使用程序文件的窗口后重试。");
            }
        }
        Mark(91,"正在检查安装结果","核对已安装版本 v"+Version);
        if(!Current())throw new IOException("目标版本未安装完成，请重试或使用完整安装包。");
        Installed=true;
    }
    private bool HasReadyWindow(){
        try{
            var receipt=Path.Combine(Folder,"window-ready.txt");
            if(!File.Exists(receipt))return false;
            var proof=File.ReadAllLines(receipt);
            if(proof.Length!=4||proof[0]!=Version||proof[1]!=Id)return false;
            int pid=Int32.Parse(proof[2],CultureInfo.InvariantCulture);
            var hwnd=new IntPtr(Int64.Parse(proof[3],CultureInfo.InvariantCulture));
            uint owner;
            GetWindowThreadProcessId(hwnd,out owner);
            if(owner!=(uint)pid||!IsWindowVisible(hwnd))return false;
            using(var child=Process.GetProcessById(pid)){
                if(child.SessionId!=Process.GetCurrentProcess().SessionId||!String.Equals(child.MainModule.FileName,InstalledExe,StringComparison.OrdinalIgnoreCase))return false;
                Log("Window visible, ready and verified pid="+pid+" active="+(GetForegroundWindow()==hwnd));
                return true;
            }
        }catch{return false;}
    }
    private bool TestBoot(){
        string file=Path.Combine(Root,"QA","Check","boot-"+Version+".json");
        if(!File.Exists(file))return false;
        var data=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(file));
        return (string)data["version"]==Version && (string)data["job"]==Id && !(bool)data["visible"] && ((bool)data["ready"]||(bool)data["login"]);
    }
    private void OpenLedger(){
        Mark(94,"正在重启拾账","安装已完成，正在打开 v"+Version);
        int attempts=Test?1:2;
        for(int i=0;i<attempts;i++){
            if(!Test&&HasReadyWindow())return;
            var info=StartInfo(InstalledExe,(Test?"--ledger-check":"--ledger-after-update")+" --noerrdialogs --ledger-update-id="+Id,Test);
            var watch=Stopwatch.StartNew();
            using(var child=Process.Start(info)){
                Log("Started pid="+child.Id+" attempt="+(i+1));
                Mark(97,"正在打开拾账",i==0?"等待账本首页或登录页就绪":"正在重试启动，请稍候");
                while(watch.ElapsedMilliseconds<16000){
                    if(!Test&&HasReadyWindow())return;
                    if(child.WaitForExit(90)){
                        if(Test&&child.ExitCode==0&&TestBoot())return;
                        if(!Test&&HasReadyWindow())return;
                        Log("Child exit "+child.ExitCode);
                        break;
                    }
                }
                if(!child.HasExited){
                    if(!Test&&HasReadyWindow())return;
                    throw new IOException("安装成功，暂未确认拾账窗口已打开。可以稍后重试打开，无需重新安装。");
                }
            }
            if(i+1<attempts)Thread.Sleep(280);
        }
        throw new IOException("安装已完成，但拾账未正常启动。请重试打开或从开始菜单打开拾账。");
    }
    internal void Execute(){
        Last=-1;
        if(!Installed)Install();
        if(Apply){Record("installed","应用文件已安装");return;}
        OpenLedger();
        Mark(100,Test?"隐藏验收通过":"拾账已就绪","v"+Version);
        Record("ready",Test?"隐藏验收通过":"已打开拾账");
    }
    internal void Failed(Exception ex){
        Log("Failure "+ex.GetType().Name+" "+ex.Message);
        Record(Installed?"reopen-failed":"failed",ex.Message);
    }
}

internal static class Entry {
    [STAThread] public static int Main(string[] args){
        LedgerUpdateJob job=null;
        try{
            job=new LedgerUpdateJob(args);
            job.Execute();
            return 0;
        }catch(Exception ex){
            if(job!=null)job.Failed(ex);
            return 1;
        }
    }
}
