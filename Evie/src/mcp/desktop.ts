import { stageDraft, takeDraft } from './drafts.js'
import { runPowerShell } from './powershell.js'

export interface WindowInfo {
  title: string
  processName: string
  pid: number
}

// Get-Process's MainWindowTitle/MainWindowHandle only ever exposes ONE
// window per process — Windows' own heuristic guess at "the main one." That
// silently misses modal dialogs, popups, and secondary windows owned by an
// already-running process — e.g. a native file-picker dialog spawned by
// Notepad never shows up that way at all, even though it's a completely
// real, visible top-level window. EnumWindows (the actual Win32 API for
// "give me every top-level window") is the only correct way to find one of
// those. Shared by every script below that needs to locate a window by
// title so there is exactly one place implementing this.
const WINDOW_ENUM_PREAMBLE = `
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class JarvisWindowEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetWindowTextLength(IntPtr hWnd);

  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  public static List<object[]> GetAllVisibleWindows() {
    var result = new List<object[]>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int length = GetWindowTextLength(hWnd);
      if (length == 0) return true;
      var sb = new StringBuilder(length + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString();
      if (string.IsNullOrEmpty(title)) return true;
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      result.Add(new object[] { hWnd, title, pid });
      return true;
    }, IntPtr.Zero);
    return result;
  }
}
"@

function Get-JarvisVisibleWindows {
  [JarvisWindowEnum]::GetAllVisibleWindows() | ForEach-Object {
    $procName = try { (Get-Process -Id $_[2]).ProcessName } catch { "" }
    [PSCustomObject]@{ handle = $_[0]; title = $_[1]; processName = $procName; pid = $_[2] }
  }
}

function Find-JarvisWindow($TitleSubstring) {
  $match = Get-JarvisVisibleWindows | Where-Object { $_.title -like "*$TitleSubstring*" } | Select-Object -First 1
  if (-not $match) { throw "No window found matching '$TitleSubstring'" }
  return $match
}
`

const LIST_WINDOWS_SCRIPT =
  WINDOW_ENUM_PREAMBLE +
  `
$results = Get-JarvisVisibleWindows | Select-Object title, processName, pid
Write-Output (ConvertTo-JsonArray $results)
`

export async function listWindows(): Promise<WindowInfo[]> {
  return runPowerShell<WindowInfo[]>(LIST_WINDOWS_SCRIPT)
}

// Windows blocks a background process from stealing foreground focus
// outright; tapping Alt first tricks the foreground-lock check into
// allowing SetForegroundWindow to actually work instead of just flashing
// the taskbar icon.
const ACTIVATE_WINDOW_SCRIPT =
  WINDOW_ENUM_PREAMBLE +
  `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisFocus {
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@

$match = Find-JarvisWindow $env:JARVIS_TITLE

[JarvisFocus]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
[JarvisFocus]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)

[JarvisFocus]::ShowWindow($match.handle, 9) | Out-Null
[JarvisFocus]::SetForegroundWindow($match.handle) | Out-Null

[PSCustomObject]@{ title = $match.title; processName = $match.processName; pid = $match.pid } | ConvertTo-Json
`

export async function activateWindow(titleSubstring: string): Promise<WindowInfo> {
  return runPowerShell<WindowInfo>(ACTIVATE_WINDOW_SCRIPT, { JARVIS_TITLE: titleSubstring })
}

export interface UiElement {
  name: string
  automationId: string
  controlType: string
  isEnabled: boolean
  boundingRect: { x: number; y: number; width: number; height: number }
  depth: number
}

// Walks the UI Automation tree for a window's controls — this is what lets
// Claude "see" what's clickable/settable without a screenshot. Capped on
// both depth and total element count so a deeply nested app (Teams) can't
// return an unusably huge tree.
const READ_UI_TREE_SCRIPT =
  WINDOW_ENUM_PREAMBLE +
  `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$match = Find-JarvisWindow $env:JARVIS_TITLE

$windowRoot = [System.Windows.Automation.AutomationElement]::FromHandle($match.handle)
$root = $windowRoot

# Optionally scope the walk to a specific descendant (by automationId or
# name) instead of the whole window — necessary for Chromium/WebView2-based
# apps (Teams, Cursor) whose actual content lives many levels deep inside a
# single "Web content" branch; walking the whole window to reach it wastes
# time on irrelevant siblings and can be slow.
if ($env:JARVIS_START_AT) {
  try {
    $idCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, $env:JARVIS_START_AT)
    $scoped = $windowRoot.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $idCondition)
    if (-not $scoped) {
      $nameCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $env:JARVIS_START_AT)
      $scoped = $windowRoot.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)
    }
  } catch {
    throw "Timed out searching for starting element '$env:JARVIS_START_AT' in '$env:JARVIS_TITLE'"
  }
  if (-not $scoped) { throw "No element found matching startAt '$env:JARVIS_START_AT' in '$env:JARVIS_TITLE'" }
  $root = $scoped
}

$maxDepth = [int]$env:JARVIS_MAX_DEPTH
$maxElements = 500
$script:count = 0

# Off-screen/hidden elements (e.g. not-yet-shown teaching tips) report a
# bounding rect of Infinity, which JSON has no literal for — ConvertTo-Json
# would emit the bare token "Infinity" and break JSON.parse on the Node side.
function Get-SafeNum($val) {
  if ([double]::IsInfinity($val) -or [double]::IsNaN($val)) { return 0 }
  return $val
}

function Walk-Tree($element, $depth) {
  $results = @()
  if ($depth -gt $maxDepth -or $script:count -ge $maxElements) { return $results }

  # Chromium/WebView2-based apps (Teams, Cursor) proxy their accessibility
  # tree through the renderer process — a single slow or stuck node can throw
  # a COM timeout. Catching per-node means one bad branch just gets pruned
  # instead of failing the entire tree read.
  try {
    $current = $element.Current
    $rect = $current.BoundingRectangle
    $results += [PSCustomObject]@{
      name = $current.Name
      automationId = $current.AutomationId
      controlType = $current.ControlType.ProgrammaticName
      isEnabled = $current.IsEnabled
      boundingRect = @{
        x = Get-SafeNum $rect.X
        y = Get-SafeNum $rect.Y
        width = Get-SafeNum $rect.Width
        height = Get-SafeNum $rect.Height
      }
      depth = $depth
    }
    $script:count++
  } catch {
    return $results
  }

  try {
    # ControlView (vs. the raw/full tree) skips purely decorative/layout
    # elements — both faster to enumerate and more useful, since it's
    # roughly "what a screen reader would show."
    $children = $element.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Automation]::ControlViewCondition)
  } catch {
    return $results
  }

  foreach ($child in $children) {
    if ($script:count -ge $maxElements) { break }
    $results += Walk-Tree $child ($depth + 1)
  }
  return $results
}

$tree = Walk-Tree $root 0
Write-Output (ConvertTo-JsonArray $tree 6)
`

export async function readUiTree(titleSubstring: string, maxDepth = 4, startAt?: string): Promise<UiElement[]> {
  return runPowerShell<UiElement[]>(READ_UI_TREE_SCRIPT, {
    JARVIS_TITLE: titleSubstring,
    JARVIS_MAX_DEPTH: String(maxDepth),
    JARVIS_START_AT: startAt ?? ''
  })
}

// Shared by invoke/setText/readText — finds a control by automationId first,
// falling back to matching on its display name if no automationId matches.
const FIND_CONTROL_PREAMBLE =
  WINDOW_ENUM_PREAMBLE +
  `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$match = Find-JarvisWindow $env:JARVIS_TITLE
$root = [System.Windows.Automation.AutomationElement]::FromHandle($match.handle)

try {
  # Name is tried FIRST, automationId as fallback — the reverse of what you'd
  # expect. Classic Win32 common dialogs (file pickers, etc.) reuse small
  # integer automationIds across completely unrelated controls (e.g. both a
  # "Cancel" button AND an unrelated list item can be automationId "2" in
  # the same window), so an ID-first search can silently grab the wrong
  # element. Names like "Cancel"/"Open"/"File name:" are unambiguous for
  # exactly the controls you'd actually want to target, so they win first;
  # automationId remains the fallback for elements with no useful name
  # (e.g. modern apps' ribbon buttons, which usually have real unique IDs).
  $nameCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $env:JARVIS_TARGET)
  $target = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)
  if (-not $target) {
    $idCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, $env:JARVIS_TARGET)
    $target = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $idCondition)
  }
} catch {
  throw "Timed out searching for '$env:JARVIS_TARGET' in '$env:JARVIS_TITLE' — this app's accessibility tree may be slow (common for Chromium/WebView2-based apps); try desktop_read_ui_tree at a shallow depth first to confirm the control exists."
}
if (-not $target) { throw "No control found matching '$env:JARVIS_TARGET' in '$env:JARVIS_TITLE'" }
`

// Shared by the invoke/setText fallbacks below — legacy Win32 common
// dialogs (the native file picker, etc.) commonly expose their controls as
// generic Panes with no InvokePattern/ValuePattern at all (confirmed live:
// this runtime's UIAutomationClient.dll doesn't even carry a usable
// LegacyIAccessiblePattern type to fall back to). What we do still have is
// an accurate BoundingRectangle from UI Automation itself — not a guessed
// screenshot coordinate — so clicking its exact center is a reliable
// physical fallback for these specific controls.
const MOUSE_CLICK_HELPER = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisElementClick {
  [DllImport("user32.dll")]
  public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
}
"@
function Invoke-JarvisElementClick($element) {
  $rect = $element.Current.BoundingRectangle
  $cx = [int]($rect.X + $rect.Width / 2)
  $cy = [int]($rect.Y + $rect.Height / 2)
  [JarvisElementClick]::SetCursorPos($cx, $cy) | Out-Null
  Start-Sleep -Milliseconds 50
  [JarvisElementClick]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  [JarvisElementClick]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 50
}
`

// The real preferred fallback, tried BEFORE any physical click/keystroke
// simulation: a legacy Win32 control that lacks InvokePattern/ValuePattern
// almost always still has a real native HWND (AutomationElement exposes it
// as NativeWindowHandle when one exists — confirmed live against a native
// file-picker dialog's Cancel button and filename field, both nonzero).
// Sending it WM_SETTEXT/BM_CLICK directly talks to the control exactly the
// way legacy Win32 automation always has — no mouse movement, no keystrokes,
// no window activation/foreground required at all. Only falls through to
// the coordinate-click simulation above for elements with no native HWND at
// all (e.g. Chromium/WebView2 virtual accessibility nodes).
const WIN32_MESSAGE_HELPER = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class JarvisWin32Message {
  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, string lParam);
  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Auto)]
  public static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, StringBuilder lParam);

  public static string GetWindowText(IntPtr hWnd) {
    int length = (int)SendMessage(hWnd, 0x000E, IntPtr.Zero, IntPtr.Zero); // WM_GETTEXTLENGTH
    var sb = new StringBuilder(length + 1);
    SendMessage(hWnd, 0x000D, (IntPtr)sb.Capacity, sb); // WM_GETTEXT
    return sb.ToString();
  }
}
"@
$WM_SETTEXT = 0x000C
$BM_CLICK = 0x00F5
`

const INVOKE_CONTROL_SCRIPT =
  FIND_CONTROL_PREAMBLE +
  MOUSE_CLICK_HELPER +
  WIN32_MESSAGE_HELPER +
  `
$pattern = $null
if ($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
  $pattern.Invoke()
} elseif ($target.Current.NativeWindowHandle -ne 0) {
  $hwnd = [IntPtr]$target.Current.NativeWindowHandle
  [JarvisWin32Message]::SendMessage($hwnd, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
} else {
  Invoke-JarvisElementClick $target
}
[PSCustomObject]@{ success = $true; name = $target.Current.Name } | ConvertTo-Json
`

export async function invokeControl(
  titleSubstring: string,
  automationIdOrName: string
): Promise<{ success: boolean; name: string }> {
  return runPowerShell(INVOKE_CONTROL_SCRIPT, { JARVIS_TITLE: titleSubstring, JARVIS_TARGET: automationIdOrName })
}

// Shared by the setText fallback below and TYPE_TEXT_SCRIPT further down —
// escapes SendKeys' special characters so arbitrary text always types
// literally rather than being interpreted as modifier/function-key syntax.
const ESCAPE_SENDKEYS_HELPER = `
Add-Type -AssemblyName System.Windows.Forms

function Escape-SendKeys($text) {
  $special = '+^%~(){}[]'
  $sb = New-Object System.Text.StringBuilder
  foreach ($ch in $text.ToCharArray()) {
    if ($ch -eq "\`n") {
      $sb.Append('{ENTER}') | Out-Null
    } elseif ($special.IndexOf($ch) -ge 0) {
      $sb.Append('{').Append($ch).Append('}') | Out-Null
    } else {
      $sb.Append($ch) | Out-Null
    }
  }
  return $sb.ToString()
}
`

const SET_CONTROL_TEXT_SCRIPT =
  FIND_CONTROL_PREAMBLE +
  MOUSE_CLICK_HELPER +
  WIN32_MESSAGE_HELPER +
  ESCAPE_SENDKEYS_HELPER +
  `
# Same legacy-dialog tiering as invoke: try the logical pattern, then a
# direct Win32 message to the control's real HWND (no click/keystrokes at
# all), and only fall back to a physical click+SendKeys simulation for
# elements with no native HWND (e.g. Chromium/WebView2 virtual nodes).
$pattern = $null
if ($target.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
  $pattern.SetValue($env:JARVIS_TEXT)
} elseif ($target.Current.NativeWindowHandle -ne 0) {
  $hwnd = [IntPtr]$target.Current.NativeWindowHandle
  [JarvisWin32Message]::SendMessage($hwnd, $WM_SETTEXT, [IntPtr]::Zero, $env:JARVIS_TEXT) | Out-Null
} else {
  Invoke-JarvisElementClick $target
  [System.Windows.Forms.SendKeys]::SendWait("^a")
  Start-Sleep -Milliseconds 50
  [System.Windows.Forms.SendKeys]::SendWait((Escape-SendKeys $env:JARVIS_TEXT))
}
[PSCustomObject]@{ success = $true; name = $target.Current.Name } | ConvertTo-Json
`

export async function setControlText(
  titleSubstring: string,
  automationIdOrName: string,
  text: string
): Promise<{ success: boolean; name: string }> {
  return runPowerShell(SET_CONTROL_TEXT_SCRIPT, {
    JARVIS_TITLE: titleSubstring,
    JARVIS_TARGET: automationIdOrName,
    JARVIS_TEXT: text
  })
}

const READ_CONTROL_TEXT_SCRIPT =
  FIND_CONTROL_PREAMBLE +
  WIN32_MESSAGE_HELPER +
  `
$pattern = $null
$value = $null
if ($target.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
  $value = $pattern.Current.Value
} elseif ($target.Current.NativeWindowHandle -ne 0) {
  $hwnd = [IntPtr]$target.Current.NativeWindowHandle
  $value = [JarvisWin32Message]::GetWindowText($hwnd)
} else {
  # No ValuePattern and no native HWND (e.g. a Chromium/WebView2 virtual
  # node) — no reliable way to read back what was typed, so this falls back
  # to the element's Name rather than claiming a value that can't actually
  # be verified.
  $value = $target.Current.Name
}
[PSCustomObject]@{ name = $target.Current.Name; value = $value } | ConvertTo-Json
`

export async function readControlText(
  titleSubstring: string,
  automationIdOrName: string
): Promise<{ name: string; value: string }> {
  return runPowerShell(READ_CONTROL_TEXT_SCRIPT, {
    JARVIS_TITLE: titleSubstring,
    JARVIS_TARGET: automationIdOrName
  })
}

const SCREENSHOT_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bitmap = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)

$stream = New-Object System.IO.MemoryStream
$bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
$base64 = [Convert]::ToBase64String($stream.ToArray())

$graphics.Dispose()
$bitmap.Dispose()
$stream.Dispose()

[PSCustomObject]@{ imageBase64 = $base64 } | ConvertTo-Json
`

export async function takeScreenshot(): Promise<{ imageBase64: string }> {
  return runPowerShell(SCREENSHOT_SCRIPT)
}

// Last-resort fallback tools for when UI Automation can't identify the
// right element — same role mcp__claude-in-chrome__computer plays for the
// browser, now for the desktop. Confirm-gated (see prepare/confirm below)
// since a raw coordinate click is the least precise, riskiest action here.
const CLICK_AT_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JarvisMouse {
  [DllImport("user32.dll")]
  public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
}
"@
$x = [int]$env:JARVIS_X
$y = [int]$env:JARVIS_Y
[JarvisMouse]::SetCursorPos($x, $y) | Out-Null
Start-Sleep -Milliseconds 50
[JarvisMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[JarvisMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
[PSCustomObject]@{ success = $true; x = $x; y = $y } | ConvertTo-Json
`

const TYPE_TEXT_SCRIPT =
  ESCAPE_SENDKEYS_HELPER +
  `
[System.Windows.Forms.SendKeys]::SendWait((Escape-SendKeys $env:JARVIS_TEXT))
[PSCustomObject]@{ success = $true } | ConvertTo-Json
`

export interface ClickAtDraft {
  x: number
  y: number
}

export function prepareClickAt(draft: ClickAtDraft): { draftId: string; draft: ClickAtDraft } {
  const draftId = stageDraft<ClickAtDraft>(draft)
  return { draftId, draft }
}

export async function confirmClickAt(draftId: string): Promise<ClickAtDraft> {
  const draft = takeDraft<ClickAtDraft>(draftId)
  if (!draft) {
    throw new Error('No pending click found for that id — it may have already run or expired.')
  }
  await runPowerShell(CLICK_AT_SCRIPT, { JARVIS_X: String(draft.x), JARVIS_Y: String(draft.y) })
  return draft
}

export interface TypeTextDraft {
  text: string
}

export function prepareTypeText(draft: TypeTextDraft): { draftId: string; draft: TypeTextDraft } {
  const draftId = stageDraft<TypeTextDraft>(draft)
  return { draftId, draft }
}

export async function confirmTypeText(draftId: string): Promise<TypeTextDraft> {
  const draft = takeDraft<TypeTextDraft>(draftId)
  if (!draft) {
    throw new Error('No pending keystrokes found for that id — it may have already run or expired.')
  }
  await runPowerShell(TYPE_TEXT_SCRIPT, { JARVIS_TEXT: draft.text })
  return draft
}
