using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace EdithLauncher
{
    /// <summary>What one look at the running system found.</summary>
    sealed class Snapshot
    {
        public bool ServerUp;
        public bool HudUp;
        /// <summary>The process that this launcher started is alive.</summary>
        public bool Ours;
        /// <summary>LinkState from shared/protocol.ts, or null while unknown.</summary>
        public string ClaudeState;
        public string ClaudeVersion;
        public string ClaudeDetail;
        public string LogLine;
        public bool Pinned;

        public bool Online { get { return ServerUp && HudUp; } }
    }

    /// <summary>Starts, watches and stops `npm run dev` in the repository.</summary>
    sealed class Edith
    {
        // Outside the repository, because the server watches the working folder.
        static readonly string DataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "E.D.I.T.H");
        static readonly string RunFile = Path.Combine(DataDir, "launcher.run");
        public static readonly string LogFile = Path.Combine(DataDir, "launcher.log");

        public static readonly string CrashFile = Path.Combine(DataDir, "launcher-crash.log");

        readonly string root;
        readonly int serverPort;
        readonly int hudPort;

        public Edith(string root)
        {
            this.root = root;
            Directory.CreateDirectory(DataDir);
            serverPort = ReadPort("PORT", 3001);
            hudPort = ReadPort("EDITH_CLIENT_PORT", 5173);
        }

        public string HudUrl { get { return "http://127.0.0.1:" + hudPort + "/"; } }

        /// <summary>Walks up from the program to the repository that it was built in.</summary>
        public static string FindRoot(string from)
        {
            for (DirectoryInfo dir = new DirectoryInfo(from); dir != null; dir = dir.Parent)
            {
                string package = Path.Combine(dir.FullName, "package.json");
                if (File.Exists(package) && Regex.IsMatch(File.ReadAllText(package), "\"name\"\\s*:\\s*\"edith\"")) return dir.FullName;
            }
            return null;
        }

        /// <summary>The same rule as the server: the environment wins over .env.</summary>
        int ReadPort(string name, int fallback)
        {
            string value = Environment.GetEnvironmentVariable(name);
            string env = Path.Combine(root, ".env");
            if (string.IsNullOrEmpty(value) && File.Exists(env))
            {
                Match match = Regex.Match(File.ReadAllText(env), "^[ \\t]*" + name + "[ \\t]*=[ \\t]*[\"']?(\\d+)", RegexOptions.Multiline);
                if (match.Success) value = match.Groups[1].Value;
            }
            int port;
            return int.TryParse(value, out port) && port > 0 && port < 65536 ? port : fallback;
        }

        /// <summary>True when package-lock.json changed since the launcher last installed packages.</summary>
        public bool NeedsInstall
        {
            get
            {
                string stamp = Path.Combine(root, "node_modules", ".edith-lock");
                return !File.Exists(stamp) || File.ReadAllText(stamp).Trim() != LockHash();
            }
        }

        string LockHash()
        {
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(File.ReadAllBytes(Path.Combine(root, "package-lock.json")));
                return BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant();
            }
        }

        public void Start()
        {
            if (FindOurs() != null) return;
            string command = "npm run dev";
            if (NeedsInstall)
            {
                command = "npm install --no-audit --no-fund && >node_modules\\.edith-lock echo " + LockHash() + "&& " + command;
            }
            // The output goes to a file and not to a pipe, so she keeps running when this window closes.
            ProcessStartInfo info = new ProcessStartInfo(
                Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                "/d /s /c \"(" + command + ") >\"" + LogFile + "\" 2>&1 <nul\"");
            info.WorkingDirectory = root;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.EnvironmentVariables["PATH"] = FreshPath();
            using (Process process = Process.Start(info))
            {
                File.WriteAllText(RunFile, process.Id + " " + process.StartTime.ToFileTimeUtc().ToString(CultureInfo.InvariantCulture));
            }
        }

        /// <summary>
        /// A pinned program inherits the PATH from when the user signed in to Windows.
        /// Add what was installed since, such as Node or Claude Code.
        /// </summary>
        static string FreshPath()
        {
            List<string> parts = new List<string>();
            foreach (EnvironmentVariableTarget target in new[] { EnvironmentVariableTarget.Process, EnvironmentVariableTarget.Machine, EnvironmentVariableTarget.User })
            {
                foreach (string part in (Environment.GetEnvironmentVariable("PATH", target) ?? "").Split(';'))
                {
                    if (part.Length > 0 && !parts.Exists(p => p.Equals(part, StringComparison.OrdinalIgnoreCase))) parts.Add(part);
                }
            }
            return string.Join(";", parts);
        }

        /// <summary>Stops what this launcher started, with everything below it, and nothing else.</summary>
        public void Stop()
        {
            using (Process process = FindOurs())
            {
                if (process != null)
                {
                    ProcessStartInfo info = new ProcessStartInfo(
                        Path.Combine(Environment.SystemDirectory, "taskkill.exe"), "/pid " + process.Id + " /t /f");
                    info.UseShellExecute = false;
                    info.CreateNoWindow = true;
                    using (Process kill = Process.Start(info)) kill.WaitForExit(10000);
                    process.WaitForExit(5000);
                }
            }
            if (FindOurs() == null) File.Delete(RunFile);
        }

        /// <summary>Process ids get reused, so the start time has to match as well.</summary>
        static Process FindOurs()
        {
            try
            {
                string[] parts = File.ReadAllText(RunFile).Split(' ');
                Process process = Process.GetProcessById(int.Parse(parts[0], CultureInfo.InvariantCulture));
                if (!process.HasExited && process.StartTime.ToFileTimeUtc().ToString(CultureInfo.InvariantCulture) == parts[1].Trim()) return process;
                process.Dispose();
            }
            catch (Exception)
            {
                // No run file, or that process is gone.
            }
            return null;
        }

        public Snapshot Look()
        {
            Snapshot now = new Snapshot();
            using (Process process = FindOurs()) now.Ours = process != null;
            string status = Get("http://127.0.0.1:" + serverPort + "/api/status");
            Dictionary<string, object> link = null;
            try
            {
                if (status != null) link = new JavaScriptSerializer().DeserializeObject(status) as Dictionary<string, object>;
            }
            catch (ArgumentException)
            {
                // Some other program answers on this port.
            }
            // Anything else on these ports is not her.
            now.ServerUp = link != null && link.ContainsKey("state");
            if (now.ServerUp)
            {
                now.ClaudeState = link["state"] as string;
                now.ClaudeVersion = Text(link, "cliVersion");
                now.ClaudeDetail = Text(link, "detail");
            }
            string page = Get(HudUrl);
            now.HudUp = page != null && page.Contains("<title>E.D.I.T.H.</title>");
            now.LogLine = now.Ours && !now.Online ? LastLogLine() : null;
            now.Pinned = IsPinned();
            return now;
        }

        static string Text(Dictionary<string, object> from, string key)
        {
            object value;
            return from.TryGetValue(key, out value) ? value as string : null;
        }

        static string Get(string url)
        {
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
                request.Proxy = null;
                request.Timeout = 3000;
                request.ReadWriteTimeout = 3000;
                request.Accept = "text/html,application/json";
                using (WebResponse response = request.GetResponse())
                using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
            }
            catch (WebException) { return null; }
            catch (IOException) { return null; }
        }

        /// <summary>Windows keeps a shortcut in this folder for each pinned program.</summary>
        static bool IsPinned()
        {
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar");
            return Directory.Exists(folder) && Directory.GetFiles(folder, "E.D.I.T.H*.lnk").Length > 0;
        }

        static string[] LogLines()
        {
            try
            {
                using (FileStream stream = new FileStream(LogFile, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    stream.Seek(-Math.Min(stream.Length, 32768), SeekOrigin.End);
                    string text = new StreamReader(stream, Encoding.UTF8).ReadToEnd();
                    text = Regex.Replace(text, "\\x1b\\[[0-9;?]*[A-Za-z]", "");
                    List<string> lines = new List<string>();
                    foreach (string line in text.Split('\r', '\n'))
                    {
                        string clean = Regex.Replace(line, "^\\s*\\[(server|client)\\]\\s*", "").Trim();
                        if (Regex.IsMatch(clean, "[A-Za-z]")) lines.Add(clean);
                    }
                    return lines.ToArray();
                }
            }
            catch (IOException) { return new string[0]; }
        }

        static string LastLogLine()
        {
            string[] lines = LogLines();
            return lines.Length > 0 ? lines[lines.Length - 1] : null;
        }

        /// <summary>The most useful line about a failed start, because npm ends with lines that say nothing.</summary>
        public static string FailureReason()
        {
            string[] lines = LogLines();
            foreach (string line in lines)
            {
                if (line.Contains("'npm' is not recognized")) return "Node.js was not found. Install Node 22 or newer from nodejs.org.";
            }
            foreach (string line in lines)
            {
                if (Regex.IsMatch(line, "EADDRINUSE|already in use|Error:|npm error [^cAp]", RegexOptions.None)) return line;
            }
            return lines.Length > 0 ? lines[lines.Length - 1] : "She stopped without saying why.";
        }
    }
}
