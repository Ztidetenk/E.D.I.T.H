using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

namespace EdithLauncher
{
    /// <summary>Shows windows that belong to other programs: the HUD in the browser, or a launcher that is already open.</summary>
    static class Browser
    {
        delegate bool WindowVisitor(IntPtr window, IntPtr data);
        [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor visitor, IntPtr data);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
        const int Restore = 9;

        /// <summary>Two HUDs would both listen, so go back to one that is already on screen.</summary>
        public static void OpenHud(string url)
        {
            if (Raise(title => title == "E.D.I.T.H." || title.StartsWith("E.D.I.T.H. - ", StringComparison.Ordinal))) return;
            string chrome = FindChrome();
            // Chrome recognises speech on the device. --app leaves out the tabs and the address bar.
            if (chrome != null) Process.Start(new ProcessStartInfo(chrome, "--app=" + url) { UseShellExecute = false });
            else Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }

        public static bool Raise(Predicate<string> matches)
        {
            IntPtr found = IntPtr.Zero;
            EnumWindows((window, data) =>
            {
                if (!IsWindowVisible(window)) return true;
                StringBuilder title = new StringBuilder(256);
                GetWindowText(window, title, title.Capacity);
                if (!matches(title.ToString())) return true;
                found = window;
                return false;
            }, IntPtr.Zero);
            if (found == IntPtr.Zero) return false;
            if (IsIconic(found)) ShowWindow(found, Restore);
            SetForegroundWindow(found);
            return true;
        }

        static string FindChrome()
        {
            foreach (string hive in new[] { "HKEY_CURRENT_USER", "HKEY_LOCAL_MACHINE" })
            {
                string file = Registry.GetValue(hive + "\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe", "", null) as string;
                if (file != null && File.Exists(file.Trim('"'))) return file.Trim('"');
            }
            return null;
        }
    }
}
