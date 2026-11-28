$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$recordPath = Join-Path $projectRoot 'data\server-process.json'
if (-not (Test-Path -LiteralPath $recordPath)) { Write-Output '没有由启动脚本记录的服务进程。'; exit 0 }
$record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$record.pid)" -ErrorAction SilentlyContinue
if (-not $processInfo) { Write-Output '服务进程已停止。'; exit 0 }
$expectedEntry = Join-Path $projectRoot 'server\main.mjs'
if ($processInfo.Name -ne 'node.exe' -or -not $processInfo.CommandLine.Contains($expectedEntry)) { throw '进程身份与本项目不符，未停止任何进程。' }
Stop-Process -Id ([int]$record.pid)
Write-Output "Typair 服务已停止，账号和消息数据仍保存在 $projectRoot\data。"
