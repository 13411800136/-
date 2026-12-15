# 厂序 FactoryFlow · 重建并重启（Windows PowerShell 5.1+）
# 作用：停掉本项目服务 → 重新构建前后端 → 以隐藏窗口重启 → 等待就绪 → 打开浏览器。
# 解决场景：改了代码只执行 npm run build，旧进程仍在提供旧静态资源，刷新页面会 404/白屏。
# 安全：只停止命令行匹配 backend\dist\server.js 的 node 进程；端口被其他程序占用时直接报错退出。
# 说明：本脚本只调用 README 已登记的 npm 命令，不修改业务逻辑与数据规则。

param(
  # 跳过构建，仅重启（用于只改了配置或想重载的情况）
  [switch]$NoBuild,
  # 不打开浏览器（无人值守/自检时使用）
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
try { $Host.UI.RawUI.WindowTitle = '厂序 FactoryFlow - 重启' } catch { }

function Write-Step([string]$text) { Write-Host "[厂序] $text" -ForegroundColor Cyan }
function Write-Warn2([string]$text) { Write-Host "[提示] $text" -ForegroundColor Yellow }
function Write-Fail([string]$text) { Write-Host "[错误] $text" -ForegroundColor Red }
function Exit-WithMessage([string]$text) {
  Write-Fail $text
  Read-Host '按回车键退出'
  exit 1
}

# 1. 端口：环境变量 PORT > .env 的 PORT > 默认 8787（与 start.ps1 / stop.ps1 保持一致）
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
$url = "http://127.0.0.1:$port"

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) { Exit-WithMessage '未检测到 Node.js，请先安装 Node.js 24 或更高版本。' }

# 2. 停止旧服务（只停止本项目的 server.js）
$connection = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($connection) {
  $processId = $connection.OwningProcess
  $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$processId" -ErrorAction SilentlyContinue
  $commandLine = [string]$processInfo.CommandLine
  $isFactoryServer = $processInfo -and $processInfo.Name -eq 'node.exe' -and $commandLine -match 'backend[\\/]dist[\\/]server\.js'
  if (-not $isFactoryServer) {
    Exit-WithMessage "端口 $port 被其他进程占用（PID $processId，$($processInfo.Name)），未做任何停止操作。请先确认该进程归属。"
  }
  Write-Step "停止旧服务（PID $processId）..."
  Stop-Process -Id $processId
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 250
    if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { break }
  }
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    Exit-WithMessage "端口 $port 仍被占用，停止失败。"
  }
} else {
  Write-Step "端口 $port 当前空闲，直接启动。"
}

# 3. 构建（默认执行；失败则不下发新进程，避免半更新状态）
if (-not $NoBuild) {
  Write-Step '重新构建后端与前端...'
  & npm run build
  if ($LASTEXITCODE -ne 0) { Exit-WithMessage '构建失败，已保留旧进程状态未启动新服务。请查看上方错误后重试。' }
} else {
  Write-Warn2 '已跳过构建（-NoBuild）。'
}

$serverFile = Join-Path $root 'backend\dist\server.js'
$indexFile = Join-Path $root 'frontend\dist\index.html'
if (-not (Test-Path $serverFile) -or -not (Test-Path $indexFile)) {
  Exit-WithMessage '缺少构建产物（backend/dist/server.js 或 frontend/dist/index.html），请去掉 -NoBuild 重新执行。'
}

# 4. 启动：隐藏窗口、日志写入 data\logs，避免依赖当前终端
$logDir = Join-Path $root 'data\logs'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
$outLog = Join-Path $logDir 'server.out.log'
$errLog = Join-Path $logDir 'server.err.log'

Write-Step "启动服务：$url"
$serverProcess = Start-Process -FilePath $nodeCommand.Source `
  -ArgumentList 'backend/dist/server.js' `
  -WorkingDirectory $root `
  -WindowStyle Hidden `
  -RedirectStandardOutput $outLog `
  -RedirectStandardError $errLog `
  -PassThru

# 5. 等待就绪（/api/v1/ready 会真实查询数据库）
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  if ($serverProcess.HasExited) { break }
  try {
    $probe = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/v1/ready" -TimeoutSec 2
    if ($probe.StatusCode -eq 200) { $ready = $true; break }
  } catch { Start-Sleep -Milliseconds 1000 }
}

if (-not $ready) {
  Write-Fail "服务未能就绪（PID $($serverProcess.Id)）。"
  Write-Host "  输出日志：$outLog" -ForegroundColor DarkGray
  Write-Host "  错误日志：$errLog" -ForegroundColor DarkGray
  if (Test-Path $errLog) {
    $tail = Get-Content $errLog -Tail 12
    if ($tail) { Write-Host '  最近错误：' -ForegroundColor DarkGray; $tail | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray } }
  }
  Read-Host '按回车键退出'
  exit 1
}

Write-Host ''
Write-Step "厂序已就绪：$url"
Write-Host "  进程 ID：$($serverProcess.Id)　日志：data\logs\server.out.log" -ForegroundColor DarkGray
Write-Host '  演示账号：admin / Demo@2026（其余见 README 第 6 节）' -ForegroundColor DarkGray
Write-Host '  停止服务：双击“停止厂序.bat”，或在任务管理器结束该 node 进程。' -ForegroundColor DarkGray
Write-Host ''
if (-not $NoBrowser) { Start-Process $url }
exit 0
