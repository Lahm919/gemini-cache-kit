#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess)]
param(
    [Parameter(Mandatory)][ValidateSet('DSH','Antigravity','Both')][string]$Harness,
    [Parameter(Mandatory)][string]$Workspace
)
$ErrorActionPreference = 'Stop'
$workspaceItem = Get-Item -LiteralPath $Workspace -Force
$root = $workspaceItem.FullName
if (-not $workspaceItem.PSIsContainer -or ($workspaceItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Workspace must be an existing, ordinary directory.' }
if ($root -eq $HOME -or -not $workspaceItem.Parent) { throw 'Select a project, not your home or a volume root.' }
$targets = @()
if ($Harness -in 'DSH','Both') {
    $targets += @{ Source = 'dsh/gemini-cache-dsh/SKILL.md'; Parts = @('.dsh','skills','gemini-cache-dsh') }
}
if ($Harness -in 'Antigravity','Both') {
    $targets += @{ Source = 'antigravity/skills/gemini-cache-agy/SKILL.md'; Parts = @('.agents','skills','gemini-cache-agy') }
}
# Check all destinations first. Never follow a link in the installation subpath.
$copies = foreach ($entry in $targets) {
    $dest = $root
    foreach ($part in $entry.Parts) {
        $dest = Join-Path $dest $part
        $item = Get-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
        if ($item -and (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))) {
            throw "Not a normal directory: $dest"
        }
    }
    $file = Join-Path $dest 'SKILL.md'
    if (Test-Path -LiteralPath $dest) { throw "Destination already exists; not changing it: $dest" }
    $src = Join-Path $PSScriptRoot $entry.Source
    if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { throw "Missing kit source: $src" }
    $helper = Join-Path (Split-Path $src -Parent) 'scripts/evidence-tail.mjs'
    if (-not (Test-Path -LiteralPath $helper -PathType Leaf)) { throw 'Missing evidence-tail.mjs in the kit source.' }
    @{ Directory = $dest; File = $file; Source = $src; Helper = $helper }
}
foreach ($copy in $copies) {
    if ($PSCmdlet.ShouldProcess($copy.File, 'Install workspace skill')) {
        [void][IO.Directory]::CreateDirectory((Join-Path $copy.Directory 'scripts'))
        [IO.File]::Copy($copy.Helper, (Join-Path $copy.Directory 'scripts/evidence-tail.mjs'), $false)
        [IO.File]::Copy($copy.Source, $copy.File, $false)
        Write-Output $copy.File
    }
}
