# 一键运行全部离线自动验收（默认无密钥、默认不触发后台联网同步）。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File .\自检全部.ps1
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location -LiteralPath $PSScriptRoot
New-Item -ItemType Directory -Force -Path runtime, logs | Out-Null
$env:RADAR_AUTO_SYNC = '0'
$env:RADAR_BRIEF_TIMER = '0'

function Find-Node26 {
  $candidates = @()
  if ($env:RADAR_NODE) { $candidates += $env:RADAR_NODE }
  $candidates += 'D:\app\node.exe'
  $candidates += (Get-Command node.exe -All -ErrorAction SilentlyContinue).Source
  foreach ($c in ($candidates | Where-Object { $_ } | Select-Object -Unique)) {
    if (!(Test-Path -LiteralPath $c)) { continue }
    try {
      & $c -e "require('node:sqlite')" 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) { return $c }
    } catch {}
  }
  throw '未找到支持 node:sqlite 的 Node（需 Node 24/26+）。请先安装新版 Node 或设置 $env:RADAR_NODE。'
}

$nodeBin = Find-Node26
$nodeVer = (& $nodeBin -v)
$perm = @('--no-warnings', '--permission', '--allow-fs-read=.', '--allow-fs-write=logs', '--allow-fs-write=runtime', '--allow-child-process', '--allow-net')
$scripts = @(
  'verify.mjs',
  'verify-returns.mjs',
  'verify-handoffs.mjs',
  'verify-judge.mjs',
  'check-gaps.mjs',
  'verify-window.mjs',
  'check-host.mjs',
  'verify-judge-host.mjs',
  'verify-acceptance.mjs'
)
$logFile = Join-Path $PSScriptRoot 'logs\自检输出.log'
"=== 自检开始 $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') | Node $nodeVer ===" | Set-Content -LiteralPath $logFile -Encoding utf8
$failed = @()
foreach ($s in $scripts) {
  $head = "`n=== $s ==="
  Write-Output $head
  $head | Add-Content -LiteralPath $logFile -Encoding utf8
  & $nodeBin @perm $s 2>&1 | ForEach-Object { Write-Output $_; $_ | Add-Content -LiteralPath $logFile -Encoding utf8 }
  if ($LASTEXITCODE -ne 0) { $failed += $s }
}
$tail = "`n=== 汇总：运行 $($scripts.Count) 套脚本，失败 $($failed.Count) 套 $(if($failed.Count){'：'+($failed -join ', ')}) ==="
Write-Output $tail
$tail | Add-Content -LiteralPath $logFile -Encoding utf8
if ($failed.Count -gt 0) { exit 1 }
exit 0
