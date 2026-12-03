# 厂序 FactoryFlow · 一键启动脚本（Windows PowerShell 5.1+）
# 作用：检查 Node.js → 补装依赖（仅首次）→ 迁移/合成数据 → 缺构建时构建 → 启动服务 → 自动打开浏览器。
# 说明：本脚本只串行调用 README 中已登记的 npm 命令，不新增业务逻辑，也不修改数据规则。

param(
  # 仅用于无人值守/自动化验证：启动后不打开浏览器
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
try { $Host.UI.RawUI.WindowTitle = '厂序 FactoryFlow - 本地服务' } catch { }

function Write-Step([string]$text) { Write-Host "[厂序] $text" -ForegroundColor Cyan }
function Write-Fail([string]$text) { Write-Host "[错误] $text" -ForegroundColor Red }
function Stop-WithMessage([string]$text) {
  Write-Fail $text
  Read-Host '按回车键退出'
  exit 1
}

$port = 8787

# 1. 端口优先级：环境变量 PORT > .env 的 PORT > 默认 8787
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

# 2. 检查 Node.js 版本（项目要求 >= 24）
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  Stop-WithMessage '未检测到 Node.js。请先安装 Node.js 24 或更高版本（nodejs.org），再双击启动。'
}
$nodeVersion = (& node --version).Trim().TrimStart('v')
$nodeMajor = [int](($nodeVersion -split '\.')[0])
if ($nodeMajor -lt 24) {
  Stop-WithMessage "当前 Node.js 版本为 $nodeVersion，项目要求 24 或更高。请升级后重试。"
}

# 3. 服务已在运行：直接打开浏览器，不重复启动
try {
  $health = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/v1/health" -TimeoutSec 3
  if ($health.StatusCode -eq 200) {
    Write-Step "服务已在运行：$url，正在打开浏览器。"
    if (-not $NoBrowser) { Start-Process $url }
    Start-Sleep -Milliseconds 800
    exit 0
  }
} catch { }

# 4. 依赖：node_modules 缺失时按锁文件安装（首次需要网络，之后不再执行）
if (-not (Test-Path (Join-Path $root 'node_modules\fastify\package.json'))) {
  Write-Step '首次运行：正在按 package-lock.json 安装依赖（需要网络，只需一次）...'
  & npm ci --prefer-offline --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage '依赖安装失败。请检查网络（或 npm 镜像）后在本目录执行 npm ci 再重试。'
  }
} else {
  Write-Step '依赖已就绪。'
}

# 5. 数据库：必要时创建结构并写入合成演示数据；已有库只做幂等迁移检查
$dbPath = Join-Path $root 'data\factory.db'
if (-not (Test-Path $dbPath)) {
  Write-Step '初始化数据库结构...'
  & npm run migrate
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage '数据库迁移失败，请查看上方输出。' }
  Write-Step '写入合成演示账号与演示订单...'
  & npm run seed
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage '演示数据初始化失败，请查看上方输出。' }
} else {
  Write-Step '数据库已存在，检查迁移状态（幂等）。'
  & npm run migrate
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage '数据库迁移检查失败，请查看上方输出。' }
}

# 6. 构建产物：缺失时构建（正常交付包内已包含 dist，通常不会触发）
$serverFile = Join-Path $root 'backend\dist\server.js'
$indexFile = Join-Path $root 'frontend\dist\index.html'
if (-not (Test-Path $serverFile) -or -not (Test-Path $indexFile)) {
  Write-Step '缺少构建产物，正在构建前后端（首次约需数十秒）...'
  & npm run build
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage '构建失败，请查看上方输出。' }
} else {
  Write-Step '构建产物已就绪。'
}

# 7. 启动服务，等待就绪后自动打开浏览器
Write-Step "正在启动服务：$url"
$serverProcess = Start-Process -FilePath $nodeCommand.Source `
  -ArgumentList 'backend/dist/server.js' `
  -WorkingDirectory $root `
  -NoNewWindow -PassThru

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  if ($serverProcess.HasExited) { break }
  try {
    $probe = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/v1/ready" -TimeoutSec 2
    if ($probe.StatusCode -eq 200) { $ready = $true; break }
  } catch { Start-Sleep -Milliseconds 1000 }
}

if ($ready) {
  Write-Host ''
  Write-Step "厂序已就绪：$url"
  Write-Host '  演示账号：admin / Demo@2026（其余账号见 README 第 6 节）' -ForegroundColor DarkGray
  Write-Host '  停止服务：在本窗口按 Ctrl+C，或双击“停止厂序.bat”。' -ForegroundColor DarkGray
  Write-Host ''
  if (-not $NoBrowser) { Start-Process $url }
} else {
  Write-Fail '服务未能在 60 秒内就绪，请查看上方日志（常见原因：端口被占用）。'
}

$serverProcess.WaitForExit()
if (-not $ready) { Read-Host '按回车键退出' }
exit $serverProcess.ExitCode
