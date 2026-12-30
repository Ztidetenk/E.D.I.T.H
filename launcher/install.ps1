# Builds the launcher with the C# compiler that is part of Windows, adds it to
# the Start menu and opens it. Run it again after an update of this folder.
param([switch]$NoOpen)
$ErrorActionPreference = "Stop"

$out = Join-Path $PSScriptRoot "bin"
$exe = Join-Path $out "E.D.I.T.H.exe"
$framework = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319"
if (-not (Test-Path $framework)) { $framework = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319" }
$csc = Join-Path $framework "csc.exe"
if (-not (Test-Path $csc)) { throw "The C# compiler of .NET Framework 4 is missing. Turn on .NET Framework 4.8 under Windows features." }

New-Item -ItemType Directory -Force $out | Out-Null
# Build beside the old program first, so a failed build leaves it working.
$new = Join-Path $out "new.exe"
$wpf = Join-Path $framework "WPF"
& $csc /nologo /target:winexe /optimize+ /platform:anycpu "/out:$new" "/win32icon:$PSScriptRoot\edith.ico" `
  "/resource:$PSScriptRoot\Launcher.xaml,Launcher.xaml" `
  "/reference:$wpf\PresentationCore.dll" "/reference:$wpf\PresentationFramework.dll" "/reference:$wpf\WindowsBase.dll" `
  "/reference:$framework\System.Xml.dll" "/reference:$framework\System.Xaml.dll" "/reference:$framework\System.Web.Extensions.dll" `
  (Get-ChildItem $PSScriptRoot -Filter *.cs | ForEach-Object FullName)
if ($LASTEXITCODE -ne 0) { throw "The launcher did not build." }

# Only the launcher window closes. E.D.I.T.H. runs on.
$old = Get-Process -Name "E.D.I.T.H" -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
if ($old) { $old | Stop-Process -Force; $old | Wait-Process -Timeout 10 }
Move-Item -Force $new $exe

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath("Programs")) "E.D.I.T.H.lnk"))
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = Split-Path $PSScriptRoot
$shortcut.Description = "Start E.D.I.T.H."
$shortcut.Save()

Write-Host "The launcher is ready, and in the Start menu as E.D.I.T.H."
Write-Host "To pin it: right-click its icon on the taskbar, then choose Pin to taskbar."
if (-not $NoOpen) { Start-Process $exe }
