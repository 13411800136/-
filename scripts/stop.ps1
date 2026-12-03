# 厂序 FactoryFlow · 停止脚本（Windows PowerShell 5.1+）
# 只停止本项目的 node 服务进程；不会结束其他占用同端口的未知进程。
# 优先推荐在启动窗口按 Ctrl+C（优雅退出）；本脚本用于找不到启动窗口时的兜底。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Write-Step([string]$text) { Write-Host "[厂序] $text" -ForegroundColor Cyan }
function Write-Fail([string]$text) { Write-Host "[错误] $text" -ForegroundColor Red }

$port = 8787
$envFile = Join-Path $root '.env'
if ($env:PORT -match '^\d+$' -and [int]$env:PORT -ge 1 -and [int]$env:PORT -le 65535) {
  $port = [int]$env:PORT
} elseif (Test-Path $envFile) {
  $match = Select-String -Path $envFile -Pattern '^\s*PORT\s*=' | Select-Object -Last 1
  if ($match) {
    $raw = ($match.Line -split '=', 2)[1].Trim()
    if ($raw -match '^\d+$' -and [int]$raw -ge 1 -and [int]$raw -le 65535) { $port = [int]$raw }
  }
}

$connection = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $connection) {
  Write-Step "端口 $port 上没有正在运行的服务，无需停止。"
  Start-Sleep -Seconds 1
  exit 0
}

$processId = $connection.OwningProcess
$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
if (-not $processInfo) {
  Write-Fail "无法读取端口 $port 对应进程（PID $processId）的信息，已停止操作。"
  Read-Host '按回车键退出'
  exit 1
}

$commandLine = [string]$processInfo.CommandLine
$isFactoryServer = $processInfo.Name -eq 'node.exe' -and $commandLine -match 'backend[\\/]dist[\\/]server\.js'
if (-not $isFactoryServer) {
  Write-Fail "端口 $port 被其他进程占用（PID $processId，$($processInfo.Name)），为避免误杀已停止操作。"
  Write-Host "  命令行：$commandLine" -ForegroundColor DarkGray
  Read-Host '按回车键退出'
  exit 1
}

Stop-Process -Id $processId
Write-Step "已停止厂序服务（PID $processId）。"
Start-Sleep -Seconds 1
exit 0
