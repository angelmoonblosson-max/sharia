// ------------------------------------------------------------------
//  SharIA - lanzador nativo (SharIA.exe)
//  Arranca el motor Node si hace falta y abre el Centro de control.
//  Uso:  SharIA.exe            -> Centro de control
//        SharIA.exe --chat     -> Chat
//        SharIA.exe --stop     -> Detener el servidor
// ------------------------------------------------------------------
using System;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("SharIA")]
[assembly: AssemblyDescription("Asistente local con control del PC")]
[assembly: AssemblyProduct("SharIA")]
[assembly: AssemblyCompany("SharIA")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class MiIA
{
    const string BaseUrl = "http://127.0.0.1:8787/";
    const uint MB_OK = 0x0;
    const uint MB_ICONERROR = 0x10;
    const uint MB_ICONINFORMATION = 0x40;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int MessageBox(IntPtr hWnd, string text, string caption, uint type);

    static string root;
    static readonly object logLock = new object();

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string mode = args.Length > 0 ? args[0].ToLowerInvariant() : "";

            if (mode == "--stop") return StopServer();

            bool chat = mode == "--chat";
            bool noOpen = mode == "--no-open";
            string target = BaseUrl + (chat ? "" : "panel");

            if (!HealthOk())
            {
                if (!HasGeminiKey())
                {
                    string config = Path.Combine(root, "CONFIGURAR.bat");
                    if (File.Exists(config))
                    {
                        MessageBox(IntPtr.Zero,
                            "Antes de abrir SharIA, configura tu clave de Gemini.\n\n" +
                            "Se abrirá CONFIGURAR.bat. Pega tu clave y, cuando termine,\n" +
                            "SharIA seguirá arrancando sola.",
                            "SharIA", MB_OK | MB_ICONINFORMATION);
                        Process setup = Process.Start(new ProcessStartInfo(config)
                        {
                            UseShellExecute = true,
                            WorkingDirectory = root,
                        });
                        if (setup != null) setup.WaitForExit();
                        if (!HasGeminiKey()) return 0;
                    }
                    else
                    {
                        Error("Falta GEMINI_API_KEY en el archivo .env.\n\n" +
                              "Abre CONFIGURAR.bat o edita .env y vuelve a intentarlo.");
                        return 1;
                    }
                }

                if (!NodeInstalled())
                {
                    Error("No encuentro Node.js en este ordenador.\n\n" +
                          "Instálalo desde https://nodejs.org y vuelve a abrir SharIA.");
                    return 1;
                }

                if (!ServerRunning()) StartServer();
                WaitForServer(25000);
            }

            if (!HealthOk())
            {
                Error("SharIA no pudo arrancar.\n\nRevisa este archivo:\n" +
                      Path.Combine(root, "server-live.err") + "\n\n" + LastLogLine());
                return 1;
            }

            if (!noOpen) OpenApp(target);
            return 0;
        }
        catch (Exception ex)
        {
            Error("SharIA no pudo iniciarse.\n\n" + ex.Message);
            return 1;
        }
    }

    /* ------------------------------ Servidor ------------------------------ */

    static bool HealthOk()
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "health");
            request.Timeout = 1500;
            request.ReadWriteTimeout = 1500;
            request.Proxy = null;
            using (var response = (HttpWebResponse)request.GetResponse())
                return (int)response.StatusCode == 200;
        }
        catch { return false; }
    }

    static string ResolveNode()
    {
        string local = Path.Combine(root, "node.exe");
        if (File.Exists(local)) return local;

        string[] candidates =
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe"),
        };
        foreach (string candidate in candidates)
            if (File.Exists(candidate)) return candidate;

        // Último recurso: buscarlo en el PATH.
        string path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (string dir in path.Split(';'))
        {
            if (string.IsNullOrWhiteSpace(dir)) continue;
            try
            {
                string candidate = Path.Combine(dir.Trim(), "node.exe");
                if (File.Exists(candidate)) return candidate;
            }
            catch { }
        }
        return null;
    }

    static bool NodeInstalled()
    {
        return ResolveNode() != null;
    }

    /// <summary>Comprueba que .env tenga una clave de Gemini real (no el placeholder).</summary>
    static bool HasGeminiKey()
    {
        try
        {
            string path = Path.Combine(root, ".env");
            if (!File.Exists(path)) return false;
            foreach (string line in File.ReadAllLines(path))
            {
                string trimmed = line.Trim();
                if (!trimmed.StartsWith("GEMINI_API_KEY=", StringComparison.OrdinalIgnoreCase)) continue;
                string value = trimmed.Substring("GEMINI_API_KEY=".Length).Trim().Trim('"', '\'');
                if (value.Length < 20) return false;
                if (value.IndexOf("tu_api_key", StringComparison.OrdinalIgnoreCase) >= 0) return false;
                if (value.IndexOf("cambia", StringComparison.OrdinalIgnoreCase) >= 0) return false;
                return true;
            }
        }
        catch { }
        return false;
    }

    static void StartServer()
    {
        string node = ResolveNode();
        string server = Path.Combine(root, "src", "server.mjs");
        if (!File.Exists(server))
            throw new FileNotFoundException("No encuentro src\\server.mjs en la carpeta de SharIA.", server);

        // Sin ventana y sin consola. Los registros se guardan al reiniciar desde la propia app.
        var info = new ProcessStartInfo(node, "\"" + server + "\"")
        {
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
        };
        Process.Start(info);
    }

    static bool ServerRunning()
    {
        try
        {
            using (var searcher = new ManagementObjectSearcher(
                "SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'node.exe'"))
            using (var results = searcher.Get())
            {
                foreach (ManagementObject process in results)
                {
                    string command = Convert.ToString(process["CommandLine"]);
                    if (!string.IsNullOrEmpty(command) &&
                        command.IndexOf("server.mjs", StringComparison.OrdinalIgnoreCase) >= 0 &&
                        command.IndexOf("src", StringComparison.OrdinalIgnoreCase) >= 0)
                        return true;
                }
            }
        }
        catch { }
        return false;
    }

    static void WaitForServer(int timeoutMs)
    {
        int waited = 0;
        while (waited < timeoutMs)
        {
            if (HealthOk()) return;
            Thread.Sleep(300);
            waited += 300;
        }
    }

    static string LastLogLine()
    {
        try
        {
            string path = Path.Combine(root, "server-live.err");
            if (!File.Exists(path)) return "";
            string text = File.ReadAllText(path, Encoding.UTF8).Trim();
            if (text.Length > 600) text = text.Substring(text.Length - 600);
            return text;
        }
        catch { return ""; }
    }

    /* ------------------------------ Detener ------------------------------- */

    static int StopServer()
    {
        int stopped = 0;
        try
        {
            using (var searcher = new ManagementObjectSearcher(
                "SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'node.exe'"))
            using (var results = searcher.Get())
            {
                foreach (ManagementObject process in results)
                {
                    string command = Convert.ToString(process["CommandLine"]);
                    if (string.IsNullOrEmpty(command)) continue;
                    if (command.IndexOf("server.mjs", StringComparison.OrdinalIgnoreCase) < 0) continue;
                    try
                    {
                        int pid = Convert.ToInt32(process["ProcessId"]);
                        Process.GetProcessById(pid).Kill();
                        stopped++;
                    }
                    catch { }
                }
            }
        }
        catch (Exception ex)
        {
            Error("No pude detener SharIA.\n\n" + ex.Message);
            return 1;
        }

        Thread.Sleep(600);
        if (HealthOk())
        {
            Error("No pude detener SharIA. Cierra la ventana de Node o reinicia el equipo.");
            return 1;
        }
        Toast(stopped > 0 ? "SharIA se ha detenido." : "SharIA no estaba abierto.", 3);
        return 0;
    }

    /* ------------------------------ Navegador ----------------------------- */

    static void OpenApp(string url)
    {
        string[] browsers =
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
        };

        foreach (string browser in browsers)
        {
            if (!File.Exists(browser)) continue;
            try
            {
                var info = new ProcessStartInfo(browser, "--app=" + url + " --window-size=1440,940")
                {
                    UseShellExecute = false,
                };
                Process.Start(info);
                return;
            }
            catch { }
        }

        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    static void Error(string message)
    {
        MessageBox(IntPtr.Zero, message, "SharIA", MB_OK | MB_ICONERROR);
    }

    /// <summary>Aviso emergente que se cierra solo (sin bloquear).</summary>
    static void Toast(string message, int seconds)
    {
        try
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType != null)
            {
                object shell = Activator.CreateInstance(shellType);
                shellType.InvokeMember(
                    "Popup",
                    BindingFlags.InvokeMethod,
                    null,
                    shell,
                    new object[] { message, seconds, "SharIA", MB_ICONINFORMATION });
                Marshal.ReleaseComObject(shell);
                return;
            }
        }
        catch { }
        MessageBox(IntPtr.Zero, message, "SharIA", MB_OK | MB_ICONINFORMATION);
    }
}
