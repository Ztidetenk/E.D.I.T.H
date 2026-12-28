# Clicks through the real launcher on Windows: launch, HUD, reopen, stop, failed start.
# Takes over the screen and ports 3001 and 5173, so it is meant for the GitHub check.
param([string]$Shots = (Join-Path $env:TEMP "launcher-shots"))
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$exe = Join-Path $PSScriptRoot "bin\E.D.I.T.H.exe"
New-Item -ItemType Directory -Force $Shots | Out-Null
# Vite behaves differently when it sees a CI machine.
Remove-Item Env:CI -ErrorAction SilentlyContinue
# These machines have Windows animations off, and then the launcher draws one picture per second.
Add-Type -Namespace Native -Name Settings -MemberDefinition '[DllImport("user32.dll")] public static extern bool SystemParametersInfo(int action, int size, IntPtr value, int save);'
[Native.Settings]::SystemParametersInfo(0x1043, 0, [IntPtr]1, 0) | Out-Null

function Wait-For([string]$What, [int]$Seconds, [scriptblock]$Check) {
  $end = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $end) {
    $found = & $Check
    if ($found) { return $found }
    Start-Sleep -Milliseconds 300
  }
  Save-Shot "failed"
  foreach ($log in "launcher-crash.log", "launcher.log") {
    Get-Content (Join-Path $env:LOCALAPPDATA "E.D.I.T.H\$log") -Tail 40 -ErrorAction SilentlyContinue | Out-Host
  }
  throw "Timed out: $What"
}
function Save-Shot([string]$Name) {
  $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $picture = New-Object Drawing.Bitmap $area.Width, $area.Height
  [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $picture.Size)
  $picture.Save((Join-Path $Shots "$Name.png"))
}
function Find-Named($Parent, [string]$Name, $Scope = "Descendants") {
  $condition = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $Name
  $Parent.FindFirst($Scope, $condition)
}
function Get-Launcher { Find-Named ([Windows.Automation.AutomationElement]::RootElement) "E.D.I.T.H. Launcher" "Children" }
function Press([string]$Name) {
  $button = Wait-For "button $Name" 15 { $w = Get-Launcher; $b = if ($w) { Find-Named $w $Name }; if ($b -and $b.Current.IsEnabled) { $b } }
  $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
}
function Test-Port([int]$Port) { [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) }
function Show-Launcher {
  $pattern = (Get-Launcher).GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
  $pattern.SetWindowVisualState("Normal")
}

$app = Start-Process $exe -PassThru
Wait-For "the launcher window" 20 { Get-Launcher } | Out-Null
# Opening it is enough: she starts without a click.
Wait-For "the start" 15 { Find-Named (Get-Launcher) "Cancel" } | Out-Null
Start-Sleep 3
Save-Shot "1-starting"
Wait-For "server and HUD" 240 { (Test-Port 3001) -and (Test-Port 5173) } | Out-Null
$hud = Wait-For "the HUD window" 60 { Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "E.D.I.T.H.*" } }
Write-Host "HUD window: $($hud.MainWindowTitle)"
Start-Sleep 6
Save-Shot "2-hud"
Wait-For "the launcher to step aside" 10 { (Get-Launcher).GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Current.WindowVisualState -eq "Minimized" } | Out-Null
Show-Launcher
Wait-For "Open HUD" 15 { Find-Named (Get-Launcher) "Open HUD" } | Out-Null
Start-Sleep 3
Save-Shot "3-online"
$cpu = $app.TotalProcessorTime.TotalSeconds; Start-Sleep 5; $app.Refresh()
Write-Host ("Launcher CPU with its window open: {0:P0} of one core" -f (($app.TotalProcessorTime.TotalSeconds - $cpu) / 5))

Press "Close"
$app.WaitForExit(10000) | Out-Null
Start-Sleep 5
if (-not ((Test-Port 3001) -and (Test-Port 5173))) { throw "She stopped when the launcher closed." }
Write-Host "She keeps running after the launcher closes."

$app = Start-Process $exe -PassThru
Wait-For "the reopened launcher" 20 { Get-Launcher } | Out-Null
Wait-For "the HUD to come back" 20 { (Get-Launcher).GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Current.WindowVisualState -eq "Minimized" } | Out-Null
Start-Process $exe
Wait-For "the second start to show the first launcher" 10 { (Get-Launcher).GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Current.WindowVisualState -eq "Normal" } | Out-Null
Press "Stop"
Wait-For "both ports to close" 20 { -not (Test-Port 3001) -and -not (Test-Port 5173) } | Out-Null
Wait-For "Launch" 15 { Find-Named (Get-Launcher) "Launch" } | Out-Null
if (@(Get-Process -Name "E.D.I.T.H").Count -ne 1) { throw "A second launcher opened." }
Write-Host "Stop ends the server and the HUD page."

$blocker = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), 5173
$blocker.Start()
try {
  Press "Launch"
  Wait-For "the failure" 90 { Find-Named (Get-Launcher) "Try again" } | Out-Null
  Start-Sleep 2
  Save-Shot "4-failed"
}
finally { $blocker.Stop() }
Press "Close"
Write-Host "A taken port is reported."
