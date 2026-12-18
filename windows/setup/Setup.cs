// LED Studio for Windows: the setup program, and the small program the Start menu runs afterwards.
//
// It is one file that does both jobs. Run as "LED-Studio-v1.392-BETA8-Windows-Setup.exe" (what is in the download) it is the installer: a window that walks
// through finding Python, choosing a folder, copying the program and starting it. The installer puts a copy of
// itself in the install folder as "LED Studio.exe", and that copy is what the shortcuts run:
//   LED Studio.exe                 start the server if it is not running, then open LED Studio in the browser
//   LED Studio.exe --start-server  start the server and nothing else (used when you sign in to Windows)
//   LED Studio.exe --stop          stop the server
//   LED Studio.exe --uninstall     remove LED Studio from this PC
//   LED Studio.exe --logs          open the folder with the logs (setup.log from this program, led-studio.log from the server)
//   LED Studio.exe --service       what Windows runs as the "LED Studio" service: keeps the server running
// The program it installs is the copy packed inside this file when it was built, and nothing else: the download
// is this one file.
//
// Built with the C# compiler that comes with Windows (build.ps1), so it is written in the C# that compiler knows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text.RegularExpressions;
using System.ServiceProcess;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle(Core.Name + " " + Core.Beta)]
[assembly: AssemblyDescription("LED Studio and Remote: make light effects on a computer, play them from a phone")]
[assembly: AssemblyProduct(Core.Name + " " + Core.Beta)]
[assembly: AssemblyCompany("LED Studio")]
[assembly: AssemblyCopyright("LED Studio")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion(Core.Version + ".0.0")]
[assembly: AssemblyInformationalVersion(Core.Version + " " + Core.Beta)]

class Options
{
    public string Dir = Core.DefaultDir;
    public bool Startup = true, Service = true, Firewall = true, Desktop = false, Shortcuts = true, Launch = true;
    public bool Clean = false;      // a clean install: the program's own files are taken away first; what the person made is kept
}

static class Core
{
    public const string Name = "LED Studio";
    public const string Version = "1.392";               // the same number as VERSION in led-studio/server.py
    public const string Beta = "BETA8";           // the same as BETA in led-studio/server.py
    public static string Shown { get { return Version + (Beta.Length > 0 ? " " + Beta : ""); } }
    public const string InstalledExe = "LED Studio.exe";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\LED Studio";

    public static string DefaultDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Name); } }
    public static string ExePath { get { return Assembly.GetExecutingAssembly().Location; } }
    public static string ExeDir { get { return Path.GetDirectoryName(ExePath); } }
    static string StartMenuDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name); } }
    static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"); } }

    // ---------- the log ----------
    // What the setup program, the Start menu entries and the service do is written to logs\setup.log in the
    // install folder (the server keeps its own log, led-studio.log, in the same place), for when someone needs
    // help. While there is no install folder to write in, it goes to the temporary folder instead.
    static string logFolder;

    public static string LogFolder(string dir) { return logFolder ?? Path.Combine(dir, "logs"); }

    public static void Log(string dir, string text)
    {
        string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + text.Replace("\r\n", "\n").Replace("\n", "\r\n    ") + "\r\n";
        foreach (string folder in new[] { Path.Combine(dir, "logs"), Path.GetTempPath() })
        {
            try
            {
                Directory.CreateDirectory(folder);
                string file = Path.Combine(folder, folder == Path.GetTempPath() ? "LED-Studio-setup.log" : "setup.log");
                try { if (File.Exists(file) && new FileInfo(file).Length > 300000) { File.Copy(file, file + ".old", true); File.Delete(file); } } catch { }
                File.AppendAllText(file, line);
                logFolder = folder;
                return;
            }
            catch { }
        }
    }

    // ---------- running things without a window ----------

    // Runs a program hidden and returns what it printed, or null if it could not be run or took too long.
    public static string Run(string file, string arguments, int seconds, out int code)
    {
        code = -1;
        try
        {
            ProcessStartInfo info = new ProcessStartInfo(file, arguments);
            info.UseShellExecute = false; info.CreateNoWindow = true; info.RedirectStandardOutput = true; info.RedirectStandardError = true;
            using (Process p = Process.Start(info))
            {
                p.ErrorDataReceived += delegate { };
                p.BeginErrorReadLine();
                string text = null;
                Thread reader = new Thread(delegate() { try { text = p.StandardOutput.ReadToEnd(); } catch { } });
                reader.Start();
                if (!p.WaitForExit(seconds * 1000)) { try { p.Kill(); } catch { } return null; }
                reader.Join(2000);
                code = p.ExitCode;
                return text ?? "";
            }
        }
        catch { return null; }
    }

    // ---------- Python ----------

    // The full path of a real Python 3.8 or newer on this PC (not the Microsoft Store placeholder), or null.
    public static string FindPython()
    {
        const string ask = "-c \"import sys; print(sys.executable if sys.version_info >= (3, 8) else '')\"";
        foreach (string[] attempt in new string[][] { new[] { "py", "-3 " }, new[] { "python", "" }, new[] { "python3", "" } })
        {
            int code;
            string found = Run(attempt[0], attempt[1] + ask, 15, out code);
            if (found != null && code == 0 && found.Trim().Length > 0 && File.Exists(found.Trim())) { return found.Trim(); }
        }
        // just installed, so not on this program's PATH yet: look where the installers put it
        List<string> places = new List<string>();
        places.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\Python"));
        places.Add(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles));
        foreach (string place in places)
        {
            try
            {
                string[] folders = Directory.GetDirectories(place, "Python3*");
                Array.Sort(folders); Array.Reverse(folders);
                foreach (string folder in folders)
                {
                    string exe = Path.Combine(folder, "python.exe");
                    if (File.Exists(exe)) { return exe; }
                }
            }
            catch { }
        }
        return null;
    }

    public static bool HasWinget()
    {
        int code;
        return Run("winget", "--version", 15, out code) != null && code == 0;
    }

    public static bool InstallPythonWithWinget()
    {
        int code;
        Run("winget", "install -e --id Python.Python.3.13 --scope user --silent --accept-package-agreements --accept-source-agreements", 900, out code);
        return FindPython() != null;
    }

    // ---------- the server ----------

    public static string PythonFor(string dir)
    {
        try
        {
            string saved = File.ReadAllText(Path.Combine(dir, "python-path.txt")).Trim();
            if (File.Exists(saved)) { return saved; }
        }
        catch { }
        return FindPython();
    }

    // ---------- the Windows service ----------

    public static bool ServiceInstalled()
    {
        try { using (ServiceController sc = new ServiceController(Name)) { ServiceControllerStatus now = sc.Status; return true; } }
        catch { return false; }
    }

    static bool ServiceStart()
    {
        try
        {
            using (ServiceController sc = new ServiceController(Name))
            {
                if (sc.Status == ServiceControllerStatus.Stopped) { sc.Start(); }
                sc.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(20));
                return true;
            }
        }
        catch { return false; }
    }

    // A second installation must never stop or reconfigure the first one's service.
    static bool RunsCopy(string dir, string command, string argument)
    {
        if (String.IsNullOrEmpty(command)) { return false; }
        string exe = Path.GetFullPath(Path.Combine(dir, InstalledExe));
        command = command.Trim();
        return String.Equals(command, "\"" + exe + "\" " + argument, StringComparison.OrdinalIgnoreCase)
            || String.Equals(command, exe + " " + argument, StringComparison.OrdinalIgnoreCase);
    }

    static bool ServiceIsFor(string dir, int start = -1)
    {
        try
        {
            using (RegistryKey key = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + Name))
            {
                string path = key == null ? null : key.GetValue("ImagePath") as string;
                return RunsCopy(dir, path, "--service") && (start < 0 || (int)key.GetValue("Start", -1) == start);
            }
        }
        catch { return false; }
    }

    static bool ServiceStop()
    {
        try
        {
            using (ServiceController sc = new ServiceController(Name))
            {
                if (sc.Status == ServiceControllerStatus.Stopped) { return false; }
                sc.Stop();
                sc.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(20));
                return true;
            }
        }
        catch { return false; }
    }

    // What has to be done with Windows' permission, as one list of commands so that it is asked for once:
    // the firewall rule, and the service that starts LED Studio with the PC and keeps it running.
    // The service runs as an account of its own with no rights beyond this folder (and reading Python), not as
    // the whole system; people who are signed in may start and stop it.
    static string AdminScript(string dir, string python, bool service, bool firewall, bool disable)
    {
        string q = "\"", account = "NT SERVICE\\" + Name, script = "@echo off\r\n";
        if (firewall)
        {
            script += "netsh advfirewall firewall delete rule name=" + q + Name + q + " >nul 2>&1\r\n";
            script += "netsh advfirewall firewall add rule name=" + q + Name + q + " dir=in action=allow program=" + q + python + q + " profile=private enable=yes\r\n";
        }
        if (service)
        {
            string run = q + "\\" + q + Path.Combine(dir, InstalledExe) + "\\" + q + " --service" + q;
            script += "sc stop " + q + Name + q + " >nul 2>&1\r\n";
            script += "sc create " + q + Name + q + " binPath= " + run + " start= delayed-auto obj= " + q + account + q + " DisplayName= " + q + Name + q + " >nul 2>&1\r\n";
            script += "sc config " + q + Name + q + " binPath= " + run + " start= delayed-auto obj= " + q + account + q + "\r\n";
            script += "sc description " + q + Name + q + " " + q + "Plays light effects and serves the LED Studio and Remote pages." + q + "\r\n";
            script += "sc failure " + q + Name + q + " reset= 86400 actions= restart/5000/restart/5000/restart/30000\r\n";
            script += "sc sdset " + q + Name + q + " D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWRPWPLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)\r\n";
            script += "icacls " + q + dir + q + " /grant " + q + account + ":(OI)(CI)M" + q + " >nul\r\n";
            script += "icacls " + q + Path.GetDirectoryName(python) + q + " /grant " + q + account + ":(OI)(CI)RX" + q + " >nul\r\n";
        }
        else if (disable)
        {
            // Keep the service registration for a later update. The launcher can run Python directly.
            script += "sc config " + q + Name + q + " start= disabled\r\n";
        }
        return script;
    }

    static string RemoveScript(bool service)
    {
        string q = "\"";
        string script = "@echo off\r\n";
        if (service) { script += "sc stop " + q + Name + q + " >nul 2>&1\r\nsc delete " + q + Name + q + " >nul 2>&1\r\n"; }
        return script + "netsh advfirewall firewall delete rule name=" + q + Name + q + " >nul 2>&1\r\n";
    }

    // The ports the pages answer on: the Remote's, then LED Studio's.
    public static int[] Ports(string dir)
    {
        int[] ports = { 8080, 8080 };
        string python = PythonFor(dir);
        if (python == null) { return ports; }
        int code;
        string said = Run(python, "\"" + Path.Combine(dir, "server.py") + "\" --show-ports", 20, out code);
        if (said != null)
        {
            string[] parts = said.Trim().Split(' ');
            int a, b;
            if (parts.Length == 2 && int.TryParse(parts[0], out a) && int.TryParse(parts[1], out b)) { ports[0] = a; ports[1] = b; }
        }
        return ports;
    }

    static bool Answers(int port)
    {
        try
        {
            using (TcpClient c = new TcpClient())
            {
                IAsyncResult r = c.BeginConnect("127.0.0.1", port, null, null);
                bool ok = r.AsyncWaitHandle.WaitOne(700) && c.Connected;
                if (ok) { c.EndConnect(r); }
                return ok;
            }
        }
        catch { return false; }
    }

    // Is it LED Studio that answers on this port (by the name its server gives), and not some other program?
    static bool IsLedStudio(int port)
    {
        try
        {
            HttpWebRequest ask = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/secure");
            ask.Timeout = 2000; ask.ReadWriteTimeout = 2000; ask.Proxy = null; ask.AllowAutoRedirect = false;
            try { using (WebResponse said = ask.GetResponse()) { return Named(said); } }
            catch (WebException e) { if (e.Response == null) { return false; } using (e.Response) { return Named(e.Response); } }
        }
        catch { return false; }
    }
    static bool Named(WebResponse said)
    {
        string server = said.Headers["Server"] ?? "";
        return server.StartsWith("LEDStudio/") || server.StartsWith("Remote/");
    }

    // Starts the server with no window if it is not already answering, and waits for it to come up.
    public static bool StartServer(string dir, int[] ports)
    {
        if (IsLedStudio(ports[1])) { return true; }
        if (Answers(ports[1]))
        {
            // (something answers there that is not LED Studio: said, and not taken for it)
            Log(dir, "Port " + ports[1] + " is in use by another program, so the server cannot start on it. Close that program, or choose another port for LED Studio.");
            return false;
        }
        Stopwatch watch = Stopwatch.StartNew();
        if (ServiceIsFor(dir) && !ServiceIsFor(dir, 4))
        {
            bool asked = ServiceStart();
            Log(dir, asked ? "Asked the Windows service to start the server." : "The Windows service could not be started.");
            for (int i = 0; asked && i < 60; i++)
            {
                if (IsLedStudio(ports[1])) { Log(dir, "The server answered on port " + ports[1] + " after " + watch.ElapsedMilliseconds + " ms, run by the service."); return true; }
                Thread.Sleep(250);
            }
            if (asked) { Log(dir, "The service is running, but the server did not answer on port " + ports[1] + " within 15 seconds. Starting it directly instead."); }
        }
        string python = PythonFor(dir);
        if (python == null) { Log(dir, "Python was not found, so the server could not be started."); return false; }
        ProcessStartInfo info = new ProcessStartInfo(python, "\"" + Path.Combine(dir, "server.py") + "\"");
        info.WorkingDirectory = dir; info.UseShellExecute = false; info.CreateNoWindow = true;
        try { Process.Start(info); } catch (Exception e) { Log(dir, "The server could not be started with " + python + ": " + e.Message); return false; }
        for (int i = 0; i < 60; i++)
        {
            Thread.Sleep(250);
            if (IsLedStudio(ports[1])) { Log(dir, "The server answered on port " + ports[1] + " after " + watch.ElapsedMilliseconds + " ms, started directly."); return true; }
        }
        Log(dir, "The server was started with " + python + " but did not answer on port " + ports[1] + " within 15 seconds. Its own log, led-studio.log, is beside this one.");
        return false;
    }

    // Stops the server this folder's copy started. The server leaves its process number in server.pid; it only
    // counts if that process is a Python that started just before the file was written.
    public static bool StopServer(string dir)
    {
        string pidFile = Path.Combine(dir, "server.pid");
        // The service is only stopped if it is this folder's: setting up a second copy somewhere else (as a test
        // does) must not stop the one already running.
        bool stopped = ServiceInstalled() && ServiceIsFor(dir) && ServiceStop();
        try
        {
            int id;
            if (File.Exists(pidFile) && int.TryParse(File.ReadAllText(pidFile).Trim(), out id))
            {
                Process p = Process.GetProcessById(id);
                double apart = (File.GetLastWriteTime(pidFile) - p.StartTime).TotalSeconds;
                if (p.ProcessName.ToLowerInvariant().StartsWith("python") && apart > -5 && apart < 120)
                {
                    if (!AskToStop(dir, p, 12)) { p.Kill(); p.WaitForExit(5000); }
                    stopped = true;
                }
            }
        }
        catch { }
        try { File.Delete(pidFile); } catch { }
        try { File.Delete(Path.Combine(dir, "server.stop")); } catch { }
        return stopped;
    }

    // Asks the server to stop by itself, so that it can hand the lights back first: it looks twice a second for a
    // file named server.stop in its folder. False if it has not gone within the time (an earlier version does not
    // look for the file), and it is then ended the hard way.
    public static bool AskToStop(string dir, Process p, int seconds)
    {
        try { File.WriteAllText(Path.Combine(dir, "server.stop"), "stop"); } catch { return false; }
        try { return p.WaitForExit(seconds * 1000); } catch { return false; }
    }

    public static string HomeAddress()
    {
        try
        {
            // Asking which of this PC's addresses would be used to reach the network. Nothing is sent.
            using (Socket s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp))
            {
                s.Connect("192.0.2.1", 9);
                return ((IPEndPoint)s.LocalEndPoint).Address.ToString();
            }
        }
        catch { return "this PC's address"; }
    }

    // ---------- installing ----------

    // Copies the program into dir. The effects that come with it are only added where they are not there
    // already, so effects that have been changed stay as they are; and one that its owner deleted in LED Studio
    // (the server keeps their names in studio\my-effects\.deleted) is not put back. Returns how many were added.
    // A file marked read-only cannot be written over or deleted (a setup program taken out of a zip can be marked
    // so, and the mark is copied along with it). The mark is taken off first.
    public static void Unlock(string file)
    {
        try
        {
            if (!File.Exists(file)) { return; }
            FileAttributes now = File.GetAttributes(file);
            if ((now & FileAttributes.ReadOnly) != 0) { File.SetAttributes(file, now & ~FileAttributes.ReadOnly); }
        }
        catch { }
    }

    const string Marker = ".led-studio-install";

    // BETA5 left these program files behind after a keep-data uninstall. Only
    // replace the shipped copies, never an unrelated file with the same name.
    static readonly Dictionary<string, string> LegacyFiles = new Dictionary<string, string> {
        { "mapview.js", "ab420278f5fc0153f7072573641e019d04c17d59bbf3f5964c8c6eabd0aadec6" },
        { "wiring.py", "73accbe0b05505b797004f204a9639287bb906fc8d07af31696b37bbb2791372" },
        { "secure.py", "088b007fe671ee8f1d711c0d58e0776c15228a362b5d30fd7d408a1b2b75ea1a" }
    };

    static bool RetainedDataFolder(string dir)
    {
        string effects = LocalPath(dir, @"studio\my-effects");
        if (!Directory.Exists(effects)) { return false; }
        string config = LocalPath(dir, "config.json");
        string scenes = LocalPath(dir, "scenes.json");
        bool setup = File.Exists(config) && File.Exists(LocalPath(dir, "layout.json")) &&
            new FileInfo(config).Length < 4194304 && Regex.IsMatch(File.ReadAllText(config), @"^\s*\{[^}]*""controllers""\s*:\s*\[");
        if (!setup && !(File.Exists(scenes) && new FileInfo(scenes).Length < 4194304 &&
            Regex.IsMatch(File.ReadAllText(scenes), @"^\s*\{[^}]*""scenes""\s*:\s*\[\s*\{\s*""id""\s*:"))) { return false; }

        foreach (string file in Directory.GetFiles(dir))
        {
            string name = Path.GetFileName(file);
            LocalPath(dir, name);
            if (Regex.IsMatch(name, @"^((config|layout|remote-state|scenes|server-settings|playlists|categories|hue-bridges|scene-builder|(hue-before|govee-was-off)-[\w-]+)\.json(\.tmp|\.[0-9a-f]{16}\.old)?|server\.pid|setup-log\.txt)$")) { continue; }
            if (!LegacyFiles.ContainsKey(name) || new FileInfo(file).Length > 1048576) { return false; }
            using (var sha = System.Security.Cryptography.SHA256.Create())
            {
                byte[] bytes = System.Text.Encoding.UTF8.GetBytes(File.ReadAllText(file).Replace("\r\n", "\n"));
                string hash = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
                if (hash != LegacyFiles[name]) { return false; }
            }
        }
        foreach (string folder in Directory.GetDirectories(dir))
        {
            string name = Path.GetFileName(folder);
            if (!Regex.IsMatch(name, @"^(studio|scenes|library|previews|secure|logs|layout-backups|setup-backups|map-passes)$")) { return false; }
            LocalPath(dir, name);
        }
        // All the old program folders were removed except for the user's effects.
        if (Directory.GetFileSystemEntries(LocalPath(dir, "studio")).Length != 1) { return false; }
        bool hasEffects = false;
        foreach (string file in Directory.GetFileSystemEntries(effects))
        {
            string name = Path.GetFileName(file);
            LocalPath(dir, Path.Combine(@"studio\my-effects", name));
            if (!File.Exists(file)) { return false; }
            if (name == ".deleted" || name.EndsWith(".js", StringComparison.OrdinalIgnoreCase)) { hasEffects = true; }
        }
        return hasEffects;
    }

    // Refuse a shared folder before even creating a log in it. The marker survives a keep-data uninstall.
    public static string InstallFolder(string path)
    {
        string error = "Choose an empty folder or an existing LED Studio installation.";
        if (String.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path) || Path.GetPathRoot(path).Length < 3) { throw new IOException(error); }
        string dir = Path.GetFullPath(path).TrimEnd('\\');
        if (dir.Length <= Path.GetPathRoot(Path.GetFullPath(path)).TrimEnd('\\').Length || File.Exists(dir)) { throw new IOException(error); }
        if (!Directory.Exists(dir)) { return dir; }
        if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) { throw new IOException(error); }
        if (Directory.GetFileSystemEntries(dir).Length == 0) { return dir; }
        string marker = LocalPath(dir, Marker);
        if (File.Exists(marker) && File.ReadAllText(marker) == Name) { return dir; }
        // Older installers did not write a marker.
        if (IsInstalled(dir) && InstalledVersion(dir) != null && File.Exists(LocalPath(dir, "engine.py"))) { return dir; }
        if (RetainedDataFolder(dir)) { return dir; }
        throw new IOException(error);
    }

    // A junction, symlink or rooted entry must never lead setup outside its installation.
    static string LocalPath(string dir, string name)
    {
        string root = Path.GetFullPath(dir).TrimEnd('\\');
        string file = Path.GetFullPath(Path.Combine(root, name));
        if (!file.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase)) { throw new IOException("Unexpected installation path."); }
        for (string p = file; p != null && p.Length >= root.Length; p = Path.GetDirectoryName(p))
        {
            try
            {
                if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0) { throw new IOException("Choose a folder without links."); }
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }
        return file;
    }

    static int CopyProgram(string dir)
    {
        int added = 0;
        HashSet<string> deleted = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            foreach (string line in File.ReadAllLines(Path.Combine(dir, "studio", "my-effects", ".deleted")))
            {
                if (line.Trim().Length > 0) { deleted.Add("studio/my-effects/" + line.Trim() + ".js"); }
            }
        }
        catch { }
        using (Stream packed = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        {
            if (packed == null) { throw new Exception("This copy of the setup program has nothing to install. Please download it again."); }
            using (ZipArchive zip = new ZipArchive(packed, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    string name = entry.FullName.Replace('\\', '/');
                    if (name.EndsWith("/")) { continue; }
                    string target = LocalPath(dir, name.Replace('/', '\\'));
                    bool effect = name.StartsWith("studio/my-effects/");
                    if (effect && (File.Exists(target) || deleted.Contains(name))) { continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    Unlock(target);
                    entry.ExtractToFile(target, true);
                    if (effect) { added++; }
                }
            }
        }
        return added;
    }

    static void Shortcut(string path, string target, string arguments, string folder, string about)
    {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        object shell = Activator.CreateInstance(shellType);
        object link = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
        Type t = link.GetType();
        t.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { target });
        t.InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { arguments });
        t.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { folder });
        t.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { about });
        t.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { target + ",0" });
        t.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
    }

    // Runs a list of commands with Windows' permission (one prompt). False if the person chose No.
    static bool AsAdministrator(string script)
    {
        string file = Path.Combine(Path.GetTempPath(), "led-studio-setup.cmd");
        try
        {
            File.WriteAllText(file, script);
            ProcessStartInfo info = new ProcessStartInfo("cmd.exe", "/c " + "\"" + file + "\"");
            info.Verb = "runas"; info.UseShellExecute = true; info.WindowStyle = ProcessWindowStyle.Hidden;
            using (Process p = Process.Start(info)) { p.WaitForExit(90000); }
            return true;
        }
        catch { return false; }
        finally { try { File.Delete(file); } catch { } }
    }

    // The embedded package is the program's file list. This also covers new files in future releases.
    // Everything in my-effects belongs to the owner, including presets they may have edited.
    static IEnumerable<string> ProgramFiles()
    {
        using (Stream packed = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (ZipArchive zip = new ZipArchive(packed, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                string name = entry.FullName.Replace('\\', '/');
                if (!name.EndsWith("/") && !name.StartsWith("studio/my-effects/")) { yield return name; }
            }
        }
        foreach (string name in new[] { "python-path.txt", "server.log", "server.log.old", "server.pid", "server.stop", "setup-log.txt" }) { yield return name; }
    }

    // Which version the copy in a folder is, as its server.py says, or null if it cannot be told.
    public static string InstalledVersion(string dir)
    {
        try
        {
            string source = File.ReadAllText(Path.Combine(dir, "server.py"));
            Match version = Regex.Match(source, "(?m)^VERSION = \"([0-9.]+)\"");
            if (!version.Success) { return null; }
            Match beta = Regex.Match(source, "(?m)^BETA = \"(BETA[0-9]+)\"");
            return version.Groups[1].Value + (beta.Success ? " " + beta.Groups[1].Value : "");
        }
        catch { return null; }
    }

    // Switching between stable and beta at the same version is an in-place update.
    // Compare beta numbers only when both copies are betas of that version.
    public static string InstallAction(string installed)
    {
        if (installed == null || installed == Shown) { return "Reinstall"; }
        string[] parts = installed.Split(new[] { " BETA" }, StringSplitOptions.None);
        System.Version previous;
        if (!System.Version.TryParse(parts[0], out previous)) { return "Reinstall"; }
        int order = new System.Version(Version).CompareTo(previous);
        int currentBeta, oldBeta;
        if (order == 0 && Beta.Length > 0 && parts.Length == 2 &&
            Int32.TryParse(Beta.Substring(4), out currentBeta) && Int32.TryParse(parts[1], out oldBeta))
        {
            order = currentBeta.CompareTo(oldBeta);
        }
        return order < 0 ? "Go back" : "Update";
    }

    static int RemoveFile(string dir, string name)
    {
        try
        {
            string file = LocalPath(dir, name);
            if (File.Exists(file)) { Unlock(file); File.Delete(file); return 1; }
        }
        catch { }
        return 0;
    }

    static void RemoveEmpty(string dir, string folder)
    {
        try { Directory.Delete(LocalPath(dir, folder), false); } catch { }  // leave any other files in place
    }

    static void RemoveMatching(string dir, string folder, string pattern)
    {
        try
        {
            string path = folder == "" ? dir : LocalPath(dir, folder);
            foreach (string file in Directory.GetFiles(path))
            {
                if (Regex.IsMatch(Path.GetFileName(file), pattern)) { RemoveFile(dir, Path.Combine(folder, Path.GetFileName(file))); }
            }
        }
        catch { }
        if (folder != "") { RemoveEmpty(dir, folder); }
    }

    public static int RemoveOwnFiles(string dir)
    {
        int gone = 0;
        foreach (string name in ProgramFiles())
        {
            gone += RemoveFile(dir, name);
            if (name.EndsWith(".py")) { RemoveMatching(dir, "__pycache__", "^" + Regex.Escape(Path.GetFileNameWithoutExtension(name)) + @"\.[a-z]+-\d+(\.opt-\d+)?\.pyc$"); }
        }
        foreach (string folder in new[] { "runtime", "studio/js", "studio/models", "studio" }) { RemoveEmpty(dir, folder); }
        return gone;
    }

    static void RemoveSceneData(string dir)
    {
        RemoveMatching(dir, "", @"^((config|layout|remote-state)\.json(\.tmp|\.[0-9a-f]{16}\.old)?|(hue-before|govee-was-off)-[\w-]+\.json(\.tmp)?)$");
        RemoveMatching(dir, "library", @"^[0-9A-Fa-f-]{8,40}\.(bin|json|js|settings)(\.tmp|\.[0-9a-f]{16}\.old)?$");
        RemoveMatching(dir, "previews", @"^(shape\.mark|[0-9A-Fa-f-]{8,40}\.json(\.tmp|\.[0-9a-f]{16}\.old)?)$");
        RemoveMatching(dir, "map-passes", @"^pass-\d{8}-\d{6}-\w{1,24}-\d{2}\.json$");
        RemoveMatching(dir, "setup-backups", @"^config-\d{8}-\d{6}\.json$");
        RemoveMatching(dir, "layout-backups", @"^(layout-(original|\d{8}-\d{6})|map-(controller|studio)|map-(controller|studio|original)-legacy-[0-9a-f]{16})\.json$");
    }

    public static void RemoveData(string dir)
    {
        RemoveSceneData(dir);
        try
        {
            foreach (string scene in Directory.GetDirectories(LocalPath(dir, "scenes")))
            {
                string id = Path.GetFileName(scene);
                if (!Regex.IsMatch(id, "^[a-z0-9]{1,16}$")) { continue; }
                try { RemoveSceneData(LocalPath(dir, "scenes/" + id)); } catch { }
                RemoveEmpty(dir, "scenes/" + id);
            }
        }
        catch { }
        RemoveEmpty(dir, "scenes");
        RemoveMatching(dir, "", @"^(scenes|server-settings|playlists|categories|hue-bridges|scene-builder)\.json(\.tmp)?$");
        RemoveMatching(dir, "logs", @"^(led-studio(\.[12])?\.log|setup\.log(\.old)?)$");
        RemoveMatching(dir, "secure", @"^(certificate\.(json|pem)|key\.pem)$");
        RemoveMatching(dir, "studio/my-effects", @"^(.+\.js(\.tmp|\.[0-9a-f]{16}\.old)?|\.deleted(\.tmp)?)$");
        RemoveEmpty(dir, "studio");
        RemoveFile(dir, Marker);
    }

    public static bool IsInstalled(string dir) { return File.Exists(Path.Combine(dir, "server.py")) && File.Exists(Path.Combine(dir, InstalledExe)); }

    public static string InstalledDir()
    {
        try
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(UninstallKey))
            {
                string dir = key == null ? null : key.GetValue("InstallLocation") as string;
                if (dir != null && IsInstalled(dir)) { return dir; }
            }
        }
        catch { }
        return IsInstalled(DefaultDir) ? DefaultDir : null;
    }

    // Does the whole installation, and writes what happened to the log. say() is told what is happening, with how
    // far along it is (0 to 100).
    public static string Install(Options o, string python, Action<string, int> say)
    {
        o.Dir = InstallFolder(o.Dir);
        Directory.CreateDirectory(o.Dir);
        File.WriteAllText(LocalPath(o.Dir, Marker), Name);
        LocalPath(o.Dir, "logs");
        Log(o.Dir, "---------- LED Studio Setup " + Shown + " ----------");
        Log(o.Dir, "Windows " + Environment.OSVersion.Version + (Environment.Is64BitOperatingSystem ? ", 64-bit" : ", 32-bit") + "; installing into " + o.Dir + "; Python: " + python);
        Log(o.Dir, "Was here before: " + (IsInstalled(o.Dir) ? "version " + (InstalledVersion(o.Dir) ?? "unknown") : "nothing") + "; this is " + (o.Clean ? "a clean install" : "an ordinary one"));
        Log(o.Dir, "Chosen: service " + o.Service + ", start at sign-in " + o.Startup + ", firewall rule " + o.Firewall + ", shortcuts " + o.Shortcuts + ", desktop shortcut " + o.Desktop + ", start it afterwards " + o.Launch);
        try
        {
            string note = InstallSteps(o, python, delegate(string what, int percent) { Log(o.Dir, what); say(what, percent); });
            Log(o.Dir, note.Length > 0 ? "Finished. The person was told: " + note : "Finished.");
            return note;
        }
        catch (Exception e)
        {
            Log(o.Dir, "Setup failed:\n" + e);
            throw;
        }
    }

    static string InstallSteps(Options o, string python, Action<string, int> say)
    {
        string dir = o.Dir, exe = LocalPath(dir, InstalledExe);
        say("Stopping the copy that is running...", 5);
        StopServer(dir);
        if (o.Clean && Directory.Exists(dir))
        {
            say("Taking away the old program files...", 10);
            string deleted = LocalPath(dir, "studio/my-effects/.deleted");
            try { if (File.Exists(deleted)) { Unlock(deleted); File.Delete(deleted); Log(dir, "Clean install: the list of deleted stock effects was cleared, so they are put back."); } } catch { }
            Log(dir, "Clean install: " + RemoveOwnFiles(dir) + " of the program's own files and folders were removed; everything the owner made was left as it is.");
        }
        say("Copying the program...", 15);
        Directory.CreateDirectory(dir);
        int added = CopyProgram(dir);
        for (int attempt = 0; ; attempt++)               // the old copy of this program may take a moment to let go
        {
            try { Unlock(exe); File.Copy(ExePath, exe, true); Unlock(exe); break; }
            catch (IOException) { if (attempt == 10) { throw; } Thread.Sleep(300); }
            catch (UnauthorizedAccessException) { if (attempt == 10) { throw; } Thread.Sleep(300); }   // still running
        }
        Unlock(LocalPath(dir, "python-path.txt"));
        File.WriteAllText(LocalPath(dir, "python-path.txt"), python);
        say("Adding it to Windows...", 55);
        if (o.Shortcuts)
        {
            Directory.CreateDirectory(StartMenuDir);
            Shortcut(Path.Combine(StartMenuDir, Name + ".lnk"), exe, "", dir, "Open LED Studio");
            Shortcut(Path.Combine(StartMenuDir, "Stop " + Name + ".lnk"), exe, "--stop", dir, "Stop the LED Studio server");
            Shortcut(Path.Combine(StartMenuDir, "Uninstall " + Name + ".lnk"), exe, "--uninstall", dir, "Remove LED Studio from this PC");
            Shortcut(Path.Combine(StartMenuDir, Name + " logs.lnk"), exe, "--logs", dir, "Open the folder with LED Studio's logs");
            // The first, script-based installer could share a directory with other files.
            try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup), "LED Studio server.lnk")); } catch { }
            if (o.Desktop) { Shortcut(DesktopLink, exe, "", dir, "Open LED Studio"); }
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                key.SetValue("DisplayName", Name);
                key.SetValue("DisplayVersion", Shown);
                key.SetValue("Publisher", Name);
                key.SetValue("DisplayIcon", exe);
                key.SetValue("InstallLocation", dir);
                key.SetValue("UninstallString", "\"" + exe + "\" --uninstall");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("EstimatedSize", 2048, RegistryValueKind.DWord);
            }
        }
        using (RegistryKey run = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (o.Startup) { run.SetValue(Name, "\"" + exe + "\" --start-server"); }
            else if (RunsCopy(dir, run.GetValue(Name) as string, "--start-server")) { run.DeleteValue(Name, false); }
        }
        string note = "";
        bool own = ServiceIsFor(dir);
        bool enable = o.Service && (own || !ServiceInstalled());
        bool disable = !o.Service && !o.Startup && own && !ServiceIsFor(dir, 4);
        if (o.Service && !enable) { note = "Another installation owns the Windows service. This copy will start when you sign in."; }
        if (o.Firewall || enable || disable)
        {
            say("Asking Windows for permission (choose Yes)...", 70);
            bool allowed = AsAdministrator(AdminScript(dir, python, enable, o.Firewall, disable));
            Log(dir, "Windows' permission was " + (allowed ? "given" : "not given") + ". The service is " + (ServiceInstalled() ? "installed." : "not installed."));
            if (enable && !ServiceIsFor(dir, 2)) { note = "It could not be set to start with the PC" + (allowed ? "" : " (Windows was not given permission)") + ". It will start when you sign in instead."; }
            if (disable && !ServiceIsFor(dir, 4)) { note = "Automatic startup could not be turned off. Run Setup again and allow Windows to change the service."; }
            if (o.Firewall && !allowed) { note = (note + " Windows Firewall was not changed: if Windows asks later whether to allow Python on your network, choose Allow.").Trim(); }
        }
        if (o.Launch)
        {
            say("Starting LED Studio...", 85);
            if (!StartServer(dir, Ports(dir))) { note = (note + " The server did not start. Why is in the logs folder in " + dir + " (Start menu > LED Studio logs).").Trim(); }
        }
        say(added > 0 ? "Done. " + added + " effects were added." : "Done.", 100);
        return note;
    }

    public static string NotStarted(string dir) { return "LED Studio could not be started.\n\nWhat went wrong is written in the logs folder (Start menu > LED Studio logs):\n" + LogFolder(dir); }

    public static string StudioAddress(int[] ports) { string home = HomeAddress(); return "http://" + (home.Contains(" ") ? "localhost" : home) + ":" + ports[1] + "/studio/"; }

    // Asks Windows to show the page in the browser. False if Windows would not.
    public static bool OpenPage(string address)
    {
        try { Process.Start(address); return true; } catch { return false; }
    }

    // For the Start menu: there is no window of ours here. Never call this after a window of ours has closed
    // (see Forward in the wizard).
    public static void OpenStudio(string dir)
    {
        int[] ports = Ports(dir);
        if (!StartServer(dir, ports))
        {
            MessageBox.Show(NotStarted(dir), Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        if (!OpenPage(StudioAddress(ports))) { MessageBox.Show("Open this address in your browser:\n\n" + StudioAddress(ports), Name, MessageBoxButtons.OK, MessageBoxIcon.Information); }
    }

    public static void Uninstall(string dir, bool everything)
    {
        StopServer(dir);
        try
        {
            using (RegistryKey run = Registry.CurrentUser.OpenSubKey(RunKey, true))
            {
                if (run != null && RunsCopy(dir, run.GetValue(Name) as string, "--start-server")) { run.DeleteValue(Name, false); }
            }
        }
        catch { }
        string installed = InstalledDir();
        bool registered = installed != null && String.Equals(Path.GetFullPath(Path.Combine(installed, InstalledExe)),
            Path.GetFullPath(Path.Combine(dir, InstalledExe)), StringComparison.OrdinalIgnoreCase);
        if (registered)
        {
            try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
            foreach (string link in new[] { Name, "Stop " + Name, "Uninstall " + Name, Name + " logs" }) { RemoveFile(StartMenuDir, link + ".lnk"); }
            try { Directory.Delete(StartMenuDir, false); } catch { }
            try { if (File.Exists(DesktopLink)) { File.Delete(DesktopLink); } } catch { }
        }
        bool own = ServiceIsFor(dir);
        if (own || (registered && !ServiceInstalled())) { AsAdministrator(RemoveScript(own)); }
    }

    // The last step of uninstalling, to be called just before this program ends (after any message it shows).
    // This program is one of the files to remove, and cannot delete itself while it runs: a hidden command waits
    // for it to end, for up to a minute, and then does it.
    public static void RemoveFiles(string dir, bool everything)
    {
        string exe = LocalPath(dir, InstalledExe);
        if (!String.Equals(exe, ExePath, StringComparison.OrdinalIgnoreCase)) { return; }
        RemoveOwnFiles(dir);
        if (everything) { RemoveData(dir); }

        // Only the running file needs delayed removal. Pass paths as data, even if they contain shell characters.
        string script = "for ($i=0; $i -lt 60; $i++) { try { [IO.File]::Delete($env:LED_STUDIO_IMAGE); break } catch { Start-Sleep -Seconds 1 } }";
        if (everything) { script += "; try { [IO.Directory]::Delete($env:LED_STUDIO_FOLDER, $false) } catch {}"; }
        string ps = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        ProcessStartInfo info = new ProcessStartInfo(ps, "-NoProfile -NonInteractive -Command \"" + script + "\"");
        info.UseShellExecute = false; info.CreateNoWindow = true; info.WorkingDirectory = Path.GetTempPath();
        info.EnvironmentVariables["LED_STUDIO_IMAGE"] = exe;
        info.EnvironmentVariables["LED_STUDIO_FOLDER"] = dir;
        Process.Start(info);
    }
}

// Keeps the server running: starts it, and starts it again whenever it stops. Used by the Windows service.
static class Keeper
{
    static Process child;
    static string folder;
    static volatile bool stopping;

    public static void Run(string dir)
    {
        folder = dir;
        int quick = 0;
        while (!stopping)
        {
            DateTime began = DateTime.Now;
            string python = Core.PythonFor(dir);
            if (python != null)
            {
                try
                {
                    ProcessStartInfo info = new ProcessStartInfo(python, "\"" + Path.Combine(dir, "server.py") + "\"");
                    info.WorkingDirectory = dir; info.UseShellExecute = false; info.CreateNoWindow = true;
                    Core.Log(dir, "Service: starting the server with " + python);
                    child = Process.Start(info);
                    child.WaitForExit();
                    if (!stopping) { Core.Log(dir, "Service: the server stopped by itself after " + (int)(DateTime.Now - began).TotalSeconds + " s, exit code " + child.ExitCode + ". It will be started again."); }
                }
                catch { }
            }
            if (stopping) { break; }
            // It stopped by itself. Try again in a moment; if it keeps stopping straight away (something else has
            // its port, say), try once a minute instead of spinning.
            quick = (DateTime.Now - began).TotalSeconds < 10 ? quick + 1 : 0;
            int wait = quick >= 5 ? 60 : 3;
            for (int i = 0; i < wait * 4 && !stopping; i++) { Thread.Sleep(250); }
        }
    }

    public static void Stop()
    {
        stopping = true;
        try { if (child != null && !child.HasExited) { if (folder == null || !Core.AskToStop(folder, child, 12)) { child.Kill(); } } } catch { }
        try { if (folder != null) { File.Delete(Path.Combine(folder, "server.stop")); } } catch { }
    }
}

// The Windows service: what makes LED Studio start with the PC, before anyone signs in, and stay running.
class StudioService : ServiceBase
{
    public StudioService() { ServiceName = Core.Name; CanStop = true; CanShutdown = true; }
    protected override void OnStart(string[] args)
    {
        Thread keeper = new Thread(delegate() { Keeper.Run(Core.ExeDir); });
        keeper.IsBackground = true;
        keeper.Start();
    }
    protected override void OnStop() { RequestAdditionalTime(20000); Keeper.Stop(); }      // the server hands the lights back before it goes
    protected override void OnShutdown() { Keeper.Stop(); }
}

// The installer's window: a heading across the top, one step at a time in the middle, the buttons along the bottom.
class Wizard : Form
{
    readonly Label title = new Label(), subtitle = new Label();
    readonly Panel body = new Panel();
    readonly Button back = new Button(), next = new Button(), cancel = new Button();
    readonly Options options = new Options();
    // (For trying the update screens without touching a real installation: a folder to treat as the one found.)
    readonly string existing = Environment.GetEnvironmentVariable("LED_STUDIO_SETUP_SEES") ?? Core.InstalledDir();
    readonly string was, action;
    RadioButton update, clean;
    string python, note = "";
    int step;
    bool busy;

    // the controls that outlive their step
    TextBox folder; CheckBox startup, firewall, desktop, openNow; ProgressBar bar; Label doing, pythonStatus; Button pythonInstall;

    const int Welcome = 0, Python = 1, Choices = 2, Working = 3, Done = 4;

    public Wizard()
    {
        Text = Core.Name + " " + Core.Shown + " Setup";
        Font = new Font("Segoe UI", 9F);
        AutoScaleMode = AutoScaleMode.None;             // sizes are worked out here instead (Place), for any screen scaling
        using (Graphics g = CreateGraphics()) { scale = g.DpiX / 96F; }
        ClientSize = new Size((int)(600 * scale), (int)(430 * scale));
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        try { Icon = Icon.ExtractAssociatedIcon(Core.ExePath); } catch { }
        if (existing != null) { options.Dir = existing; was = Core.InstalledVersion(existing); }
        action = Core.InstallAction(was);

        Panel head = new Panel();
        head.BackColor = Color.White; Place(head, 0, 0, 600, 76);
        title.Font = new Font("Segoe UI Semibold", 13F); Place(title, 24, 14, 480, 28); title.BackColor = Color.White;
        subtitle.ForeColor = Color.FromArgb(90, 96, 104); Place(subtitle, 25, 44, 480, 20); subtitle.BackColor = Color.White;
        PictureBox mark = new PictureBox();
        Place(mark, 528, 14, 48, 48); mark.SizeMode = PictureBoxSizeMode.Zoom; mark.BackColor = Color.White;
        try { mark.Image = new Icon(Icon.ExtractAssociatedIcon(Core.ExePath), 48, 48).ToBitmap(); } catch { }
        head.Controls.Add(title); head.Controls.Add(subtitle); head.Controls.Add(mark);
        Label line1 = new Label(); line1.BorderStyle = BorderStyle.Fixed3D; Place(line1, 0, 76, 600, 2);
        Place(body, 24, 96, 552, 262);
        Label line2 = new Label(); line2.BorderStyle = BorderStyle.Fixed3D; Place(line2, 0, 374, 600, 2);
        back.Text = "< Back"; Place(back, 318, 388, 86, 28);
        Place(next, 408, 388, 86, 28);
        cancel.Text = "Cancel"; Place(cancel, 502, 388, 78, 28);
        back.Click += delegate { Show(step == Choices && python != null && !needPython ? Welcome : step - 1); };
        next.Click += delegate { Forward(); };
        cancel.Click += delegate { Close(); };
        AcceptButton = next;
        Controls.AddRange(new Control[] { head, line1, body, line2, back, next, cancel });
        FormClosing += delegate(object s, FormClosingEventArgs e)
        {
            if (busy) { e.Cancel = true; return; }
            if (step != Done && step != Welcome && MessageBox.Show(this, "Stop setting up LED Studio?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) { e.Cancel = true; }
        };
        Show(Welcome);
    }

    bool needPython;
    float scale = 1F;

    // Puts a control where it belongs. The numbers are for an ordinary screen; on a sharper one everything is
    // made bigger by the same amount Windows makes the text bigger.
    void Place(Control c, int x, int y, int width, int height)
    {
        c.SetBounds((int)(x * scale), (int)(y * scale), (int)(width * scale), (int)(height * scale));
    }

    Label Words(string text, int y, int height)
    {
        Label l = new Label();
        l.Text = text; Place(l, 0, y, 552, height);
        body.Controls.Add(l);
        return l;
    }

    CheckBox Tick(string text, int y, bool on)
    {
        CheckBox c = new CheckBox();
        c.Text = text; c.Checked = on; Place(c, 2, y, 548, 24);
        body.Controls.Add(c);
        return c;
    }

    public void Show(int which)
    {
        step = which;
        body.Controls.Clear();
        back.Enabled = which == Python || which == Choices;
        back.Visible = cancel.Visible = which != Done;
        next.Enabled = true;
        next.Text = which == Choices ? (existing == null ? "Install" : options.Clean ? "Clean install" : action) : which == Done ? "Finish" : "Next >";
        if (which == Welcome)
        {
            title.Text = existing == null ? "Welcome to LED Studio " + Core.Beta : action == "Update" ? "Update LED Studio" : action == "Go back" ? "An older version of LED Studio" : "LED Studio is already installed";
            subtitle.Text = "Make light effects on this PC, play them from a phone.";
            if (existing != null)
            {
                string have = was != null ? "LED Studio " + was + " is on this PC." : "LED Studio is already on this PC.";
                Words(have + " Setup will install " + Core.Shown + (action == "Go back" ? ", an older version." : ".")
                    + "\n\nBoth options keep your lights' setup, effects, scenes, timers and PINs.", 4, 76);
                update = new RadioButton(); update.Text = action;
                Place(update, 2, 92, 548, 24); update.Checked = !options.Clean;
                Label first = Words("Deleted stock presets are not reinstalled.", 116, 20);
                first.Left = (int)(22 * scale); first.ForeColor = Color.FromArgb(90, 96, 104);
                clean = new RadioButton(); clean.Text = "Clean install";
                Place(clean, 2, 148, 548, 24); clean.Checked = options.Clean;
                Label second = Words("Replaces program files and restores deleted stock presets.", 172, 40);
                second.Left = (int)(22 * scale); second.Width = (int)(528 * scale); second.ForeColor = Color.FromArgb(90, 96, 104);
                body.Controls.Add(update); body.Controls.Add(clean);
            }
            else
            {
                Words("This sets up LED Studio and its Remote on this PC:\n\n    \u2022  LED Studio opens in your browser, for making and trying effects.\n    \u2022  The Remote is a page for phones on your WiFi, for choosing what the lights play.\n\nIt runs quietly in the background, with no window of its own.", 4, 124);
                Label must = Words("This must be a computer on the same network as your lights (the same WiFi or router), and one that stays switched on while you want to use them.", 140, 60);
                must.Font = new Font("Segoe UI Semibold", 9.5F);
            }
        }
        else if (which == Python)
        {
            title.Text = "One thing is needed first";
            subtitle.Text = "LED Studio runs on Python, which is free.";
            Words("Python is not on this PC yet. Setup can add it for you now (it comes from Python's own publisher, through Windows' package manager), or you can install it yourself from python.org and then press \"Look again\".", 4, 64);
            pythonInstall = new Button(); pythonInstall.Text = "Install Python for me"; Place(pythonInstall, 0, 80, 170, 30);
            Button again = new Button(); again.Text = "Look again"; Place(again, 180, 80, 100, 30);
            LinkLabel site = new LinkLabel(); site.Text = "Open python.org"; Place(site, 292, 87, 150, 20);
            pythonStatus = Words("", 124, 60);
            body.Controls.Add(pythonInstall); body.Controls.Add(again); body.Controls.Add(site);
            site.LinkClicked += delegate { try { Process.Start("https://www.python.org/downloads/"); } catch { } };
            again.Click += delegate { LookForPython(false); };
            pythonInstall.Click += delegate { LookForPython(true); };
            next.Enabled = python != null;
        }
        else if (which == Choices)
        {
            title.Text = existing == null ? "Choose how it is set up" : options.Clean ? "Ready for a clean install" : "Ready to " + action.ToLowerInvariant();
            subtitle.Text = "These can all be changed later by running Setup again.";
            Words("Install in this folder:", 4, 20);
            folder = new TextBox(); folder.Text = options.Dir; Place(folder, 0, 28, 452, 24); folder.ReadOnly = existing != null;
            Button browse = new Button(); browse.Text = "Browse..."; Place(browse, 460, 26, 90, 27); browse.Enabled = existing == null;
            browse.Click += delegate
            {
                using (FolderBrowserDialog d = new FolderBrowserDialog())
                {
                    d.Description = "Choose a folder to put LED Studio in.";
                    if (d.ShowDialog(this) == DialogResult.OK) { folder.Text = Path.Combine(d.SelectedPath, Core.Name); }
                }
            };
            body.Controls.Add(folder); body.Controls.Add(browse);
            startup = Tick("Keep it running: start with this PC, and start again by itself if it ever stops", 72, options.Service);
            firewall = Tick("Let phones on my home network use it", 100, options.Firewall);
            desktop = Tick("Put a shortcut on the desktop", 128, options.Desktop);
            Words("Windows will ask for your permission once, for the first two.", 162, 20).ForeColor = Color.FromArgb(90, 96, 104);
            Words("Using Python at " + python, 196, 40).ForeColor = Color.FromArgb(90, 96, 104);
        }
        else if (which == Working)
        {
            title.Text = existing == null ? "Installing" : options.Clean ? "Installing afresh" : action == "Update" ? "Updating" : "Installing";
            subtitle.Text = "This takes a few seconds.";
            doing = Words("Getting ready...", 30, 40);
            bar = new ProgressBar(); Place(bar, 0, 76, 552, 22);
            body.Controls.Add(bar);
            back.Enabled = next.Enabled = cancel.Enabled = false;
        }
        else
        {
            int[] ports = Core.Ports(options.Dir);
            title.Text = "LED Studio " + Core.Shown + " is installed" + (options.Clean ? ", afresh" : "");
            subtitle.Text = "You will find it in the Start menu.";
            string home = Core.HomeAddress();
            Words("LED Studio is at:", 4, 20);
            Address(Core.StudioAddress(ports), 26);
            Words("On a phone on your WiFi, the Remote is at:", 64, 20);
            Address("http://" + home + ":" + ports[0] + "/", 86);
            Words(note.Length > 0 ? note : "The first time, LED Studio walks you through finding your lights.", 130, 56).ForeColor = note.Length > 0 ? Color.FromArgb(160, 90, 0) : Color.FromArgb(90, 96, 104);
            openNow = Tick("Open LED Studio now", 200, options.Launch);
        }
    }

    void Address(string text, int y)
    {
        TextBox t = new TextBox();
        t.Text = text; t.ReadOnly = true; t.BorderStyle = BorderStyle.None; t.BackColor = BackColor;
        t.Font = new Font("Segoe UI Semibold", 10.5F); Place(t, 14, y, 520, 24);
        body.Controls.Add(t);
    }

    void LookForPython(bool install)
    {
        pythonInstall.Enabled = false; next.Enabled = false; back.Enabled = false; busy = true;
        pythonStatus.Text = install ? "Installing Python. This can take a few minutes..." : "Looking...";
        Thread worker = new Thread(delegate()
        {
            string found = null;
            bool hadWinget = true;
            if (install) { hadWinget = Core.HasWinget(); if (hadWinget) { Core.InstallPythonWithWinget(); } }
            found = Core.FindPython();
            BeginInvoke((MethodInvoker)delegate
            {
                busy = false; python = found; back.Enabled = true; pythonInstall.Enabled = true;
                if (found != null) { pythonStatus.Text = "Python is ready."; next.Enabled = true; Show(Choices); }
                else { pythonStatus.Text = !hadWinget ? "Windows' package manager is not on this PC. Please install Python from python.org, then press \"Look again\"." : install ? "That did not work. Please install Python from python.org, then press \"Look again\"." : "Python was not found yet."; }
            });
        });
        worker.IsBackground = true;
        worker.Start();
    }

    void Forward()
    {
        if (step == Welcome)
        {
            if (clean != null) { options.Clean = clean.Checked; }
            next.Enabled = false; Cursor = Cursors.WaitCursor;
            python = Core.FindPython();
            Cursor = Cursors.Default;
            needPython = python == null;
            Show(needPython ? Python : Choices);
        }
        else if (step == Python) { Show(Choices); }
        else if (step == Choices)
        {
            options.Dir = folder.Text.Trim(); options.Service = startup.Checked; options.Startup = startup.Checked; options.Firewall = firewall.Checked; options.Desktop = desktop.Checked;
            try { options.Dir = Core.InstallFolder(options.Dir); }
            catch (Exception e) { MessageBox.Show(this, e.Message, Text); return; }
            Show(Working);
            busy = true;
            Thread worker = new Thread(delegate()
            {
                string problem = null, result = "";
                try { result = Core.Install(options, python, delegate(string what, int percent) { BeginInvoke((MethodInvoker)delegate { doing.Text = what; bar.Value = percent; }); }); }
                catch (Exception e) { problem = e.Message + "\n\nThe details are in setup.log, in:\n" + Core.LogFolder(options.Dir); }
                BeginInvoke((MethodInvoker)delegate
                {
                    busy = false; cancel.Enabled = true;
                    if (problem != null)
                    {
                        MessageBox.Show(this, "LED Studio could not be installed.\n\n" + problem, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                        Show(Choices);
                        return;
                    }
                    note = result;
                    Show(Done);
                });
            });
            worker.IsBackground = true;
            worker.Start();
        }
        else if (step == Done)
        {
            if (!openNow.Checked) { Close(); return; }
            // The page is opened while this window is still here. Once a program's last window has closed, Windows
            // drops what it asks for next: the browser is never told, and a message box closes itself unseen.
            string dir = options.Dir;
            next.Enabled = false; openNow.Enabled = false; openNow.Text = "Opening LED Studio..."; busy = true; Cursor = Cursors.WaitCursor;
            Thread worker = new Thread(delegate()
            {
                int[] ports = Core.Ports(dir);
                bool started = Core.StartServer(dir, ports);
                BeginInvoke((MethodInvoker)delegate
                {
                    busy = false; Cursor = Cursors.Default;
                    string address = Core.StudioAddress(ports);
                    if (!started) { MessageBox.Show(this, Core.NotStarted(dir), Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
                    else if (!Core.OpenPage(address)) { MessageBox.Show(this, "Open this address in your browser:\n\n" + address, Text, MessageBoxButtons.OK, MessageBoxIcon.Information); }
                    Close();
                });
            });
            worker.IsBackground = true;
            worker.Start();
        }
    }

    // For checking the last step without installing anything: shows it for the copy in dir and presses Finish.
    public void TryFinish(string dir)
    {
        options.Dir = dir;
        Shown += delegate { Show(Done); next.PerformClick(); };
    }

    // For checking how the steps look without clicking through them: saves a picture of each.
    public void SavePictures(string where)
    {
        Directory.CreateDirectory(where);
        python = Core.FindPython() ?? @"C:\Python\python.exe";
        StartPosition = FormStartPosition.Manual; Location = new Point(-3000, -3000);
        Show();
        string[] names = { "1-welcome", "2-python", "3-choices", "4-working", "5-done" };
        for (int i = 0; i < names.Length; i++)
        {
            Show(i);
            if (i == Working) { doing.Text = "Copying the program..."; bar.Value = 40; }
            Application.DoEvents();
            using (Bitmap b = new Bitmap(Width, Height)) { DrawToBitmap(b, new Rectangle(0, 0, Width, Height)); b.Save(Path.Combine(where, names[i] + ".png")); }
        }
        step = Welcome;
        Close();
    }
}

static class Program
{
    static bool Has(string[] args, string name) { return Array.IndexOf(args, name) >= 0; }
    static string After(string[] args, string name) { int i = Array.IndexOf(args, name); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool installed = File.Exists(Path.Combine(Core.ExeDir, "server.py"));        // this is the copy in the install folder

        if (Has(args, "--service")) { ServiceBase.Run(new StudioService()); return 0; }
        if (Has(args, "--serve")) { Keeper.Run(Core.ExeDir); return 0; }               // the service's job, run by hand: for testing
        if (Has(args, "--start-server")) { return Core.StartServer(Core.ExeDir, Core.Ports(Core.ExeDir)) ? 0 : 1; }
        if (Has(args, "--logs"))
        {
            string logs = Path.Combine(Core.ExeDir, "logs");
            try { Directory.CreateDirectory(logs); Process.Start(logs); } catch { }
            return 0;
        }
        if (Has(args, "--stop"))
        {
            bool stopped = Core.StopServer(Core.ExeDir);
            if (!Has(args, "--quiet")) { MessageBox.Show(stopped ? "LED Studio has been stopped.\n\nIt starts again from the Start menu, or when you next sign in." : "LED Studio was not running.", Core.Name, MessageBoxButtons.OK, MessageBoxIcon.Information); }
            return 0;
        }
        if (Has(args, "--uninstall"))
        {
            if (!String.Equals(Path.GetFileName(Core.ExePath), Core.InstalledExe, StringComparison.OrdinalIgnoreCase) || !Core.IsInstalled(Core.ExeDir)) { return 1; }
            try { Core.InstallFolder(Core.ExeDir); } catch { return 1; }
            if (Has(args, "--quiet")) { Core.Uninstall(Core.ExeDir, Has(args, "--everything")); Core.RemoveFiles(Core.ExeDir, Has(args, "--everything")); return 0; }
            if (MessageBox.Show("Remove LED Studio from this PC?", Core.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) { return 1; }
            bool everything = MessageBox.Show("Also delete what you have made?\n\nYes: your lights' setup, effects, scenes and settings are deleted too.\nNo: they are kept in " + Core.ExeDir, Core.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
            Core.Uninstall(Core.ExeDir, everything);
            MessageBox.Show("LED Studio has been removed.", Core.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
            Core.RemoveFiles(Core.ExeDir, everything);
            return 0;
        }
        if (Has(args, "--try-finish")) { Wizard w = new Wizard(); w.TryFinish(After(args, "--try-finish")); Application.Run(w); return 0; }
        if (Has(args, "--pictures")) { new Wizard().SavePictures(After(args, "--pictures")); return 0; }
        if (Has(args, "--silent"))
        {
            // Installs without the window, for testing: --dir <folder> --no-startup --no-firewall --no-shortcuts --no-launch --clean
            Options o = new Options();
            o.Dir = After(args, "--dir") ?? o.Dir;
            o.Clean = Has(args, "--clean");
            o.Startup = !Has(args, "--no-startup"); o.Service = !Has(args, "--no-service") && !Has(args, "--no-startup"); o.Firewall = !Has(args, "--no-firewall"); o.Shortcuts = !Has(args, "--no-shortcuts"); o.Launch = !Has(args, "--no-launch");
            string log = "";
            int result = 0;
            try
            {
                string python = Core.FindPython();
                if (python == null) { throw new Exception("Python was not found."); }
                string note = Core.Install(o, python, delegate(string what, int percent) { log += percent + "% " + what + "\r\n"; });
                log += "note: " + note + "\r\n";
            }
            catch (Exception e) { log += "FAILED: " + e.Message + "\r\n"; result = 1; }
            try { if (result == 0) { File.WriteAllText(Path.Combine(o.Dir, "setup-log.txt"), log); } } catch { }
            return result;
        }
        if (installed && !Has(args, "--setup")) { Core.OpenStudio(Core.ExeDir); return 0; }
        Application.Run(new Wizard());
        return 0;
    }
}
