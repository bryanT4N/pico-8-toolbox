# Starts a program on a desktop of its own, which Windows never shows, for the player of PICO-8 Toolbox (Call 7).
# Node starts it as
#   powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File hidden-desktop.ps1
# and writes one line of JSON in UTF-8 to its input: {"program":...,"args":[...],"cwd":...}. It prints, in UTF-8:
#   PLAYER started <pid> <desktop>, then every line of the program, then PLAYER exited <code>;
#   PLAYER failed <reason>, and exits 2, where it cannot start the program on the desktop;
#   PLAYER window, and exits 4, where the program has a top-level window on the helper's own desktop, the user's,
#   shown or not, after ending it.
# The program ends when the helper's input closes, and with the helper, whichever comes first.
$ErrorActionPreference = 'Stop'
try {
  Add-Type -ReferencedAssemblies System.Web.Extensions -TypeDefinition @'
using System;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

namespace Pico8Toolbox {
  public class Spec { public string program; public string[] args; public string cwd; }

  // The handle of a process is signalled when it ends, so its end can be waited for together with the input's close.
  class ProcessExit : WaitHandle {
    public ProcessExit(IntPtr process) { SafeWaitHandle = new SafeWaitHandle(process, false); }
  }

  public static class HiddenDesktop {
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr devmode, uint flags, uint access, IntPtr sa);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desk);
    [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool GetUserObjectInformationW(IntPtr obj, int index, StringBuilder info, int length, out int needed);
    delegate bool EnumProc(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr param);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO {
      public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
      public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
      public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags,
      IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size,
      IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern uint SetErrorMode(uint mode);
    [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
      public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
      public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
      public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS {
      public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount,
        OtherTransferCount;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
      public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo;
      public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateJobObjectW(IntPtr sa, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info,
      int length);
    [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr job, uint code);

    const uint SEM_FAILCRITICALERRORS = 0x0001, SEM_NOGPFAULTERRORBOX = 0x0002, SEM_NOOPENFILEERRORBOX = 0x8000;
    const uint GENERIC_ALL = 0x10000000;
    const int UOI_NAME = 2;
    const int JobObjectExtendedLimitInformation = 9;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    const int PROC_THREAD_ATTRIBUTE_HANDLE_LIST = 0x20002, PROC_THREAD_ATTRIBUTE_JOB_LIST = 0x2000D;
    const uint EXTENDED_STARTUPINFO_PRESENT = 0x80000, CREATE_NO_WINDOW = 0x08000000;
    const int STARTF_USESTDHANDLES = 0x100, STARTF_FORCEOFFFEEDBACK = 0x80;
    const uint INFINITE = 0xFFFFFFFF;
    const int WINDOW_CHECK_MS = 250, RELAY_WAIT_MS = 5000;

    static readonly object sayLock = new object();
    static Stream output;

    // PowerShell would encode its own output by the console's code page ([Console]::OutputEncoding), so the lines go
    // out as UTF-8 bytes, one whole line at a time, since the relay of the program and the helper itself both print.
    static void Say(string line) {
      byte[] bytes = Encoding.UTF8.GetBytes(line + "\n");
      lock (sayLock) { output.Write(bytes, 0, bytes.Length); output.Flush(); }
    }

    static int Fail(string reason) {
      Say("PLAYER failed " + reason);
      return 2;
    }

    static string Error(string call) {
      return call + " error " + Marshal.GetLastWin32Error();
    }

    public static int Run() {
      output = Console.OpenStandardOutput();
      Stream input;
      IntPtr job, desk;
      string name;
      AnonymousPipeServerStream pipe;
      PROCESS_INFORMATION pi;
      // Every failure before the start, an exception included, is told as PLAYER failed with its reason on one line,
      // since the launcher can name no reason for a helper that only exits.
      try {
        input = Console.OpenStandardInput();
        Spec spec = ReadSpec(input);
        if (spec == null) return Fail("input");
        // The program inherits the error mode, so that a crash opens no dialog on a desktop nobody sees (hidden.cs).
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);

        // The system ends every process of the job when the job's last handle closes, which is the helper's own
        // whenever the helper ends, however it ends (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE).
        job = CreateJobObjectW(IntPtr.Zero, null);
        if (job == IntPtr.Zero) return Fail(Error("CreateJobObject"));
        var limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref limits, Marshal.SizeOf(limits)))
          return Fail(Error("SetInformationJobObject"));

        var station = new StringBuilder(256);
        int needed;
        if (!GetUserObjectInformationW(GetProcessWindowStation(), UOI_NAME, station, station.Capacity * 2, out needed))
          return Fail(Error("GetUserObjectInformation"));
        name = "pico-8-toolbox-" + GetCurrentProcessId();
        desk = CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, GENERIC_ALL, IntPtr.Zero);
        if (desk == IntPtr.Zero) return Fail(Error("CreateDesktop"));

        pipe = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);
        string failure = Start(spec, station + "\\" + name, job, pipe.ClientSafePipeHandle.DangerousGetHandle(), out pi);
        pipe.DisposeLocalCopyOfClientHandle();
        if (failure != null) return Fail(failure);
      } catch (Exception e) {
        return Fail(e.Message.Replace('\r', ' ').Replace('\n', ' '));
      }
      CloseHandle(pi.hThread);
      uint pid = (uint)pi.dwProcessId;
      Say("PLAYER started " + pid + " " + name);

      var reader = new Thread(() => Relay(pipe));
      reader.IsBackground = true;
      reader.Start();
      var inputClosed = new ManualResetEvent(false);
      var watcher = new Thread(() => { Drain(input); inputClosed.Set(); });
      watcher.IsBackground = true;
      watcher.Start();

      var ends = new WaitHandle[] { new ProcessExit(pi.hProcess), inputClosed };
      bool window = false;
      for (;;) {
        int ended = WaitHandle.WaitAny(ends, WINDOW_CHECK_MS);
        if (ended == 0) break;
        if (ended == 1) { TerminateJobObject(job, 1); break; }
        if (HasWindow(pid)) { window = true; TerminateJobObject(job, 1); break; }
      }
      WaitForSingleObject(pi.hProcess, INFINITE);
      uint code;
      GetExitCodeProcess(pi.hProcess, out code);
      // Closing the job also ends whatever the program left running, which could hold its output pipe open. A process
      // outside the job could still hold a copy of the pipe's end, so the wait for the relay is bounded, as in
      // hidden.cs, and the helper exits once its program has.
      CloseHandle(job);
      reader.Join(RELAY_WAIT_MS);
      CloseHandle(pi.hProcess);
      CloseDesktop(desk);
      if (window) {
        Say("PLAYER window");
        return 4;
      }
      Say("PLAYER exited " + code);
      return 0;
    }

    // The first line of the input, as UTF-8 bytes: PowerShell would decode its own input by the console's code page
    // ([Console]::InputEncoding).
    static Spec ReadSpec(Stream input) {
      var line = new MemoryStream();
      var b = new byte[1];
      for (;;) {
        if (input.Read(b, 0, 1) == 0) return null;
        if (b[0] == (byte)'\n') break;
        line.WriteByte(b[0]);
      }
      try {
        Spec spec = new JavaScriptSerializer().Deserialize<Spec>(new UTF8Encoding(false, true).GetString(line.ToArray()));
        bool whole = spec != null && spec.program != null && spec.args != null && spec.cwd != null
          && Array.IndexOf(spec.args, null) < 0;
        return whole ? spec : null;
      } catch (Exception) {
        return null;
      }
    }

    // The program is created inside the job, so that there is no moment in which the helper could end and leave it
    // outside, and it inherits its output pipe and no other handle, such as the helper's pipes from Node
    // (PROC_THREAD_ATTRIBUTE_JOB_LIST, PROC_THREAD_ATTRIBUTE_HANDLE_LIST). It runs on the hidden desktop with no
    // console window (hidden.cs). Returns why it could not start, or null.
    static string Start(Spec spec, string desktop, IntPtr job, IntPtr pipeEnd, out PROCESS_INFORMATION pi) {
      pi = new PROCESS_INFORMATION();
      IntPtr size = IntPtr.Zero;
      InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref size);
      IntPtr list = Marshal.AllocHGlobal(size);
      IntPtr handles = Marshal.AllocHGlobal(IntPtr.Size);
      IntPtr jobs = Marshal.AllocHGlobal(IntPtr.Size);
      bool listMade = false;
      try {
        if (!InitializeProcThreadAttributeList(list, 2, 0, ref size)) return Error("InitializeProcThreadAttributeList");
        listMade = true;
        Marshal.WriteIntPtr(handles, pipeEnd);
        Marshal.WriteIntPtr(jobs, job);
        if (!UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles, (IntPtr)IntPtr.Size,
            IntPtr.Zero, IntPtr.Zero)) return Error("UpdateProcThreadAttribute");
        if (!UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_JOB_LIST, jobs, (IntPtr)IntPtr.Size,
            IntPtr.Zero, IntPtr.Zero)) return Error("UpdateProcThreadAttribute");
        var si = new STARTUPINFOEX();
        si.StartupInfo.cb = Marshal.SizeOf(si);
        si.StartupInfo.lpDesktop = desktop;
        // A GUI program such as PICO-8 gets the feedback cursor while it starts unless a feedback flag is given, and
        // STARTF_FORCEOFFFEEDBACK forces it off (STARTUPINFO, dwFlags and Remarks), so the start never changes the
        // cursor on the user's desktop, whichever desktop the program is on.
        si.StartupInfo.dwFlags = STARTF_USESTDHANDLES | STARTF_FORCEOFFFEEDBACK;
        si.StartupInfo.hStdOutput = si.StartupInfo.hStdError = pipeEnd;
        si.lpAttributeList = list;
        if (!CreateProcessW(spec.program, CommandLine(spec), IntPtr.Zero, IntPtr.Zero, true,
            EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW, IntPtr.Zero, spec.cwd, ref si, out pi))
          return Error("CreateProcess");
        return null;
      } finally {
        if (listMade) DeleteProcThreadAttributeList(list);
        Marshal.FreeHGlobal(list);
        Marshal.FreeHGlobal(handles);
        Marshal.FreeHGlobal(jobs);
      }
    }

    // The quoting that CommandLineToArgvW and the C runtime read back: backslashes are literal except before a quote,
    // so those before an escaped quote and those before the closing quote are doubled. The program's own path is read
    // up to the next quote, which a path cannot hold.
    static StringBuilder CommandLine(Spec spec) {
      var line = new StringBuilder();
      line.Append('"').Append(spec.program).Append('"');
      foreach (string arg in spec.args) {
        line.Append(" \"");
        int backslashes = 0;
        foreach (char c in arg) {
          if (c == '\\') { backslashes++; continue; }
          line.Append('\\', c == '"' ? 2 * backslashes + 1 : backslashes);
          backslashes = 0;
          line.Append(c);
        }
        line.Append('\\', 2 * backslashes).Append('"');
      }
      return line;
    }

    // A window of the program among the top-level windows of the helper's own desktop, the user's (hidden.cs, Count),
    // shown or not: EnumWindows passes hidden windows too, which its documentation does not say but
    // test/hiddenDesktop.test.ts shows with a window that is never shown.
    static bool HasWindow(uint pid) {
      bool found = false;
      EnumProc f = (h, p) => {
        uint owner;
        GetWindowThreadProcessId(h, out owner);
        if (owner == pid) found = true;
        return !found;
      };
      EnumWindows(f, IntPtr.Zero);
      GC.KeepAlive(f);
      return found;
    }

    static void Relay(Stream pipe) {
      try {
        using (var lines = new StreamReader(pipe, new UTF8Encoding(false), false)) {
          string line;
          while ((line = lines.ReadLine()) != null) Say(line);
        }
      } catch (IOException) {
      }
    }

    static void Drain(Stream input) {
      var buffer = new byte[256];
      try {
        while (input.Read(buffer, 0, buffer.Length) > 0) { }
      } catch (IOException) {
      }
    }
  }
}
'@
} catch {
  Write-Output 'PLAYER failed add-type'
  exit 2
}
exit ([Pico8Toolbox.HiddenDesktop]::Run())
