#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidateSet('Antigravity','Both')][string]$Harness,
    [Parameter(Mandatory)][string]$Workspace
)
$ErrorActionPreference = 'Stop'
$workspaceItem = Get-Item -LiteralPath $Workspace -Force
$root = $workspaceItem.FullName
if (-not $workspaceItem.PSIsContainer -or ($workspaceItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Workspace must be an existing, ordinary directory.' }
if ($root -eq $HOME -or -not $workspaceItem.Parent) { throw 'Select a project, not your home or a volume root.' }
$dest = Join-Path $root '.agents\skills\gemini-cache-agy'
foreach ($path in @((Join-Path $root '.agents'), $dest, (Join-Path $dest 'scripts'))) {
    $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
    if ($item -and (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))) { throw "Not a normal directory: $path" }
}
if (Test-Path -LiteralPath $dest) { throw "Destination already exists; not changing it: $dest" }
$skill = Join-Path $PSScriptRoot 'antigravity\skills\gemini-cache-agy\SKILL.md'
$helper = Join-Path $PSScriptRoot 'antigravity\skills\gemini-cache-agy\scripts\evidence-tail.mjs'
if (-not (Test-Path -LiteralPath $skill -PathType Leaf) -or -not (Test-Path -LiteralPath $helper -PathType Leaf)) { throw 'Missing Antigravity skill source.' }
if ($PSCmdlet.ShouldProcess($dest, 'Install Antigravity workspace skill')) {
    [void][IO.Directory]::CreateDirectory((Join-Path $dest 'scripts'))
    [IO.File]::Copy($helper,(Join-Path $dest 'scripts\evidence-tail.mjs'),$false)
    [IO.File]::Copy($skill,(Join-Path $dest 'SKILL.md'),$false)
    Write-Output (Join-Path $dest 'SKILL.md')
}