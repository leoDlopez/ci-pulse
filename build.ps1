# Builds dist/ci-pulse.icuewidget from widget/ with the iCUE WidgetBuilder CLI: validate, package, then
# rewrite the archive with index.html first (the order iCUE expects).
param([string]$CliPath = "")
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$src = Join-Path $root "widget"
$out = Join-Path $root "dist\ci-pulse.icuewidget"

if (-not $CliPath) {
  $cmd = Get-Command icuewidget -ErrorAction SilentlyContinue
  $CliPath = if ($cmd) { $cmd.Source } else { Join-Path $env:LOCALAPPDATA "Programs\iCUEWidgetCLI\bin\icuewidget.exe" }
}
if (-not (Test-Path $CliPath)) { throw "icuewidget CLI not found. Install the iCUE WidgetBuilder CLI first." }

New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
& $CliPath validate $src
if ($LASTEXITCODE -ne 0) { throw "Validation failed" }
& $CliPath package $src --output $out
if ($LASTEXITCODE -ne 0) { throw "Packaging failed" }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
if (Test-Path $out) { Remove-Item -LiteralPath $out -Force }
$base = [IO.Path]::GetFullPath($src).TrimEnd('\')
$files = Get-ChildItem -LiteralPath $base -Recurse -File | ForEach-Object { [PSCustomObject]@{ File = $_; Rel = $_.FullName.Substring($base.Length + 1).Replace('\', '/') } }
$first = @("index.html", "manifest.json", "translation.json", "resources/icon.svg")
$ordered = @(foreach ($n in $first) { $files | Where-Object { $_.Rel -eq $n } }) + @($files | Where-Object { $first -notcontains $_.Rel } | Sort-Object Rel)
$zip = [IO.Compression.ZipFile]::Open($out, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($f in $ordered) {
    $entry = $zip.CreateEntry($f.Rel, [IO.Compression.CompressionLevel]::Optimal)
    $to = $entry.Open(); $from = [IO.File]::OpenRead($f.File.FullName)
    try { $from.CopyTo($to) } finally { $from.Dispose(); $to.Dispose() }
  }
} finally { $zip.Dispose() }
$version = (Get-Content -Raw (Join-Path $src "manifest.json") | ConvertFrom-Json).version
Write-Host "CI Pulse $version -> $out ($($ordered.Count) files)"
