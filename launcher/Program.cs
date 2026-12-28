using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shell;

// Windows shows this title on the taskbar.
[assembly: AssemblyTitle("E.D.I.T.H.")]
[assembly: AssemblyProduct("E.D.I.T.H.")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: TargetFramework(".NETFramework,Version=v4.8", FrameworkDisplayName = ".NET Framework 4.8")]

namespace EdithLauncher
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            bool first;
            using (Mutex only = new Mutex(true, "Local\\EdithLauncher", out first))
            {
                if (!first)
                {
                    Browser.Raise(title => title == "E.D.I.T.H. Launcher");
                    return;
                }
                string root = Edith.FindRoot(AppDomain.CurrentDomain.BaseDirectory);
                if (root == null)
                {
                    MessageBox.Show("This launcher has to stay inside the E.D.I.T.H. folder.\n\nRun \"npm run launcher\" there to build it again.", "E.D.I.T.H.");
                    return;
                }
                try
                {
                    new Launcher(new Edith(root), Path.Combine(root, "launcher", "fonts")).Run();
                }
                catch (Exception problem)
                {
                    File.WriteAllText(Edith.CrashFile, problem.ToString());
                    MessageBox.Show("The launcher stopped: " + problem.Message + "\n\nDetails: " + Edith.CrashFile, "E.D.I.T.H.");
                }
                GC.KeepAlive(only);
            }
        }
    }

    sealed class Launcher
    {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        static readonly Brush Good = Paint("#5EEAD4"), Busy = Paint("#7DD3FC"), Dim = Paint("#8CA3B5"), Warn = Paint("#FBBF24"), Bad = Paint("#F87171"), Plain = Paint("#DCEAF3");

        readonly Edith edith;
        readonly Window window;
        readonly AutoResetEvent lookNow = new AutoResetEvent(false);
        readonly Stopwatch clock = Stopwatch.StartNew();
        Core core;
        Mood mood = Mood.Offline;
        Snapshot last = new Snapshot();
        double drawnAt;
        double startedAt;
        bool installing;
        /// <summary>Open the HUD as soon as she is online, because someone pressed Launch.</summary>
        bool openWhenReady;
        /// <summary>A start or stop is on its way, so what the watcher saw before it does not count.</summary>
        bool busy;
        /// <summary>She ran under this launcher while it was open, so her end is news.</summary>
        bool wasOurs;
        string failure;
        volatile bool closed;
        /// <summary>Opening the app is the request to launch her, so nobody has to press a button.</summary>
        bool opening = true;

        public Launcher(Edith edith, string fonts)
        {
            this.edith = edith;
            using (Stream xaml = Assembly.GetExecutingAssembly().GetManifestResourceStream("Launcher.xaml")) window = (Window)XamlReader.Load(xaml);
            Uri folder = new Uri(fonts + "\\");
            FontFamily text = new FontFamily(folder, "./#Edith Text, Segoe UI"), strong = new FontFamily(folder, "./#Edith Strong, Segoe UI Semibold");
            FontFamily mono = new FontFamily(folder, "./#Edith Mono, Consolas"), hero = new FontFamily(folder, "./#Edith Hero, Segoe UI");
            window.FontFamily = text;
            Find<TextBlock>("Wordmark").FontFamily = hero;
            Find<TextBlock>("StateText").FontFamily = strong;
            Find<Button>("PrimaryButton").FontFamily = strong;
            foreach (string label in new[] { "Brand", "ServerLabel", "HudLabel", "ClaudeLabel" }) Find<TextBlock>(label).FontFamily = mono;

            window.Icon = BitmapFrame.Create(new Uri(Path.Combine(Path.GetDirectoryName(fonts), "edith.ico")), BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
            window.TaskbarItemInfo = new TaskbarItemInfo();
            window.SourceInitialized += (sender, e) => Prepare();
            window.Closed += (sender, e) => { closed = true; lookNow.Set(); };
            window.Activated += (sender, e) => lookNow.Set();
            Find<Button>("CloseButton").Click += (sender, e) => window.Close();
            Find<Button>("MinimizeButton").Click += (sender, e) => window.WindowState = WindowState.Minimized;
            Find<Button>("PrimaryButton").Click += (sender, e) => Primary();
            Find<Button>("SecondaryButton").Click += (sender, e) => Secondary();
        }

        public void Run()
        {
            Thread watcher = new Thread(Watch);
            watcher.IsBackground = true;
            Show();
            watcher.Start();
            new Application().Run(window);
        }

        T Find<T>(string name) where T : class { return (T)window.FindName(name); }
        static Brush Paint(string color) { Brush brush = (Brush)new BrushConverter().ConvertFromString(color); brush.Freeze(); return brush; }

        void Prepare()
        {
            int round = 2;
            // Rounded corners on Windows 11. Windows 10 ignores this.
            DwmSetWindowAttribute(new WindowInteropHelper(window).Handle, 33, ref round, sizeof(int));
            Image image = Find<Image>("Core");
            core = new Core(image.Width, image.Height, PresentationSource.FromVisual(window).CompositionTarget.TransformToDevice.M11);
            image.Source = core.Bitmap;
            core.Draw(0, mood);
            CompositionTarget.Rendering += (sender, e) => Animate();
        }

        void Animate()
        {
            if (window.WindowState == WindowState.Minimized) return;
            double now = clock.Elapsed.TotalSeconds, passed = now - drawnAt;
            // Windows asks for no motion: one new picture per second still shows the state.
            double pause = !SystemParameters.ClientAreaAnimation ? 1 : window.IsActive ? 0.0155 : 0.032;
            if (passed < pause) return;
            drawnAt = now;
            core.Draw(passed, mood);
        }

        /// <summary>Runs beside the window, so a slow answer never freezes it.</summary>
        void Watch()
        {
            while (!closed)
            {
                Snapshot now = edith.Look();
                if (closed) return;
                window.Dispatcher.BeginInvoke(new Action(() => { if (!busy) Take(now); }));
                lookNow.WaitOne(now.Ours && !now.Online ? 700 : 3000);
            }
        }

        void Take(Snapshot now)
        {
            if (now.Ours)
            {
                if (!wasOurs || (last.Online && !now.Online)) startedAt = clock.Elapsed.TotalSeconds;
                failure = null;
            }
            else if (wasOurs && !now.Online)
            {
                failure = Edith.FailureReason();
                openWhenReady = false;
            }
            if (now.HudUp || now.ServerUp) installing = false;
            if (now.Online) failure = null;
            wasOurs = now.Ours;
            last = now;
            mood = now.Online ? Mood.Online : failure != null ? Mood.Failed : now.Ours ? Mood.Starting : Mood.Offline;
            Show();
            if (opening)
            {
                opening = false;
                if (mood == Mood.Offline) Primary();
                else openWhenReady = true;
            }
            if (openWhenReady && now.Online)
            {
                openWhenReady = false;
                OpenHud();
            }
        }

        void Primary()
        {
            if (mood == Mood.Online) { OpenHud(); return; }
            if (mood == Mood.Starting) return;
            failure = null;
            openWhenReady = true;
            installing = edith.NeedsInstall;
            startedAt = clock.Elapsed.TotalSeconds;
            mood = Mood.Starting;
            wasOurs = true;
            Do(edith.Start);
        }

        void Secondary()
        {
            if (mood == Mood.Failed) { Process.Start("notepad.exe", "\"" + Edith.LogFile + "\""); return; }
            openWhenReady = false;
            installing = false;
            mood = Mood.Offline;
            last = new Snapshot();
            wasOurs = false;
            Do(edith.Stop);
        }

        void Do(Action work)
        {
            busy = true;
            Show();
            ThreadPool.QueueUserWorkItem(state =>
            {
                string error = null;
                try { work(); }
                catch (Exception problem) { error = problem.Message; }
                Snapshot now = edith.Look();
                window.Dispatcher.BeginInvoke(new Action(() =>
                {
                    busy = false;
                    Take(now);
                    if (error == null) return;
                    failure = error;
                    mood = Mood.Failed;
                    Show();
                }));
                lookNow.Set();
            });
        }

        void OpenHud()
        {
            try
            {
                Browser.OpenHud(edith.HudUrl);
                window.WindowState = WindowState.Minimized;
            }
            catch (Exception problem)
            {
                Find<TextBlock>("DetailText").Text = "The browser did not open. Go to " + edith.HudUrl + " yourself. " + problem.Message;
            }
        }

        void Show()
        {
            Button primary = Find<Button>("PrimaryButton"), secondary = Find<Button>("SecondaryButton");
            TextBlock state = Find<TextBlock>("StateText"), detail = Find<TextBlock>("DetailText");
            bool late = clock.Elapsed.TotalSeconds - startedAt > (installing ? 600 : 60);
            primary.IsEnabled = !busy && mood != Mood.Starting;
            secondary.IsEnabled = !busy;
            secondary.Visibility = Visibility.Visible;
            if (mood == Mood.Online)
            {
                Set(state, "Online", Good);
                bool signedIn = last.ClaudeState == "ready" || last.ClaudeState == null;
                if (!signedIn) Set(detail, last.ClaudeDetail, Warn);
                else Set(detail, last.Ours ? "She keeps running when you close this window." : "She was started in a terminal. To stop her, press Ctrl+C there.", Dim);
                primary.Content = "Open HUD";
                secondary.Content = "Stop";
                if (!last.Ours) secondary.Visibility = Visibility.Collapsed;
            }
            else if (mood == Mood.Starting)
            {
                Set(state, installing ? "Installing packages" : "Starting", Busy);
                Set(detail, late ? "This takes longer than usual. " + last.LogLine : last.LogLine ?? "", late ? Warn : Dim);
                primary.Content = "Starting\u2026";
                secondary.Content = "Cancel";
            }
            else if (mood == Mood.Failed)
            {
                Set(state, "E.D.I.T.H. stopped", Bad);
                Set(detail, failure, Plain);
                primary.Content = "Try again";
                secondary.Content = "Open log";
            }
            else
            {
                Set(state, busy ? "Stopping" : "Ready", Busy);
                Set(detail, "", Dim);
                primary.Content = "Launch";
                secondary.Visibility = Visibility.Collapsed;
            }
            TextBlock claude = Find<TextBlock>("ClaudeValue");
            Up(Find<TextBlock>("ServerValue"), last.ServerUp);
            Up(Find<TextBlock>("HudValue"), last.HudUp);
            if (!last.ServerUp) Set(claude, "Checked at launch", Dim);
            else if (last.ClaudeState == "ready") Set(claude, "Signed in, version " + last.ClaudeVersion, Good);
            else if (last.ClaudeState == "cli_missing") Set(claude, "Not installed", Warn);
            else if (last.ClaudeState == "logged_out") Set(claude, "Not signed in", Warn);
            else if (last.ClaudeState == null) Set(claude, "Checking", Dim);
            else Set(claude, "Needs attention", Warn);
            Find<TextBlock>("PinHint").Visibility = last.Pinned ? Visibility.Hidden : Visibility.Visible;
            window.TaskbarItemInfo.ProgressState = mood == Mood.Starting ? TaskbarItemProgressState.Indeterminate
                : mood == Mood.Failed ? TaskbarItemProgressState.Error : TaskbarItemProgressState.None;
            window.TaskbarItemInfo.ProgressValue = mood == Mood.Failed ? 1 : 0;
        }

        void Up(TextBlock value, bool up) { Set(value, up ? "Online" : mood == Mood.Starting ? "Starting" : "Offline", up ? Good : mood == Mood.Starting ? Busy : Dim); }
        static void Set(TextBlock block, string text, Brush brush) { block.Text = text ?? ""; block.Foreground = brush; }
    }
}
