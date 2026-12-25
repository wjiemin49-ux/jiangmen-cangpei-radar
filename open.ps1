$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
function Get-PreviewAddress {
 try {
  $session=Get-Content -Raw -Encoding utf8 'runtime/session.json' | ConvertFrom-Json
  if($session.url -notmatch '^http://127\.0\.0\.1:[0-9]+/[a-f0-9]{32}/$'){return}
  $response=Invoke-RestMethod -Uri ($session.url+'state') -TimeoutSec 2 -MaximumRedirection 0
  if($null -ne $response.revision){return $session.url}
 }catch{}
}
function Find-Node26 {
 $candidates=@()
 if($env:RADAR_NODE){$candidates+=$env:RADAR_NODE}
 $candidates+='D:\app\node.exe'
 $candidates+=(Get-Command node.exe -All -ErrorAction SilentlyContinue).Source
 foreach($c in ($candidates | Where-Object {$_} | Select-Object -Unique)){
  if(!(Test-Path -LiteralPath $c)){continue}
  try{
   & $c -e "require('node:sqlite')" 2>$null | Out-Null
   if($LASTEXITCODE -eq 0){return $c}
  }catch{}
 }
 return $null
}
$url=Get-PreviewAddress
if(!$url){
 $nodeBin=Find-Node26
 if(!$nodeBin){throw '未找到支持 node:sqlite 的 Node（需 Node 24/26+）。请安装新版 Node，或设置环境变量 RADAR_NODE 指向它后重试。'}
 New-Item -ItemType Directory -Force -Path runtime,inbox,logs|Out-Null
 $keyFile=Join-Path $HOME 'Desktop\黑客松deepseekAPI.txt'
 $nodeArgs=@('--permission','--allow-fs-read=.',"--allow-fs-write=runtime",'--allow-net')
 if($env:RADAR_DEEPSEEK_KEY_FILE){$keyFile=$env:RADAR_DEEPSEEK_KEY_FILE}
 if(Test-Path -LiteralPath $keyFile -PathType Leaf){
  $keyFile=(Get-Item -LiteralPath $keyFile).FullName
  $nodeArgs+=('"--allow-fs-read='+$keyFile+'"')
 }
 $nodeArgs+='server.mjs'
 Start-Process -FilePath $nodeBin -WorkingDirectory $PSScriptRoot -ArgumentList $nodeArgs -WindowStyle Hidden -RedirectStandardError (Join-Path $PSScriptRoot 'logs/server.err') -RedirectStandardOutput (Join-Path $PSScriptRoot 'logs/server.log')
 for($i=0;$i -lt 40 -and !$url;$i++){
  Start-Sleep -Milliseconds 500
  $url=Get-PreviewAddress
 }
}
if(!$url){throw ('服务启动失败，请查看 '+(Join-Path $PSScriptRoot 'logs\server.err'))}
Start-Process -FilePath $url
