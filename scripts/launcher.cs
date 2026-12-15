// ------------------------------------------------------------------
//  SharIA - lanzador nativo (SharIA.exe)
//  Arranca el motor Node si hace falta y abre el Centro de control.
//  Uso:  SharIA.exe            -> Centro de control
//        SharIA.exe --chat     -> Chat
//        SharIA.exe --stop     -> Detener el servidor
//        SharIA.exe --key      -> Ver la clave local de acceso
//        SharIA.exe --startup  -> Arranque silencioso (sin ventanas ni clave)
//        SharIA.exe --lan      -> Abrir SharIA desde otro PC de la red local
//        SharIA.exe --local    -> Volver a modo solo este PC (desactiva --lan)
//        SharIA.exe --welcome  -> Ver la clave y abrir el Centro de control
//        SharIA.exe --remote   -> Acceso privado desde cualquier sitio (Tailscale)
//        SharIA.exe --remote-off -> Desactiva el acceso remoto
// ------------------------------------------------------------------
using System;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using WinForms = System.Windows.Forms;
using Drawing = System.Drawing;

[assembly: AssemblyTitle("SharIA")]
[assembly: AssemblyDescription("Asistente local con control del PC")]
[assembly: AssemblyProduct("SharIA")]
[assembly: AssemblyCompany("SharIA")]
[assembly: AssemblyVersion("1.6.0.0")]
[assembly: AssemblyFileVersion("1.6.0.0")]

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
            if (mode == "--remote-off") return StopRemote();

            bool keyOnly = false;
            bool welcome = false;
            bool startup = false;
            bool chat = false;
            bool lan = false;
            bool localOnly = false;
            bool noOpen = false;
            bool remote = false;
            foreach (string arg in args)
            {
                switch (arg.ToLowerInvariant())
                {
                    case "--key": keyOnly = true; break;
                    case "--welcome": welcome = true; break;
                    case "--startup": startup = true; break;
                    case "--chat": chat = true; break;
                    case "--lan": lan = true; break;
                    case "--local": localOnly = true; break;
                    case "--remote": remote = true; break;
                    case "--remote-off": break;
                    case "--no-open": noOpen = true; break;
                }
            }

            if (keyOnly) { ShowKeyDialog(true); return 0; }

            // El modo red local se recuerda entre reinicios: si se activó una
            // vez, el arranque automático sigue escuchando en la red hasta
            // usar --local.
            if (lan) SaveLanPreferred(true);
            if (localOnly) SaveLanPreferred(false);
            bool keepLan = !localOnly && LanPreferred();

            // Al iniciar sesión en Windows: el motor arranca en segundo plano
            // y la clave se conecta sola. Sin ventanas y sin pedir nada.
            if (startup)
            {
                noOpen = true;
            }

            // Modo manual: muestra la clave y deja el motor listo.
            if (welcome)
            {
                ShowKeyDialog(false);
                noOpen = true;
            }

            string target = BaseUrl + (chat ? "" : "panel");
            bool configuredNow = false;
            bool serverUp = HealthOk();
            bool wantLan = lan || keepLan;

            if (!serverUp)
            {
                if (!HasGeminiKey())
                {
                    string config = Path.Combine(root, "scripts", "configurar.ps1");
                    if (File.Exists(config))
                    {
                        MessageBox(IntPtr.Zero,
                            "Antes de abrir SharIA, configura tu clave de Gemini.\n\n" +
                            "Se abrirá una ventana para pegarla. Es gratis y solo se guarda\n" +
                            "en este PC. Cuando termines, SharIA seguirá arrancando sola.",
                            "SharIA", MB_OK | MB_ICONINFORMATION);
                        Process setup = Process.Start(new ProcessStartInfo("powershell.exe",
                            "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + config + "\"")
                        {
                            UseShellExecute = true,
                            WorkingDirectory = root,
                        });
                        if (setup != null) setup.WaitForExit();
                        if (!HasGeminiKey()) return 0;
                        configuredNow = true;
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

                if (!ServerRunning()) StartServer(wantLan);
                WaitForServer(25000);
            }

            if (wantLan)
            {
                // El acceso desde otro PC necesita escuchar en toda la red
                // local. Si ya había un servidor local, se reinicia una vez.
                if (serverUp && !IsLanMode())
                {
                    KillServers();
                    WaitForServerDown(8000);
                    StartServer(true);
                    WaitForServer(25000);
                }
                EnsureFirewallRule();
            }
            else if (serverUp && IsLanMode())
            {
                // Modo solo este PC: si quedó expuesto a la red, se cierra al
                // puerto local.
                KillServers();
                WaitForServerDown(8000);
                StartServer(false);
                WaitForServer(25000);
            }

            // Si acaba de configurarse, muestra la clave local recién creada.
            if (configuredNow) ShowKeyDialog(true);

            if (!HealthOk())
            {
                Error("SharIA no pudo arrancar.\n\nRevisa este archivo:\n" +
                      Path.Combine(root, "server-live.err") + "\n\n" + LastLogLine());
                return 1;
            }

            if (remote) return EnableRemote(noOpen);

            if (lan)
            {
                if (!noOpen) OpenUrl(BaseUrl + "red");
                return 0;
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

    /// <summary>True si el motor está escuchando en toda la red local.</summary>
    static bool IsLanMode()
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create(BaseUrl + "network/info");
            request.Timeout = 1500;
            request.ReadWriteTimeout = 1500;
            request.Proxy = null;
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                return reader.ReadToEnd().IndexOf("\"lan\": true", StringComparison.Ordinal) >= 0;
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

    static void StartServer(bool lan)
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
        // Con --lan escucha en toda la red local; en modo normal, solo este PC.
        if (lan) info.EnvironmentVariables["HOST"] = "0.0.0.0";
        Process.Start(info);
    }

    /// <summary>Abre la regla de firewall para otro PC de la red local.</summary>
    static void EnsureFirewallRule()
    {
        string port = ReadEnv("PORT");
        if (string.IsNullOrWhiteSpace(port)) port = "8787";

        EnsureRule("SharIA (red local)", "dir=in action=allow protocol=TCP localport=" + port + " profile=any");
    }

    static void EnsureRule(string ruleName, string spec)
    {
        try
        {
            var check = new ProcessStartInfo("netsh", "advfirewall firewall show rule name=\"" + ruleName + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            using (var process = Process.Start(check))
            {
                if (process != null)
                {
                    string output = process.StandardOutput.ReadToEnd();
                    process.WaitForExit();
                    if (output.IndexOf(ruleName, StringComparison.OrdinalIgnoreCase) >= 0) return;
                }
            }

            var add = new ProcessStartInfo(
                "netsh",
                "advfirewall firewall add rule name=\"" + ruleName + "\" " + spec)
            {
                UseShellExecute = true,
                Verb = "runas",
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            using (var process = Process.Start(add))
            {
                if (process != null) process.WaitForExit();
            }
        }
        catch { }
    }

    static void OpenUrl(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Error("No pude abrir el navegador.\n\n" + ex.Message);
        }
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

    static int KillServers()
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
        catch { }
        Thread.Sleep(600);
        return stopped;
    }

    static void WaitForServerDown(int timeoutMs)
    {
        int waited = 0;
        while (waited < timeoutMs)
        {
            if (!HealthOk()) return;
            Thread.Sleep(250);
            waited += 250;
        }
    }

    static int StopServer()
    {
        int stopped = KillServers();
        if (HealthOk())
        {
            Error("No pude detener SharIA. Cierra la ventana de Node o reinicia el equipo.");
            return 1;
        }
        Toast(stopped > 0 ? "SharIA se ha detenido." : "SharIA no estaba abierto.", 3);
        return 0;
    }

    /* --------------------------- Acceso remoto --------------------------- */

    /// <summary>Busca el cliente de Tailscale (gratis) instalado en Windows.</summary>
    static string FindTailscale()
    {
        string[] candidates =
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Tailscale", "tailscale.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Tailscale", "tailscale.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Tailscale", "tailscale.exe"),
        };
        foreach (string candidate in candidates)
            if (File.Exists(candidate)) return candidate;

        string path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (string dir in path.Split(';'))
        {
            if (string.IsNullOrWhiteSpace(dir)) continue;
            try
            {
                string candidate = Path.Combine(dir.Trim(), "tailscale.exe");
                if (File.Exists(candidate)) return candidate;
            }
            catch { }
        }
        return null;
    }

    static int RunTailscale(string exe, string arguments, out string output, int timeoutMs)
    {
        output = "";
        try
        {
            var info = new ProcessStartInfo(exe, arguments)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            using (var process = Process.Start(info))
            {
                var stdout = process.StandardOutput.ReadToEndAsync();
                var stderr = process.StandardError.ReadToEndAsync();
                if (!process.WaitForExit(timeoutMs))
                {
                    try { process.Kill(); } catch { }
                    output = "La operación tardó demasiado. Comprueba Tailscale y vuelve a intentarlo.";
                    return -1;
                }
                output = ((stdout.Result ?? "") + "\n" + (stderr.Result ?? "")).Trim();
                return process.ExitCode;
            }
        }
        catch (Exception ex)
        {
            output = ex.Message;
            return -1;
        }
    }

    /// <summary>
    /// Activa el acceso privado desde cualquier sitio con Tailscale: SharIA
    /// sigue escuchando solo en 127.0.0.1, y Tailscale le pone HTTPS y una
    /// dirección .ts.net a la que solo llegan tus dispositivos.
    /// </summary>
    static int EnableRemote(bool noOpen)
    {
        string ts = FindTailscale();
        if (ts == null)
        {
            MessageBox(IntPtr.Zero,
                "Para usar SharIA desde cualquier sitio hace falta Tailscale (gratis).\n\n" +
                "1. Se abrirá la página de descarga.\n" +
                "2. Instálalo e inicia sesión con tu cuenta, en este PC y en el otro ordenador.\n" +
                "3. Vuelve a pulsar \"Acceso remoto\".\n\n" +
                "Tus dispositivos quedan en una red privada: nadie más puede entrar.",
                "SharIA - Acceso remoto", MB_OK | MB_ICONINFORMATION);
            OpenUrl("https://tailscale.com/download/windows");
            return 1;
        }

        string output;
        RunTailscale(ts, "status --json", out output, 15000);
        if (output.IndexOf("\"BackendState\":\"Running\"", StringComparison.Ordinal) < 0)
        {
            MessageBox(IntPtr.Zero,
                "Tailscale está instalado pero aún no ha iniciado sesión.\n\n" +
                "Se abrirá el inicio de sesión. Cuando termines, vuelve a pulsar\n" +
                "\"Acceso remoto\".",
                "SharIA - Acceso remoto", MB_OK | MB_ICONINFORMATION);
            RunTailscale(ts, "up", out output, 180000);
            RunTailscale(ts, "status --json", out output, 15000);
            if (output.IndexOf("\"BackendState\":\"Running\"", StringComparison.Ordinal) < 0)
            {
                Error("Tailscale no ha iniciado sesión.\n\nAbre Tailscale, inicia sesión y vuelve a intentarlo.");
                return 1;
            }
        }

        int code = RunTailscale(ts, "serve --bg --https=443 http://127.0.0.1:8787", out output, 45000);
        if (code != 0)
        {
            Error("No pude activar el acceso remoto.\n\n" + output);
            return 1;
        }

        string url = "";
        RunTailscale(ts, "serve status", out output, 15000);
        Match match = Regex.Match(output, @"https://[^\s|]+");
        if (match.Success) url = match.Value.TrimEnd('/');

        if (url.Length == 0)
        {
            RunTailscale(ts, "status --json", out output, 15000);
            Match dns = Regex.Match(output, "\"DNSName\"\\s*:\\s*\"([^\"]+)\"");
            if (dns.Success) url = "https://" + dns.Groups[1].Value.TrimEnd('.');
        }

        if (url.Length == 0)
        {
            Error("Tailscale respondió, pero no pude leer la dirección remota.\n\n" + output);
            return 1;
        }

        if (!noOpen)
        {
            OpenUrl(url);
            Toast("Acceso remoto activado:\n" + url + "\n\nSolo tus dispositivos con Tailscale pueden entrar.", 6);
        }
        return 0;
    }

    static int StopRemote()
    {
        string ts = FindTailscale();
        if (ts == null)
        {
            Toast("Tailscale no está instalado.", 4);
            return 0;
        }
        string output;
        RunTailscale(ts, "serve reset", out output, 20000);
        Toast("Acceso remoto desactivado.", 4);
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

    /* --------------------------- Clave de acceso -------------------------- */

    /// <summary>Lee un valor del archivo .env (sin comillas).</summary>
    static string ReadEnv(string name)
    {
        try
        {
            string path = Path.Combine(root, ".env");
            if (!File.Exists(path)) return "";
            foreach (string line in File.ReadAllLines(path))
            {
                string trimmed = line.Trim();
                if (!trimmed.StartsWith(name + "=", StringComparison.OrdinalIgnoreCase)) continue;
                return trimmed.Substring(name.Length + 1).Trim().Trim('"', '\'');
            }
        }
        catch { }
        return "";
    }

    static string WelcomeMarkerPath()
    {
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "SharIA", "no-welcome");
    }

    static bool WelcomeDisabled()
    {
        try { return File.Exists(WelcomeMarkerPath()); }
        catch { return false; }
    }

    static void SaveWelcomeOff()
    {
        try
        {
            string file = WelcomeMarkerPath();
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, "1");
        }
        catch { }
    }

    static void ClearWelcomeOff()
    {
        try
        {
            string file = WelcomeMarkerPath();
            if (File.Exists(file)) File.Delete(file);
        }
        catch { }
    }

    /// <summary>Recuerda si el acceso desde otro PC sigue activo tras reiniciar.</summary>
    static string LanMarkerPath()
    {
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SharIA", "lan-mode");
    }

    static bool LanPreferred()
    {
        try
        {
            string file = LanMarkerPath();
            if (File.Exists(file)) return true;
            // Las versiones 1.9.0 y anteriores guardaban el modo móvil aquí.
            // Era el mismo acceso desde la red local, así que se conserva.
            string legacy = LegacyMobileMarkerPath();
            if (!File.Exists(legacy)) return false;
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, "1");
            File.Delete(legacy);
            return true;
        }
        catch { return false; }
    }

    static string LegacyMobileMarkerPath()
    {
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SharIA", "mobile-mode");
    }

    static void SaveLanPreferred(bool active)
    {
        try
        {
            string file = LanMarkerPath();
            if (active)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                File.WriteAllText(file, "1");
            }
            else
            {
                if (File.Exists(file)) File.Delete(file);
                string legacy = LegacyMobileMarkerPath();
                if (File.Exists(legacy)) File.Delete(legacy);
            }
        }
        catch { }
    }

    static WinForms.Button MakeDialogButton(string text, bool primary)
    {
        var button = new WinForms.Button
        {
            Text = text,
            FlatStyle = WinForms.FlatStyle.Flat,
            Font = new Drawing.Font("Segoe UI Semibold", 10f),
            Cursor = WinForms.Cursors.Hand,
            UseVisualStyleBackColor = false,
        };
        if (primary)
        {
            button.BackColor = Drawing.Color.FromArgb(17, 17, 17);
            button.ForeColor = Drawing.Color.White;
            button.FlatAppearance.BorderSize = 0;
        }
        else
        {
            button.BackColor = Drawing.Color.White;
            button.ForeColor = Drawing.Color.FromArgb(17, 17, 17);
            button.FlatAppearance.BorderColor = Drawing.Color.FromArgb(208, 208, 208);
            button.FlatAppearance.BorderSize = 1;
        }
        return button;
    }

    /// <summary>
    /// Muestra la clave local de acceso (API_ACCESS_KEY) en una ventana propia.
    /// Con force = true se muestra siempre (acceso "Ver mi clave"); con false
    /// respeta la preferencia de no volver a mostrarla al iniciar sesión.
    /// </summary>
    static void ShowKeyDialog(bool force)
    {
        string key = ReadEnv("API_ACCESS_KEY");
        if (string.IsNullOrWhiteSpace(key) || key.IndexOf("cambia", StringComparison.OrdinalIgnoreCase) >= 0)
        {
            if (force)
                Error("Todavía no hay una clave local de acceso.\n\nAbre SharIA y completa la configuración inicial.");
            return;
        }
        if (!force && WelcomeDisabled()) return;

        using (var form = new WinForms.Form())
        {
            form.Text = "SharIA";
            form.ClientSize = new Drawing.Size(560, 404);
            form.StartPosition = WinForms.FormStartPosition.CenterScreen;
            form.FormBorderStyle = WinForms.FormBorderStyle.FixedDialog;
            form.MaximizeBox = false;
            form.MinimizeBox = false;
            form.ShowInTaskbar = true;
            form.TopMost = true;
            form.BackColor = Drawing.Color.White;
            form.Font = new Drawing.Font("Segoe UI", 9.75f);
            form.AutoScaleMode = WinForms.AutoScaleMode.Font;
            try { form.Icon = Drawing.Icon.ExtractAssociatedIcon(WinForms.Application.ExecutablePath); }
            catch { }

            // Fondo a rayas finas, como la interfaz de SharIA.
            form.Paint += delegate (object sender, WinForms.PaintEventArgs e)
            {
                using (var pen = new Drawing.Pen(Drawing.Color.FromArgb(246, 246, 246)))
                    for (int y = 0; y < form.ClientSize.Height; y += 8)
                        e.Graphics.DrawLine(pen, 0, y, form.ClientSize.Width, y);
            };

            var header = new WinForms.Panel
            {
                Dock = WinForms.DockStyle.Top,
                Height = 88,
                BackColor = Drawing.Color.FromArgb(17, 17, 17),
            };
            header.Controls.Add(new WinForms.Label
            {
                Text = "SharIA",
                ForeColor = Drawing.Color.White,
                Font = new Drawing.Font("Segoe UI Semibold", 19f),
                AutoSize = true,
                Location = new Drawing.Point(26, 14),
            });
            header.Controls.Add(new WinForms.Label
            {
                Text = "Tu clave de acceso local",
                ForeColor = Drawing.Color.FromArgb(188, 188, 188),
                Font = new Drawing.Font("Segoe UI", 9.75f),
                AutoSize = true,
                Location = new Drawing.Point(28, 52),
            });
            form.Controls.Add(header);

            form.Controls.Add(new WinForms.Label
            {
                Text = "Es la clave que protege tu SharIA (no es tu clave de Gemini).\n" +
                       "En este PC se rellena sola; desde otro PC usa esta misma clave.",
                ForeColor = Drawing.Color.FromArgb(64, 64, 64),
                Location = new Drawing.Point(28, 104),
                Size = new Drawing.Size(504, 42),
            });

            form.Controls.Add(new WinForms.Label
            {
                Text = "CLAVE LOCAL DE ACCESO",
                ForeColor = Drawing.Color.FromArgb(120, 120, 120),
                Font = new Drawing.Font("Segoe UI Semibold", 7.75f),
                AutoSize = true,
                Location = new Drawing.Point(28, 156),
            });

            var keyBox = new WinForms.TextBox
            {
                Text = key,
                ReadOnly = true,
                Font = new Drawing.Font("Consolas", 11.5f),
                BackColor = Drawing.Color.FromArgb(245, 245, 245),
                ForeColor = Drawing.Color.FromArgb(17, 17, 17),
                BorderStyle = WinForms.BorderStyle.FixedSingle,
                Location = new Drawing.Point(28, 176),
                Size = new Drawing.Size(504, 32),
            };
            form.Controls.Add(keyBox);

            form.Controls.Add(new WinForms.Label
            {
                Text = "Ya no tienes que escribirla en este equipo. Solo hace falta si conectas otro dispositivo a mano.",
                ForeColor = Drawing.Color.FromArgb(110, 110, 110),
                AutoSize = true,
                Location = new Drawing.Point(28, 218),
            });

            var never = new WinForms.CheckBox
            {
                Text = "No volver a mostrar esta clave al iniciar sesión",
                ForeColor = Drawing.Color.FromArgb(64, 64, 64),
                Location = new Drawing.Point(26, 248),
                Size = new Drawing.Size(504, 24),
                Checked = WelcomeDisabled(),
            };
            form.Controls.Add(never);

            form.Controls.Add(new WinForms.Panel
            {
                BackColor = Drawing.Color.FromArgb(228, 228, 228),
                Location = new Drawing.Point(28, 292),
                Size = new Drawing.Size(504, 1),
            });

            var copy = MakeDialogButton("Copiar clave", true);
            copy.Location = new Drawing.Point(28, 312);
            copy.Size = new Drawing.Size(170, 42);
            form.Controls.Add(copy);

            var close = MakeDialogButton("Cerrar", false);
            close.Location = new Drawing.Point(420, 312);
            close.Size = new Drawing.Size(112, 42);
            form.Controls.Add(close);

            form.Controls.Add(new WinForms.Label
            {
                Text = "Puedes verla cuando quieras en Inicio → SharIA → Ver mi clave.",
                ForeColor = Drawing.Color.FromArgb(140, 140, 140),
                Font = new Drawing.Font("Segoe UI", 8.5f),
                AutoSize = true,
                Location = new Drawing.Point(28, 366),
            });

            copy.Click += delegate
            {
                try
                {
                    WinForms.Clipboard.SetText(key);
                    copy.Text = "Copiada";
                    var timer = new WinForms.Timer { Interval = 1600 };
                    timer.Tick += delegate
                    {
                        timer.Stop();
                        timer.Dispose();
                        copy.Text = "Copiar clave";
                    };
                    timer.Start();
                }
                catch { Error("No se pudo copiar la clave al portapapeles."); }
            };
            close.Click += delegate { form.Close(); };
            form.Shown += delegate { keyBox.SelectAll(); keyBox.Focus(); };
            form.FormClosing += delegate
            {
                if (never.Checked) SaveWelcomeOff();
                else ClearWelcomeOff();
            };

            WinForms.Application.Run(form);
        }
    }
}
