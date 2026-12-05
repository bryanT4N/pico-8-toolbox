# A program for test/hiddenDesktop.test.ts that puts one top-level window on the user's desktop, Default, and waits
# until it is ended, whether or not the window could be made. The window is never shown and never activated: it has no
# WS_VISIBLE and nothing calls ShowWindow or SetForegroundWindow on it; WS_EX_NOACTIVATE keeps the system from bringing
# it to the foreground, and WS_EX_TOOLWINDOW keeps it out of the taskbar and of Alt+Tab. The helper's window check
# counts windows whether shown or not. Its thread pumps messages, so that a program that sends a message to every
# top-level window does not wait on it.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class FakeWindow {
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr OpenDesktopW(string name, uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr desk);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateWindowExW(uint exStyle, string cls, string name, uint style, int x, int y, int width,
    int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
  [StructLayout(LayoutKind.Sequential)]
  struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }
  [DllImport("user32.dll")] static extern int GetMessageW(out MSG msg, IntPtr hwnd, uint min, uint max);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref MSG msg);

  const uint DESKTOP_CREATEWINDOW = 0x0002;
  const uint WS_POPUP = 0x80000000;
  const uint WS_EX_TOOLWINDOW = 0x00000080, WS_EX_NOACTIVATE = 0x08000000;

  static readonly Stream output = Console.OpenStandardOutput();

  static void Say(string line) {
    byte[] bytes = Encoding.ASCII.GetBytes(line + "\n");
    output.Write(bytes, 0, bytes.Length);
    output.Flush();
  }

  public static void Run() {
    new Thread(Window).Start();
    Thread.Sleep(Timeout.Infinite);
  }

  // A thread can move to another desktop only while it has no window (SetThreadDesktop), so the window is made on a
  // thread of its own.
  static void Window() {
    IntPtr desk = OpenDesktopW("Default", 0, false, DESKTOP_CREATEWINDOW);
    if (desk == IntPtr.Zero || !SetThreadDesktop(desk)) {
      Say("INFO: no desktop, error " + Marshal.GetLastWin32Error());
      return;
    }
    // The line goes out before the window is made, since the helper may end the program as soon as the window is
    // there.
    Say("INFO: window");
    IntPtr window = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, "STATIC", "fake-window", WS_POPUP, 0, 0, 0, 0,
      IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
    if (window == IntPtr.Zero) {
      Say("INFO: no window, error " + Marshal.GetLastWin32Error());
      return;
    }
    MSG msg;
    while (GetMessageW(out msg, IntPtr.Zero, 0, 0) > 0) DispatchMessageW(ref msg);
  }
}
'@
[FakeWindow]::Run()
