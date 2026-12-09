param(
  [Parameter(Mandatory = $false)]
  [string]$ConversationId,

  [Parameter(Mandatory = $false)]
  [int]$StartTurn = 0,

  [Parameter(Mandatory = $false)]
  [int]$EndTurn = 26,

  [Parameter(Mandatory = $false)]
  [int]$CooldownSeconds = 18,

  [Parameter(Mandatory = $false)]
  [int]$CountdownSeconds = 8,

  [Parameter(Mandatory = $false)]
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# Force STA-compatible WinForms / Clipboard and Win32 SendInput
Add-Type -AssemblyName System.Windows.Forms

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class AgyAutoWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion u;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public HARDWAREINPUT hi;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct HARDWAREINPUT {
    public uint uMsg;
    public ushort wParamL;
    public ushort wParamH;
  }

  public const uint INPUT_KEYBOARD = 1;
  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const ushort VK_CONTROL = 0x11;
  public const ushort VK_RETURN = 0x0D;
  public const ushort VK_V = 0x56;

  public static int InputStructSize() {
    return Marshal.SizeOf(typeof(INPUT));
  }

  public static string GetTitle(IntPtr hWnd) {
    var sb = new StringBuilder(512);
    GetWindowText(hWnd, sb, 512);
    return sb.ToString();
  }

  public static uint GetPid(IntPtr hWnd) {
    uint pid = 0;
    GetWindowThreadProcessId(hWnd, out pid);
    return pid;
  }

  public static bool FocusWindow(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return false;
    if (GetForegroundWindow() == hWnd) return true;
    if (IsIconic(hWnd)) {
      ShowWindow(hWnd, 9); // SW_RESTORE
    }
    uint dummyPid = 0;
    uint targetTid = GetWindowThreadProcessId(hWnd, out dummyPid);
    uint curTid = GetCurrentThreadId();
    bool attached = false;
    if (targetTid != 0 && targetTid != curTid) {
      attached = AttachThreadInput(curTid, targetTid, true);
    }
    bool ok = SetForegroundWindow(hWnd);
    if (attached) {
      AttachThreadInput(curTid, targetTid, false);
    }
    return ok;
  }

  private static INPUT MakeKey(ushort vk, bool keyUp) {
    var inp = new INPUT();
    inp.type = INPUT_KEYBOARD;
    inp.u.ki.wVk = vk;
    inp.u.ki.wScan = (ushort)MapVirtualKey(vk, 0);
    inp.u.ki.dwFlags = keyUp ? KEYEVENTF_KEYUP : 0;
    inp.u.ki.time = 0;
    inp.u.ki.dwExtraInfo = IntPtr.Zero;
    return inp;
  }

  public static void SendCtrlV() {
    var inputs = new INPUT[] {
      MakeKey(VK_CONTROL, false),
      MakeKey(VK_V, false),
      MakeKey(VK_V, true),
      MakeKey(VK_CONTROL, true)
    };
    uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    if (sent != inputs.Length) {
      throw new Exception("SendCtrlV failed: sent=" + sent + "/" + inputs.Length + " win32err=" + Marshal.GetLastWin32Error());
    }
  }

  public static void SendEnter() {
    var inputs = new INPUT[] {
      MakeKey(VK_RETURN, false),
      MakeKey(VK_RETURN, true)
    };
    uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    if (sent != inputs.Length) {
      throw new Exception("SendEnter failed: sent=" + sent + "/" + inputs.Length + " win32err=" + Marshal.GetLastWin32Error());
    }
  }
}
"@

$kitRoot    = "C:\Users\10912\Documents\ChatGPT\New project\gemini-cache-kit"
$promptsDir = Join-Path $kitRoot "dist\dsh-neon-ab-northstar-v1\prompts"
$answerFile = Join-Path $kitRoot "dist\dsh-neon-ab-northstar-v1\answer-key.json"
$auditScript = Join-Path $kitRoot "tools\audit-agy-session.mjs"
$brainRoot  = "C:\Users\10912\.gemini\antigravity\brain"
$selfConvId = "d1cc478a-bd54-4c3f-b33b-dcbe3db512e1"

$answerKey = @{}
if (Test-Path $answerFile) {
  $rawKey = Get-Content $answerFile -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($prop in $rawKey.PSObject.Properties) {
    $answerKey[$prop.Name] = $prop.Value
  }
}

if (-not $ConversationId) {
  $candidates = Get-ChildItem $brainRoot -Directory |
    Where-Object { $_.Name -ne $selfConvId -and $_.Name -match '^[0-9a-f-]{36}$' } |
    ForEach-Object {
      $tp = Join-Path $_.FullName ".system_generated\logs\transcript.jsonl"
      if (Test-Path $tp) {
        [PSCustomObject]@{ Id = $_.Name; Path = $tp; LastWrite = (Get-Item $tp).LastWriteTime }
      } else {
        [PSCustomObject]@{ Id = $_.Name; Path = $tp; LastWrite = $_.LastWriteTime }
      }
    } |
    Sort-Object LastWrite -Descending

  if (-not $candidates -or $candidates.Count -eq 0) {
    throw "No candidate Antigravity conversation found under $brainRoot. Pass -ConversationId explicitly."
  }
  $ConversationId = $candidates[0].Id
}

$transcriptPath = Join-Path $brainRoot "$ConversationId\.system_generated\logs\transcript.jsonl"

function Get-TranscriptState {
  param([string]$Path)
  $state = [PSCustomObject]@{
    Exists         = (Test-Path $Path)
    LineCount      = 0
    UserCount      = 0
    ModelCallCount = 0
    LastUserStep   = -1
    TurnDone       = $false
    FinalAnswer    = $null
    LatestStep     = $null
    ErrorCount     = 0
    LastError      = $null
  }
  if (-not $state.Exists) { return $state }

  $lines = Get-Content $Path -Encoding UTF8 -ErrorAction SilentlyContinue
  if (-not $lines) { return $state }
  $state.LineCount = $lines.Count

  $events = @()
  foreach ($line in $lines) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
      $ev = $line | ConvertFrom-Json
      $events += $ev
    } catch {}
  }

  $lastUserIdx = -1
  for ($i = 0; $i -lt $events.Count; $i++) {
    $ev = $events[$i]
    if ($ev.source -eq "USER_EXPLICIT" -and $ev.type -eq "USER_INPUT") {
      $state.UserCount++
      $lastUserIdx = $i
      $state.LastUserStep = $ev.step_index
    } elseif ($ev.source -eq "MODEL" -and $null -ne $ev.input_tokens) {
      $state.ModelCallCount++
    } elseif ($ev.type -eq "ERROR_MESSAGE") {
      $state.ErrorCount++
      $state.LastError = $ev.error
    }
  }

  if ($events.Count -gt 0) {
    $state.LatestStep = $events[-1]
  }

  if ($lastUserIdx -ge 0) {
    for ($i = $events.Count - 1; $i -gt $lastUserIdx; $i--) {
      $ev = $events[$i]
      if ($ev.source -eq "MODEL" -and ($ev.type -eq "PLANNER_RESPONSE" -or $ev.type -eq "MODEL_OUTPUT")) {
        $toolCount = if ($ev.tool_calls) { @($ev.tool_calls).Count } else { 0 }
        $hasText = -not [string]::IsNullOrWhiteSpace($ev.content)
        if ($ev.status -eq "DONE" -and $toolCount -eq 0 -and $hasText) {
          $state.TurnDone = $true
          $state.FinalAnswer = $ev
        }
        break
      }
    }
  }

  return $state
}

function Set-ClipboardVerified {
  param([string]$Text)
  for ($attempt = 1; $attempt -le 8; $attempt++) {
    try {
      [System.Windows.Forms.Clipboard]::SetText($Text)
      Start-Sleep -Milliseconds 120
      $readBack = [System.Windows.Forms.Clipboard]::GetText()
      if ($readBack.Length -eq $Text.Length) {
        return
      }
    } catch {
      Start-Sleep -Milliseconds 200
    }
  }
  throw "Failed to write verified text (len=$($Text.Length)) to Windows clipboard after 8 attempts."
}

$initState = Get-TranscriptState -Path $transcriptPath
if ($StartTurn -le 0) {
  if ($initState.UserCount -gt 0 -and -not $initState.TurnDone) {
    throw "Conversation $ConversationId currently has $($initState.UserCount) user turn(s) and the last turn is NOT finished yet. Wait for it to complete or pass -StartTurn explicitly."
  }
  $StartTurn = $initState.UserCount + 1
}

Write-Host "========================================================" -ForegroundColor Magenta
Write-Host " Antigravity A/B Auto Sender & Monitor" -ForegroundColor Magenta
Write-Host " ConversationId : $ConversationId" -ForegroundColor Yellow
Write-Host " Transcript     : $transcriptPath" -ForegroundColor Gray
Write-Host " Completed Turns: $($initState.UserCount) (TurnDone=$($initState.TurnDone))" -ForegroundColor Cyan
Write-Host " Scheduled Range: Turn $StartTurn .. $EndTurn" -ForegroundColor Green
Write-Host " Cooldown       : ${CooldownSeconds}s between turns" -ForegroundColor Gray
Write-Host "========================================================" -ForegroundColor Magenta

if ($StartTurn -gt $EndTurn) {
  Write-Host "All turns up to $EndTurn are already completed!" -ForegroundColor Green
  if (Test-Path $auditScript) {
    node $auditScript $ConversationId
  }
  exit 0
}

if ($DryRun) {
  Write-Host "[DryRun] Verified configuration and transcript parsing. Exiting without sending." -ForegroundColor Yellow
  exit 0
}

Write-Host ""
Write-Host ">>> ACTION REQUIRED: Within $CountdownSeconds seconds, click INSIDE the chat input box" -ForegroundColor Yellow
Write-Host ">>> of Antigravity conversation [$ConversationId] and leave the cursor there!" -ForegroundColor Yellow

for ($sec = $CountdownSeconds; $sec -ge 1; $sec--) {
  $fg = [AgyAutoWin]::GetForegroundWindow()
  $title = [AgyAutoWin]::GetTitle($fg)
  Write-Host ("  Locking target window in {0}s | Current foreground: '{1}'" -f $sec, $title) -ForegroundColor DarkGray
  Start-Sleep -Seconds 1
}

$targetHwnd = [AgyAutoWin]::GetForegroundWindow()
$targetTitle = [AgyAutoWin]::GetTitle($targetHwnd)
$targetPid = [AgyAutoWin]::GetPid($targetHwnd)
$targetProc = (Get-Process -Id $targetPid -ErrorAction SilentlyContinue).ProcessName

if ($targetHwnd -eq [IntPtr]::Zero -or $targetProc -notmatch "Antigravity") {
  Write-Warning "Foreground window is '$targetTitle' (Process='$targetProc', HWND=$targetHwnd), NOT Antigravity."
  $confirm = Read-Host "Type YES to continue anyway, or press Enter to abort"
  if ($confirm -ne "YES") {
    throw "Aborted because target window was not Antigravity."
  }
}

Write-Host "Locked target HWND=$targetHwnd | Process=$targetProc | Title='$targetTitle'" -ForegroundColor Green
$runStartIso = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
Write-Host "Run started at: $runStartIso" -ForegroundColor Cyan

for ($turn = $StartTurn; $turn -le $EndTurn; $turn++) {
  $fileNum = $turn.ToString("D2")
  $promptFile = Join-Path $promptsDir "$fileNum.txt"
  if (-not (Test-Path $promptFile)) {
    throw "Prompt file missing: $promptFile"
  }

  $content = Get-Content $promptFile -Raw -Encoding UTF8
  Set-ClipboardVerified -Text $content

  $beforeState = Get-TranscriptState -Path $transcriptPath
  $prevUserCount = $beforeState.UserCount
  $prevErrorCount = $beforeState.ErrorCount

  Write-Host "`n[$((Get-Date).ToString('HH:mm:ss'))] Sending Turn $turn / $EndTurn ($fileNum.txt, $($content.Length) chars)..." -ForegroundColor Green

  if (-not [AgyAutoWin]::FocusWindow($targetHwnd)) {
    throw "Failed to focus target window HWND=$targetHwnd"
  }
  Start-Sleep -Milliseconds 350
  [AgyAutoWin]::SendCtrlV()
  Start-Sleep -Milliseconds 900
  [AgyAutoWin]::SendEnter()

  # Wait up to 20s for transcript to record USER_INPUT
  $ackDeadline = (Get-Date).AddSeconds(20)
  $acked = $false
  while ((Get-Date) -lt $ackDeadline) {
    Start-Sleep -Milliseconds 500
    $s = Get-TranscriptState -Path $transcriptPath
    if ($s.UserCount -gt $prevUserCount) {
      $acked = $true
      break
    }
  }

  if (-not $acked) {
    [System.Media.SystemSounds]::Exclamation.Play()
    Write-Warning "Turn $turn paste/send was NOT detected in transcript within 20s!"
    Write-Host "Please check the Antigravity chat window (maybe input box lost focus or wrong tab). Paste/send Turn $turn manually (it is still in Clipboard), or press Ctrl+C to abort." -ForegroundColor Yellow
    while ($true) {
      Start-Sleep -Seconds 1
      $s = Get-TranscriptState -Path $transcriptPath
      if ($s.UserCount -gt $prevUserCount) {
        Write-Host "Detected Turn $turn USER_INPUT in transcript. Resuming monitoring..." -ForegroundColor Green
        break
      }
    }
  }

  # Wait for final MODEL PLANNER_RESPONSE (no pending tool_calls, DONE, non-empty content)
  $seenErrors = $prevErrorCount
  $seenModelCalls = $beforeState.ModelCallCount
  $doneSince = $null
  $turnStartTime = Get-Date
  $ttlWarningGiven = $false

  while ($true) {
    Start-Sleep -Milliseconds 1000
    $s = Get-TranscriptState -Path $transcriptPath

    $elapsedSec = ((Get-Date) - $turnStartTime).TotalSeconds
    if ($elapsedSec -gt 120 -and -not $ttlWarningGiven) {
      Write-Warning "  [TTL Warning] Turn $turn has been running for $($elapsedSec.ToString('F0'))s (>120s). Cache prefix is at high risk of TTL eviction (>5-10m)!"
      $ttlWarningGiven = $true
    }

    if ($s.ErrorCount -gt $seenErrors) {
      $seenErrors = $s.ErrorCount
      Write-Host "  [$((Get-Date).ToString('HH:mm:ss'))] Gateway notice/retry: $($s.LastError)" -ForegroundColor DarkYellow
      if ($s.LastError -match "429") {
        Write-Warning "  [Rate-Limit] 429 encountered. Server backoff is active. If backoff exceeds 120s, Gemini cache prefix may be evicted!"
      }
    }

    if ($s.ModelCallCount -gt $seenModelCalls -and -not $s.TurnDone) {
      $seenModelCalls = $s.ModelCallCount
      Write-Host "  [$((Get-Date).ToString('HH:mm:ss'))] Intermediate model/tool step completed (waiting for final reply)..." -ForegroundColor DarkCyan
    }

    if ($s.UserCount -gt $prevUserCount -and $s.TurnDone -and $null -ne $s.FinalAnswer) {
      if ($null -eq $doneSince) {
        $doneSince = Get-Date
      } elseif (((Get-Date) - $doneSince).TotalSeconds -ge 2.0) {
        $ansObj = $s.FinalAnswer
        $inTok = [int]($ansObj.input_tokens)
        $cacheTok = [int]($ansObj.cache_read_tokens)
        $outTok = [int]($ansObj.output_tokens)
        $pct = if ($inTok -gt 0) { [Math]::Round(($cacheTok / $inTok * 100), 1) } else { 0 }
        $ansText = ($ansObj.content -replace "`r?`n", " ").Trim()
        $preview = if ($ansText.Length -gt 100) { $ansText.Substring(0, 100) + "..." } else { $ansText }

        $keyHint = ""
        if ($answerKey.ContainsKey($fileNum)) {
          $expectedTokens = $answerKey[$fileNum]
          $allMatched = $true
          foreach ($tok in $expectedTokens) {
            if ($ansText -notmatch [Regex]::Escape([string]$tok)) {
              $allMatched = $false
              break
            }
          }
          $keyHint = if ($allMatched) { " [KEY: OK]" } else { " [KEY: CHECK -> $($expectedTokens -join ', ')]" }
        }

        Write-Host "=== Turn $turn Completed$keyHint ===" -ForegroundColor Cyan
        Write-Host "  Final Call -> Input: $inTok | CacheRead: $cacheTok ($pct%) | Output: $outTok" -ForegroundColor White
        Write-Host "  Answer     -> $preview" -ForegroundColor Gray
        break
      }
    } else {
      $doneSince = $null
    }
  }

  if ($turn -lt $EndTurn -and $CooldownSeconds -gt 0) {
    Write-Host "  Cooling down ${CooldownSeconds}s before Turn $($turn + 1)..." -ForegroundColor DarkGray
    Start-Sleep -Seconds $CooldownSeconds
  }
}

$runEndIso = (Get-Date).ToString("yyyy-MM-ddTHH:mm:ssK")
Write-Host "`n================ TURNS $StartTurn..$EndTurn COMPLETED ================" -ForegroundColor Green
Write-Host "Start: $runStartIso | End: $runEndIso" -ForegroundColor Cyan
if (Test-Path $auditScript) {
  node $auditScript $ConversationId
}
