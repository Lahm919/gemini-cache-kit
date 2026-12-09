param(
  [Parameter(Mandatory=$false)]
  [string]$ConversationId,
  [Parameter(Mandatory=$false)]
  [int]$StartTurn = 1,
  [Parameter(Mandatory=$false)]
  [int]$EndTurn = 26
)

$ErrorActionPreference = 'Stop'
$promptsDir = "C:\Users\10912\Documents\ChatGPT\New project\gemini-cache-kit\dist\dsh-neon-ab-northstar-v1\prompts"
$brainRoot = "C:\Users\10912\.gemini\antigravity\brain"

if (-not $ConversationId) {
  Write-Host "Searching for latest created test conversation in Antigravity..." -ForegroundColor Cyan
  $latest = Get-ChildItem $brainRoot -Directory | Where-Object { $_.Name -ne 'd1cc478a-bd54-4c3f-b33b-dcbe3db512e1' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($latest) {
    $ConversationId = $latest.Name
    Write-Host "Targeting latest session: $ConversationId" -ForegroundColor Green
  } else {
    Write-Error "No conversation found. Please create a new conversation in Antigravity first."
  }
}

$transcriptPath = Join-Path $brainRoot "$ConversationId\.system_generated\logs\transcript.jsonl"
Write-Host "=== A/B Runner Attached ===" -ForegroundColor Magenta
Write-Host "Conversation ID: $ConversationId" -ForegroundColor Yellow
Write-Host "Transcript Path: $transcriptPath" -ForegroundColor Gray
Write-Host "Running turns $StartTurn through $EndTurn" -ForegroundColor Cyan

function Get-CompletedTurnCount {
  param([string]$path)
  if (-not (Test-Path $path)) { return 0 }
  $count = 0
  $lines = Get-Content $path -Encoding UTF8 -ErrorAction SilentlyContinue
  foreach ($l in $lines) {
    if ($l -match '"source":"MODEL"' -and ($l -match '"type":"PLANNER_RESPONSE"' -or $l -match '"type":"MODEL_OUTPUT"')) {
      $count++
    }
  }
  return $count
}

function Get-LatestTurnDetails {
  param([string]$path)
  $lines = Get-Content $path -Encoding UTF8 -ErrorAction SilentlyContinue
  for ($i = $lines.Count - 1; $i -ge 0; $i--) {
    $l = $lines[$i]
    if ($l -match '"source":"MODEL"' -and ($l -match '"type":"PLANNER_RESPONSE"' -or $l -match '"type":"MODEL_OUTPUT"')) {
      try {
        $obj = $l | ConvertFrom-Json
        return $obj
      } catch {}
    }
  }
  return $null
}

for ($turn = $StartTurn; $turn -le $EndTurn; $turn++) {
  $fileNum = $turn.ToString("D2")
  $promptFile = Join-Path $promptsDir "$fileNum.txt"
  if (-not (Test-Path $promptFile)) {
    Write-Error "Prompt file not found: $promptFile"
  }
  
  $content = Get-Content $promptFile -Raw -Encoding UTF8
  Set-Clipboard -Value $content
  Write-Host "`n>>> [Turn $turn / $EndTurn] Prompt $fileNum.txt copied to Clipboard! <<<" -ForegroundColor Green
  Write-Host ">>> Switch to Antigravity test conversation and press Ctrl+V then Enter <<<" -ForegroundColor Yellow

  $initialCompleted = Get-CompletedTurnCount -path $transcriptPath
  $startWait = Get-Date

  while ($true) {
    Start-Sleep -Milliseconds 600
    $currCompleted = Get-CompletedTurnCount -path $transcriptPath
    if ($currCompleted -gt $initialCompleted) {
      $details = Get-LatestTurnDetails -path $transcriptPath
      $inTok = $details.input_tokens
      $cacheTok = $details.cache_read_tokens
      $outTok = $details.output_tokens
      $pct = if ($inTok -gt 0) { [Math]::Round(($cacheTok / $inTok * 100), 1) } else { 0 }
      $ans = ($details.content -replace "`r?`n", " ")
      if ($ans.Length -gt 80) { $ans = $ans.Substring(0, 80) + "..." }
      
      Write-Host "=== Turn $turn Completed ===" -ForegroundColor Cyan
      Write-Host "Input Tokens: $inTok | Cache Read: $cacheTok ($pct%) | Output: $outTok" -ForegroundColor White
      Write-Host "Model Answer: $ans" -ForegroundColor Gray
      break
    }
  }
}

Write-Host "`n================ ALL 26 TURNS COMPLETED ================" -ForegroundColor Green
node "C:\Users\10912\Documents\ChatGPT\New project\gemini-cache-kit\tools\audit-agy-session.mjs" $ConversationId
