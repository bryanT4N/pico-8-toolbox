# A program for test/hiddenDesktop.test.ts that puts one top-level window on the user's desktop, Default, and waits to
# be ended. The window is never shown and never activated: it has no WS_VISIBLE and nothing calls ShowWindow or
# SetForegroundWindow on it. WS_EX_NOACTIVATE keeps the system from bringing it to the foreground, and
# WS_EX_TOOLWINDOW keeps it off the taskbar and out of Alt+Tab (Extended Window Styles). The helper's window check finds
# it although it is never shown; EnumWindows does not say that it passes hidden windows, and the test shows it. The
# window's thread pumps messages, since a message sent to every top-level window, invisible ones included, waits until
# each window procedure has processed it (SendMessage, HWND_BROADCAST).
#
# Like the other fakes, which end after 60 s, it ends by itself, here 15 s after its window thread starts, whether or
# not the window could be made, and destroys a window it made first: were the program ever outside the helper's job,
# nothing else would end it, and this is the one fake that puts something on the user's desktop. The 15 s start just
# before INFO: window, and the test waits at most 3 s after it hears that line for the helper to end the fake, so the
# fake's own end could pass for the helper's only if the line reached the test more than 12 s late.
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
  [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr window);
  [StructLayout(LayoutKind.Sequential)]
  struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }
  [DllImport("user32.dll")] static extern int GetMessageW(out MSG msg, IntPtr hwnd, uint min, uint max);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref MSG msg);
  [DllImport("user32.dll")] static extern bool PostThreadMessageW(uint thread, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

  const uint DESKTOP_CREATEWINDOW = 0x0002;
  const uint WS_POPUP = 0x80000000;
  const uint WS_EX_TOOLWINDOW = 0x00000080, WS_EX_NOACTIVATE = 0x08000000;
  const uint WM_QUIT = 0x0012;
  const int LIFETIME_MS = 15000;

  static readonly Stream output = Console.OpenStandardOutput();
  static volatile uint windowThread;

  static void Say(string line) {
    byte[] bytes = Encoding.ASCII.GetBytes(line + "\n");
    output.Write(bytes, 0, bytes.Length);
    output.Flush();
  }

  public static void Run() {
    var thread = new Thread(Window);
    thread.IsBackground = true;
    thread.Start();
    Thread.Sleep(LIFETIME_MS);
    PostThreadMessageW(windowThread, WM_QUIT, IntPtr.Zero, IntPtr.Zero);
    thread.Join(1000);
  }

  // A thread can move to another desktop only while it has no window (SetThreadDesktop), so the window is made on a
  // thread of its own.
  static void Window() {
    windowThread = GetCurrentThreadId();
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
    DestroyWindow(window);
  }
}
'@
[FakeWindow]::Run()
