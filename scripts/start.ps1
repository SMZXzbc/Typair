param(
  [ValidateRange(1,65535)][int]$Port = 4317,
  [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$serverEntry = Join-Path $projectRoot 'server\main.mjs'
if (-not (Test-Path -LiteralPath $serverEntry)) { throw "服务端入口不存在：$serverEntry" }
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCommand) { throw '请先安装 Node.js 24 或更高版本。' }
$nodeVersion = & $nodeCommand.Source -p 'Number(process.versions.node.split(".")[0])'
if ([int]$nodeVersion -lt 24) { throw '需要 Node.js 24 或更高版本。' }
$runtimeDir = Join-Path $projectRoot 'data'
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
$healthUrl = "http://127.0.0.1:$Port/api/health"
$existing = $null
try { $existing = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 } catch { }
if ($existing -and $existing.data.ok -and $existing.data.name -eq 'chat-ing') {
  Write-Output "Typair 已在运行：http://127.0.0.1:$Port/"
} else {
  if ($existing) { throw "端口 $Port 已被其他服务使用，请选择其他 -Port。" }
  $env:PORT = "$Port"
  $env:HOST = '0.0.0.0'
  $env:DATA_DIR = $runtimeDir
  $stdoutPath = Join-Path $runtimeDir 'server.stdout.log'
  $stderrPath = Join-Path $runtimeDir 'server.stderr.log'
  $quotedEntry = '"' + $serverEntry + '"'
  $serverProcess = Start-Process -FilePath $nodeCommand.Source -ArgumentList @('--env-file-if-exists=.env', $quotedEntry) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath -PassThru
  @{ pid = $serverProcess.Id; port = $Port; serverEntry = $serverEntry; startedAt = (Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtimeDir 'server-process.json') -Encoding UTF8
  $ready = $false
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    Start-Sleep -Milliseconds 250
    if ($serverProcess.HasExited) { throw "服务启动失败，请查看 $stderrPath" }
    try {
      $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 1
      if ($health.data.ok -and $health.data.name -eq 'chat-ing') { $ready = $true; break }
    } catch { }
  }
  if (-not $ready) { throw "服务尚未就绪，请查看 $stderrPath" }
  Write-Output "Typair 已启动，进程 $($serverProcess.Id)。"
}
Write-Output "单人入口：http://127.0.0.1:$Port/"
Write-Output "双手机体验：http://127.0.0.1:$Port/lab.html"
$lanAddresses = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and $_.IPAddressToString -ne '127.0.0.1' -and $_.IPAddressToString -notlike '169.254*' }
foreach ($lanAddress in $lanAddresses) { Write-Output "同一局域网手机：http://$($lanAddress.IPAddressToString):$Port/" }
if (-not $NoOpen) { Start-Process "http://127.0.0.1:$Port/lab.html" }
