#requires -Version 5.1
$ErrorActionPreference = 'Stop'
$kit = Split-Path $PSScriptRoot -Parent
$installer = Join-Path $kit 'install-skills.ps1'
$root = Join-Path $PSScriptRoot ('installer-fixture-' + [guid]::NewGuid().ToString('n'))
[void][IO.Directory]::CreateDirectory($root)
$files = @('.dsh/skills/gemini-cache-dsh/SKILL.md','.agents/skills/gemini-cache-agy/SKILL.md')
try {
    $null = & $installer -Harness Both -Workspace $root -WhatIf
    if (@(Get-ChildItem -LiteralPath $root -Force).Count) { throw 'WhatIf performed a write.' }
    $written = @(& $installer -Harness Both -Workspace $root)
    if ($written.Count -ne 2) { throw 'Expected exactly two installed skills.' }
    foreach ($file in $files) {
        $dest = Join-Path $root $file
        $helper = Join-Path (Split-Path $dest -Parent) 'scripts/evidence-tail.mjs'
        if (-not (Test-Path -LiteralPath $dest -PathType Leaf) -or -not (Test-Path -LiteralPath $helper -PathType Leaf)) { throw 'Incomplete install.' }
    }
    $clash = $false
    try { & $installer -Harness Both -Workspace $root | Out-Null } catch { if ($_.Exception.Message -match '^Destination already exists') { $clash = $true } else { throw } }
    if (-not $clash) { throw 'Overwrote installed skill.' }
} finally {
    foreach ($file in $files) {
        $dest = Join-Path $root $file
        $s = Split-Path $dest -Parent
        $scripts = Join-Path $s 'scripts'
        foreach ($f in @($dest,(Join-Path $scripts 'evidence-tail.mjs'))) { if (Test-Path -LiteralPath $f -PathType Leaf) { [IO.File]::Delete($f) } }
        foreach ($d in @($scripts,$s,(Split-Path $s -Parent),(Split-Path (Split-Path $s -Parent) -Parent))) { if ([IO.Directory]::Exists($d)) { [IO.Directory]::Delete($d,$false) } }
    }
    [IO.Directory]::Delete($root,$false)
}
'Installer: WhatIf, workspace installation, helper files, and overwrite refusal passed.'
