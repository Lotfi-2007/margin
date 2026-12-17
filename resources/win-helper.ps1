# Margin's Windows helper. Speaks JSON lines on stdin/stdout.
# Requests:  {"id":1,"cmd":"foreground","args":{}}
# Replies:   {"id":1,"ok":true,"result":...}  or  {"id":1,"ok":false,"error":"..."}
# Events:    {"event":"key","vk":162,"down":true}
#            {"event":"hands"}   the user moved the mouse or typed (only while "hands" is on; Margin's own input never counts)
# Coordinates are physical pixels (the process is per-monitor DPI aware).
$ErrorActionPreference = 'Stop'

$code = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Web.Script.Serialization;

namespace MarginHelper {
  public static class Program {
    static readonly object OutLock = new object();
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern short VkKeyScan(char c);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint msg, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, int sw, int sh, uint rop);
    [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BITMAPINFOHEADER bi, uint usage, out IntPtr bits, IntPtr sec, uint off);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int l; public int t; public int r; public int b; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int x; public int y; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint message; public IntPtr w; public IntPtr l; public uint time; public POINT pt; }
    [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KBDLLHOOKSTRUCT { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct BITMAPINFOHEADER { public uint size; public int w; public int h; public ushort planes; public ushort bits; public uint comp; public uint image; public int xp; public int yp; public uint used; public uint imp; }

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2, KEYEVENTF_UNICODE = 0x4;
    const uint MOUSE_LEFTDOWN = 0x2, MOUSE_LEFTUP = 0x4, MOUSE_RIGHTDOWN = 0x8, MOUSE_RIGHTUP = 0x10, MOUSE_WHEEL = 0x800;

    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

    static void Write(string line) {
      lock (OutLock) { Console.Out.Write(line + "\n"); Console.Out.Flush(); }
    }

    public static void Run() {
      try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
      Console.InputEncoding = new UTF8Encoding(false);
      Console.OutputEncoding = new UTF8Encoding(false);
      var poll = new Thread(PollKeys); poll.IsBackground = true; poll.Start();
      string line;
      while ((line = Console.In.ReadLine()) != null) {
        string captured = line;
        ThreadPool.QueueUserWorkItem(delegate { Handle(captured); });
      }
    }

    static void PollKeys() {
      bool[] state = new bool[256];
      while (true) {
        for (int vk = 1; vk < 255; vk++) {
          if (vk == 3 || vk == 7 || (vk >= 0x10 && vk <= 0x12)) continue;
          bool down = (GetAsyncKeyState(vk) & 0x8000) != 0;
          if (down != state[vk]) {
            state[vk] = down;
            Write("{\"event\":\"key\",\"vk\":" + vk + ",\"down\":" + (down ? "true" : "false") + "}");
          }
        }
        Thread.Sleep(15);
      }
    }

    static void Handle(string line) {
      object id = null;
      try {
        var req = Json.Deserialize<Dictionary<string, object>>(line);
        id = req["id"];
        string cmd = (string)req["cmd"];
        var args = req.ContainsKey("args") && req["args"] is Dictionary<string, object>
          ? (Dictionary<string, object>)req["args"] : new Dictionary<string, object>();
        object result = Dispatch(cmd, args);
        var reply = new Dictionary<string, object>();
        reply["id"] = id; reply["ok"] = true; reply["result"] = result;
        Write(Json.Serialize(reply));
      } catch (Exception e) {
        var reply = new Dictionary<string, object>();
        reply["id"] = id; reply["ok"] = false; reply["error"] = e.Message;
        Write(Json.Serialize(reply));
      }
    }

    static int Int(Dictionary<string, object> a, string k) { return Convert.ToInt32(a[k]); }
    static string Str(Dictionary<string, object> a, string k) { return a.ContainsKey(k) && a[k] != null ? a[k].ToString() : ""; }

    static object Dispatch(string cmd, Dictionary<string, object> a) {
      switch (cmd) {
        case "ping": return "pong";
        case "foreground": return Foreground();
        case "activate": return Activate(a);
        case "windows": return Windows();
        case "window": return WindowState(a);
        case "settle": return Settle(a);
        case "hands": Hands(a.ContainsKey("on") && Convert.ToBoolean(a["on"])); return true;
        case "uia": return Uia(a.ContainsKey("max") ? Int(a, "max") : 150);
        case "focusedIsPassword": return FocusedIsPassword();
        case "mouse": Mouse(a); return true;
        case "type": TypeText(Str(a, "text")); return true;
        case "keys": PressCombo(Str(a, "combo")); return true;
        default: throw new Exception("unknown command " + cmd);
      }
    }

    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);

    /// Maximizes, minimizes or restores a window. True only once Windows shows that it happened.
    static object WindowState(Dictionary<string, object> a) {
      long v;
      if (!long.TryParse(Str(a, "hwnd"), out v) || v == 0) return false;
      IntPtr h = new IntPtr(v);
      if (!IsWindow(h)) return false;
      string action = Str(a, "action");
      bool wasSmall = IsIconic(h);
      ShowWindowAsync(h, action == "maximize" ? 3 : action == "minimize" ? 6 : 9);
      for (int i = 0; i < 20; i++) {
        if (action == "maximize" ? IsZoomed(h) && !IsIconic(h) : action == "minimize" ? IsIconic(h) : !IsIconic(h) && (wasSmall || !IsZoomed(h))) return true;
        Thread.Sleep(40);
      }
      return false;
    }

    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc fn, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);

    /// The windows the user sees in Alt+Tab, front to back.
    static object Windows() {
      var list = new List<object>();
      EnumWindows(delegate(IntPtr h, IntPtr l) {
        if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
        if ((GetWindowLong(h, -20) & 0x80) != 0) return true;
        int cloaked = 0;
        DwmGetWindowAttribute(h, 14, out cloaked, 4);
        if (cloaked != 0) return true;
        var sb = new StringBuilder(256);
        GetWindowText(h, sb, 256);
        if (sb.Length == 0 || sb.ToString() == "Program Manager") return true;
        uint pid; GetWindowThreadProcessId(h, out pid);
        string proc = "";
        try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
        var d = new Dictionary<string, object>();
        d["hwnd"] = h.ToInt64().ToString(); d["title"] = sb.ToString(); d["process"] = proc;
        list.Add(d);
        return list.Count < 24;
      }, IntPtr.Zero);
      return list;
    }

    static object Foreground() {
      IntPtr h = GetForegroundWindow();
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, 512);
      uint pid; GetWindowThreadProcessId(h, out pid);
      string proc = "";
      try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
      var r = new Dictionary<string, object>();
      r["title"] = sb.ToString(); r["process"] = proc; r["pid"] = (int)pid; r["hwnd"] = h.ToInt64().ToString();
      return r;
    }

    // Gives the keyboard back to a window (the app the user was in before Margin's menu took the focus). Windows only
    // lets the foreground thread hand the focus on, so this borrows the input queue of whoever holds it now.
    static object Activate(Dictionary<string, object> a) {
      long v;
      if (!long.TryParse(Str(a, "hwnd"), out v) || v == 0) return false;
      IntPtr h = new IntPtr(v);
      if (!IsWindow(h)) return false;
      if (IsIconic(h)) {
        if (!a.ContainsKey("restore")) return false;
        ShowWindow(h, 9);
      }
      IntPtr cur = GetForegroundWindow();
      if (cur == h) return true;
      uint pid;
      uint curThread = cur == IntPtr.Zero ? 0 : GetWindowThreadProcessId(cur, out pid);
      uint me = GetCurrentThreadId();
      bool attached = curThread != 0 && curThread != me && AttachThreadInput(me, curThread, true);
      bool ok = SetForegroundWindow(h);
      if (attached) AttachThreadInput(me, curThread, false);
      if (!ok) {
        // Windows' foreground lock: a tap of Alt counts as fresh input, after which the switch is allowed.
        keybd_event(0x12, 0, 0x1, UIntPtr.Zero);
        keybd_event(0x12, 0, 0x1 | 0x2, UIntPtr.Zero);
        ok = SetForegroundWindow(h);
      }
      return ok;
    }

    // ---- Waiting for the screen to stop changing after an action, instead of for a fixed time.

    const int GW = 96, GH = 54;
    static string movingKey = ""; static byte[] movingMap = new byte[GW * GH]; static int movingAt = 0;

    /// A tiny copy of a region of the screen, good enough to see whether anything moves.
    static byte[] Glance(int x, int y, int w, int h) {
      IntPtr screen = GetDC(IntPtr.Zero), mem = CreateCompatibleDC(screen), bits;
      var bi = new BITMAPINFOHEADER(); bi.size = 40; bi.w = GW; bi.h = -GH; bi.planes = 1; bi.bits = 32;
      IntPtr bmp = CreateDIBSection(screen, ref bi, 0, out bits, IntPtr.Zero, 0);
      IntPtr old = SelectObject(mem, bmp);
      var px = new byte[GW * GH * 4];
      try {
        SetStretchBltMode(mem, 3);
        StretchBlt(mem, 0, 0, GW, GH, screen, x, y, w, h, 0x00CC0020);
        Marshal.Copy(bits, px, 0, px.Length);
      } finally { SelectObject(mem, old); DeleteObject(bmp); DeleteDC(mem); ReleaseDC(IntPtr.Zero, screen); }
      return px;
    }

    /// Share of the picture that changed and is not simply something that never stops moving (a video, a spinner).
    static double Changed(byte[] a, byte[] b, byte[] moving) {
      int n = 0;
      for (int i = 0; i < a.Length; i += 4) {
        int p = i / 4;
        if (Math.Abs(a[i] - b[i]) + Math.Abs(a[i + 1] - b[i + 1]) + Math.Abs(a[i + 2] - b[i + 2]) > 36) {
          if (moving[p] < 60) moving[p] += 4;
          if (moving[p] < 9) n++;
        } else if (moving[p] > 0) moving[p]--;
      }
      return n / (double)(GW * GH);
    }

    static object Settle(Dictionary<string, object> a) {
      int x = Int(a, "x"), y = Int(a, "y"), w = Int(a, "w"), h = Int(a, "h");
      // Only the window being worked in matters: a video playing beside it must not hold things up.
      RECT r;
      if (GetWindowRect(GetForegroundWindow(), out r)) {
        int l = Math.Max(x, r.l), t = Math.Max(y, r.t), rr = Math.Min(x + w, r.r), bb = Math.Min(y + h, r.b);
        if (rr - l > 60 && bb - t > 60) { x = l; y = t; w = rr - l; h = bb - t; }
      }
      int max = a.ContainsKey("max") ? Int(a, "max") : 2000;
      var sw = Stopwatch.StartNew();
      Thread.Sleep(40);
      var last = Glance(x, y, w, h);
      // What never stops moving is remembered from one wait to the next.
      string key = x + "," + y + "," + w + "," + h;
      byte[] moving;
      lock (HandsLock) {
        if (key != movingKey || Math.Abs(Environment.TickCount - movingAt) > 15000) { movingMap = new byte[GW * GH]; movingKey = key; }
        movingAt = Environment.TickCount;
        moving = movingMap;
      }
      int quiet = 0;
      while (sw.ElapsedMilliseconds < max) {
        Thread.Sleep(45);
        var now = Glance(x, y, w, h);
        // A blinking caret or a small spinner is not worth waiting for.
        quiet = Changed(last, now, moving) < 0.006 ? quiet + 1 : 0;
        last = now;
        if (quiet >= 2) break;
      }
      var res = new Dictionary<string, object>();
      res["ms"] = (int)sw.ElapsedMilliseconds; res["hwnd"] = GetForegroundWindow().ToInt64().ToString();
      return res;
    }

    // ---- Noticing the user's own hands while Margin drives. Windows marks injected input, so Margin's own clicks and
    // keys don't count. The hooks are in place only while a live task uses the mouse or keyboard.

    static readonly object HandsLock = new object();
    static uint handsThread = 0;
    static HookProc mouseProc, keyProc;
    static long handsAt = 0;
    static int moveX, moveY; static long moveAt = 0;

    static void SawHands() {
      long now = Environment.TickCount & 0x7fffffff;
      if (Math.Abs(now - handsAt) < 150) return;
      handsAt = now;
      ThreadPool.QueueUserWorkItem(delegate { Write("{\"event\":\"hands\"}"); });
    }

    static void Hands(bool on) {
      lock (HandsLock) {
        if (!on) {
          if (handsThread != 0) PostThreadMessage(handsThread, 0x12, IntPtr.Zero, IntPtr.Zero);
          handsThread = 0;
          return;
        }
        if (handsThread != 0) return;
        var ready = new ManualResetEvent(false);
        var t = new Thread(delegate() {
          handsThread = GetCurrentThreadId();
          IntPtr mod = GetModuleHandle(null);
          mouseProc = delegate(int code, IntPtr w, IntPtr l) {
            if (code >= 0) {
              var m = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(MSLLHOOKSTRUCT));
              if ((m.flags & 3) == 0) {
                if (w.ToInt64() != 0x200) SawHands();
                else {
                  // Nudging the desk moves the mouse a little: only a real movement counts.
                  long now = Environment.TickCount & 0x7fffffff;
                  if (Math.Abs(now - moveAt) > 400) { moveX = m.pt.x; moveY = m.pt.y; }
                  moveAt = now;
                  if (Math.Abs(m.pt.x - moveX) + Math.Abs(m.pt.y - moveY) > 24) SawHands();
                }
              }
            }
            return CallNextHookEx(IntPtr.Zero, code, w, l);
          };
          keyProc = delegate(int code, IntPtr w, IntPtr l) {
            if (code >= 0) {
              var k = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(l, typeof(KBDLLHOOKSTRUCT));
              if ((k.flags & 0x10) == 0) SawHands();
            }
            return CallNextHookEx(IntPtr.Zero, code, w, l);
          };
          IntPtr mh = SetWindowsHookEx(14, mouseProc, mod, 0), kh = SetWindowsHookEx(13, keyProc, mod, 0);
          ready.Set();
          MSG msg;
          while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { }
          if (mh != IntPtr.Zero) UnhookWindowsHookEx(mh);
          if (kh != IntPtr.Zero) UnhookWindowsHookEx(kh);
        });
        t.IsBackground = true; t.Priority = ThreadPriority.Highest; t.Start();
        ready.WaitOne(2000);
      }
    }

    static bool FocusedIsPassword() {
      try { var f = AutomationElement.FocusedElement; return f != null && f.Current.IsPassword; } catch { return false; }
    }

    static readonly HashSet<string> Interesting = new HashSet<string> {
      "Button", "Edit", "Hyperlink", "MenuItem", "ListItem", "TabItem", "CheckBox", "RadioButton",
      "ComboBox", "TreeItem", "SplitButton", "Text", "Image", "Slider", "Spinner", "DataItem", "Document", "Header", "HeaderItem"
    };

    /// The buttons, links and fields the user can see in the window in front. Each call brings a whole level of children with
    /// everything needed about them: asking about them one by one takes four times as long in a browser.
    static object Uia(int max) {
      var list = new List<object>();
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) return list;
      var want = new CacheRequest();
      want.TreeScope = TreeScope.Element | TreeScope.Children;
      want.TreeFilter = Automation.ControlViewCondition;
      want.Add(AutomationElement.NameProperty); want.Add(AutomationElement.ControlTypeProperty); want.Add(AutomationElement.BoundingRectangleProperty);
      want.Add(AutomationElement.IsOffscreenProperty); want.Add(AutomationElement.IsEnabledProperty);
      var queue = new Queue<AutomationElement>();
      try { queue.Enqueue(AutomationElement.FromHandle(h)); } catch { return list; }
      int visited = 0, nextId = 1;
      var sw = Stopwatch.StartNew();
      while (queue.Count > 0 && visited < 4000 && list.Count < max && sw.ElapsedMilliseconds < 2500) {
        visited++;
        AutomationElementCollection children;
        try { children = queue.Dequeue().GetUpdatedCache(want).CachedChildren; } catch { continue; }
        foreach (AutomationElement el in children) {
          if (list.Count >= max) break;
          try {
            var c = el.Cached;
            if (c.IsOffscreen) continue;
            string role = c.ControlType.ProgrammaticName.Replace("ControlType.", "");
            string name = (c.Name ?? "").Trim();
            if (name.Length > 80) name = name.Substring(0, 80);
            var r = c.BoundingRectangle;
            bool visible = !r.IsEmpty && r.Width > 2 && r.Height > 2 && !double.IsInfinity(r.X);
            if (visible && c.IsEnabled && Interesting.Contains(role) && (name.Length > 0 || role == "Edit" || role == "Document")) {
              var d = new Dictionary<string, object>();
              d["id"] = nextId++; d["name"] = name; d["role"] = role;
              d["x"] = (int)r.X; d["y"] = (int)r.Y; d["w"] = (int)r.Width; d["h"] = (int)r.Height;
              list.Add(d);
            }
            if (role != "Text" && role != "Image") queue.Enqueue(el);
          } catch { }
        }
      }
      return list;
    }

    static INPUT MouseInput(uint flags, int data) {
      var i = new INPUT(); i.type = INPUT_MOUSE; i.u.mi.dwFlags = flags; i.u.mi.mouseData = (uint)data; return i;
    }

    static void Send(params INPUT[] inputs) { SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))); }

    static void Mouse(Dictionary<string, object> a) {
      string action = Str(a, "action");
      int x = Int(a, "x"), y = Int(a, "y");
      SetCursorPos(x, y);
      Thread.Sleep(30);
      switch (action) {
        case "move": break;
        case "click": Send(MouseInput(MOUSE_LEFTDOWN, 0), MouseInput(MOUSE_LEFTUP, 0)); break;
        case "double":
          Send(MouseInput(MOUSE_LEFTDOWN, 0), MouseInput(MOUSE_LEFTUP, 0));
          Thread.Sleep(60);
          Send(MouseInput(MOUSE_LEFTDOWN, 0), MouseInput(MOUSE_LEFTUP, 0));
          break;
        case "right": Send(MouseInput(MOUSE_RIGHTDOWN, 0), MouseInput(MOUSE_RIGHTUP, 0)); break;
        case "scroll": {
          int dy = a.ContainsKey("dy") ? Int(a, "dy") : 3;
          Send(MouseInput(MOUSE_WHEEL, -dy * 120));
          break;
        }
        case "drag": {
          int x2 = Int(a, "x2"), y2 = Int(a, "y2");
          Send(MouseInput(MOUSE_LEFTDOWN, 0));
          for (int s = 1; s <= 20; s++) {
            SetCursorPos(x + (x2 - x) * s / 20, y + (y2 - y) * s / 20);
            Thread.Sleep(12);
          }
          Send(MouseInput(MOUSE_LEFTUP, 0));
          break;
        }
        default: throw new Exception("unknown mouse action " + action);
      }
    }

    static INPUT Key(ushort vk, ushort scan, uint flags) {
      var i = new INPUT(); i.type = INPUT_KEYBOARD; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i;
    }

    static void TypeText(string text) {
      foreach (char ch in text) {
        if (ch == '\r') continue;
        if (ch == '\n') { Send(Key(0x0D, 0, 0), Key(0x0D, 0, KEYEVENTF_KEYUP)); }
        else if (ch == '\t') { Send(Key(0x09, 0, 0), Key(0x09, 0, KEYEVENTF_KEYUP)); }
        else { Send(Key(0, ch, KEYEVENTF_UNICODE), Key(0, ch, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)); }
        Thread.Sleep(4);
      }
    }

    static readonly Dictionary<string, ushort> Named = new Dictionary<string, ushort> {
      {"ctrl", 0x11}, {"control", 0x11}, {"shift", 0x10}, {"alt", 0x12}, {"win", 0x5B}, {"meta", 0x5B},
      {"enter", 0x0D}, {"return", 0x0D}, {"tab", 0x09}, {"esc", 0x1B}, {"escape", 0x1B}, {"space", 0x20},
      {"backspace", 0x08}, {"delete", 0x2E}, {"del", 0x2E}, {"insert", 0x2D}, {"home", 0x24}, {"end", 0x23},
      {"pageup", 0x21}, {"pagedown", 0x22}, {"up", 0x26}, {"down", 0x28}, {"left", 0x25}, {"right", 0x27},
      {"printscreen", 0x2C}, {"capslock", 0x14},
      {"playpause", 0xB3}, {"nexttrack", 0xB0}, {"prevtrack", 0xB1}, {"stopmedia", 0xB2}, {"volumeup", 0xAF}, {"volumedown", 0xAE}, {"volumemute", 0xAD}
    };
    static readonly HashSet<ushort> Extended = new HashSet<ushort> { 0x2E, 0x2D, 0x24, 0x23, 0x21, 0x22, 0x26, 0x28, 0x25, 0x27, 0x5B, 0xB3, 0xB0, 0xB1, 0xB2, 0xAF, 0xAE, 0xAD };

    static ushort ResolveKey(string k) {
      k = k.Trim().ToLowerInvariant();
      ushort vk;
      if (Named.TryGetValue(k, out vk)) return vk;
      if (k.Length >= 2 && k[0] == 'f') { int n; if (int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 24) return (ushort)(0x70 + n - 1); }
      if (k.Length == 1) { short s = VkKeyScan(k[0]); if (s != -1) return (ushort)(s & 0xFF); }
      throw new Exception("unknown key " + k);
    }

    static void PressCombo(string combo) {
      var keys = new List<ushort>();
      foreach (var part in combo.Split('+')) if (part.Trim().Length > 0) keys.Add(ResolveKey(part));
      if (keys.Count == 0) throw new Exception("empty key combo");
      var down = new List<INPUT>(); var up = new List<INPUT>();
      foreach (var vk in keys) down.Add(Key(vk, 0, Extended.Contains(vk) ? KEYEVENTF_EXTENDEDKEY : 0));
      for (int i = keys.Count - 1; i >= 0; i--) up.Add(Key(keys[i], 0, KEYEVENTF_KEYUP | (Extended.Contains(keys[i]) ? KEYEVENTF_EXTENDEDKEY : 0)));
      Send(down.ToArray());
      Thread.Sleep(30);
      Send(up.ToArray());
    }
  }
}
'@

# Compile once per code version and cache the assembly.
$sha = [System.Security.Cryptography.SHA256]::Create()
$hash = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($code))) -replace '-', '').Substring(0, 16)
$cacheDir = Join-Path $env:LOCALAPPDATA 'Margin'
New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
$dll = Join-Path $cacheDir "win-helper-$hash.dll"
$refs = @('UIAutomationClient', 'UIAutomationTypes', 'System.Web.Extensions', 'WindowsBase')
if (Test-Path $dll) {
  Add-Type -Path $dll
} else {
  Add-Type -TypeDefinition $code -ReferencedAssemblies $refs -OutputAssembly $dll
  Add-Type -Path $dll
}

[MarginHelper.Program]::Run()
