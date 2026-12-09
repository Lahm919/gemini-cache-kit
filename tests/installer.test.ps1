#requires -Version 5.1
$ErrorActionPreference = 'Stop'
$kit = Split-Path $PSScriptRoot -Parent
$installer = Join-Path $kit 'install-skills.ps1'
$root = Join-Path $PSScriptRoot ('installer-fixture-' + [guid]::NewGuid().ToString('n'))
[void][IO.Directory]::CreateDirectory($root)
$files = @('.agents/skills/gemini-cache-agy/SKILL.md')
try {
    $null = & $installer -Harness Both -Workspace $root -WhatIf
    if (@(Get-ChildItem -LiteralPath $root -Force).Count) { throw 'WhatIf performed a write.' }
    $written = @(& $installer -Harness Both -Workspace $root)
    if ($written.Count -ne 1) { throw 'Expected exactly one Antigravity skill.' }
    foreach ($file in $files) {
        $dest = Join-Path $root $file
        $helper = Join-Path (Split-Path $dest -Parent) 'scripts/evidence-tail.mjs'
        if (-not (Test-Path -LiteralPath $dest -PathType Leaf) -or -not (Test-Path -LiteralPath $helper -PathType Leaf)) { throw 'Incomplete install.' }
    }
    $clash = $false
    try { & $installer -Harness Both -Workspace $root | Out-Null } catch { if ($_.Exception.Message -match '^Destination already exists') { $clash = $true } else { throw } }
    if (-not $clash) { throw 'Overwrote installed skill.' }
    $dshDisabled = $false
    try { & $installer -Harness DSH -Workspace $root | Out-Null } catch { if ($_.Exception.Message -match 'Cannot validate argument') { $dshDisabled = $true } else { throw } }
    if (-not $dshDisabled) { throw 'The legacy DSH skill installer is still enabled.' }
} finally {
    foreach ($file in $files) {
        $dest = Join-Path $root $file
        $folder = Split-Path $dest -Parent
        foreach ($f in @($dest,(Join-Path $folder 'scripts/evidence-tail.mjs'))) { if (Test-Path -LiteralPath $f -PathType Leaf) { [IO.File]::Delete($f) } }
    }
    foreach ($dir in @((Join-Path $root '.agents/skills/gemini-cache-agy/scripts'),(Join-Path $root '.agents/skills/gemini-cache-agy'),(Join-Path $root '.agents/skills'),(Join-Path $root '.agents'),$root)) { if (Test-Path -LiteralPath $dir -PathType Container) { [IO.Directory]::Delete($dir,$false) } }
}