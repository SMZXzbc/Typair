param(
  [string]$DevEcoPath = 'D:\DevEco Studio',
  [ValidateSet('debug','release')][string]$Mode = 'debug',
  [switch]$Production
)
$ErrorActionPreference = 'Stop'
$projectPath = $PSScriptRoot
$nodePath = Join-Path $DevEcoPath 'tools\node\node.exe'
$hvigorPath = Join-Path $DevEcoPath 'tools\hvigor\bin\hvigorw.js'
$javaPath = Join-Path $DevEcoPath 'jbr\bin\java.exe'
foreach ($toolPath in @($nodePath, $hvigorPath, $javaPath)) {
  if (-not (Test-Path -LiteralPath $toolPath)) { throw "未找到工具：$toolPath。请通过 -DevEcoPath 指定 DevEco Studio 安装目录。" }
}
if ($Production) {
  if ($Mode -ne 'release') { throw '正式发布构建需要同时指定 -Mode release -Production。' }
  & $nodePath (Join-Path $projectPath '..\scripts\configure-service.mjs') --verify-production
  if ($LASTEXITCODE -ne 0) { throw '正式 HTTPS 连接配置尚未完成，已停止上架构建。' }
  $buildProfile = Get-Content -LiteralPath (Join-Path $projectPath 'build-profile.json5') -Raw | ConvertFrom-Json
  $releaseProduct = $buildProfile.app.products | Where-Object { $_.name -eq 'release' }
  $releaseSigning = $buildProfile.app.signingConfigs | Where-Object { $_.name -eq $releaseProduct.signingConfig }
  if (-not $releaseProduct -or -not $releaseSigning) { throw '缺少 release 产品或对应的发布签名配置。' }
  $profileFile = Join-Path $projectPath $releaseSigning.material.profile
  $certificateFile = Join-Path $projectPath $releaseSigning.material.certpath
  if (-not (Test-Path -LiteralPath $profileFile) -or -not (Test-Path -LiteralPath $certificateFile)) { throw '发布证书或 Profile 文件不存在。' }
  $checkDirectory = Join-Path $projectPath 'build'
  New-Item -ItemType Directory -Path $checkDirectory -Force | Out-Null
  $checkFile = Join-Path $checkDirectory 'release-profile-check.json'
  $signTool = Join-Path $DevEcoPath 'sdk\default\openharmony\toolchains\lib\hap-sign-tool.jar'
  & $javaPath -jar $signTool verify-profile -inFile $profileFile -outFile $checkFile
  if ($LASTEXITCODE -ne 0) { throw '发布 Profile 签名校验失败。' }
  $check = Get-Content -LiteralPath $checkFile -Raw | ConvertFrom-Json
  $bundleName = (Get-Content -LiteralPath (Join-Path $projectPath 'AppScope\app.json5') -Raw | ConvertFrom-Json).app.bundleName
  if (-not $check.verifiedPassed -or $check.content.type -ne 'release' -or $check.content.'app-distribution-type' -ne 'app_gallery' -or $check.content.'bundle-info'.'bundle-name' -ne $bundleName) {
    throw 'Profile 必须是匹配当前包名的应用市场发布类型。'
  }
  $nowSeconds = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  if ($nowSeconds -lt $check.content.validity.'not-before' -or $nowSeconds -ge $check.content.validity.'not-after') { throw '发布 Profile 尚未生效或已经过期。' }
  $certificateText = (Get-Content -LiteralPath $certificateFile -Raw) -replace '\s', ''
  $profileCertificate = $check.content.'bundle-info'.'distribution-certificate' -replace '\s', ''
  if (-not $profileCertificate -or -not $certificateText.Contains($profileCertificate)) { throw '发布证书与 Profile 不匹配。' }
  Write-Output '发布 Profile、包名、证书及有效期已核对。'
}
$previousPath = $env:PATH
$previousSdk = $env:DEVECO_SDK_HOME
$previousJava = $env:JAVA_HOME
Push-Location -LiteralPath $projectPath
try {
  $env:DEVECO_SDK_HOME = Join-Path $DevEcoPath 'sdk'
  $env:JAVA_HOME = Join-Path $DevEcoPath 'jbr'
  $env:PATH = (Join-Path $DevEcoPath 'jbr\bin') + ';' + (Join-Path $DevEcoPath 'tools\node') + ';' + $env:PATH
  if ($Production) {
    & $nodePath $hvigorPath --mode project -p product=release -p "buildMode=$Mode" assembleApp --no-daemon
  } else {
    & $nodePath $hvigorPath --mode module -p module=entry@default -p product=default -p "buildMode=$Mode" assembleHap --no-daemon
  }
  if ($LASTEXITCODE -ne 0) { throw "Hvigor 构建失败，退出码 $LASTEXITCODE。详见 .hvigor\outputs\build-logs\build.log。" }
  if ($Production) {
    $appPackages = @(Get-ChildItem -LiteralPath (Join-Path $projectPath 'build\outputs\release') -Filter '*-signed.app')
    if ($appPackages.Count -ne 1) { throw '未找到唯一的正式签名 APP 产物。' }
    $embeddedProfile = Join-Path $checkDirectory 'release-app-profile.p7b'
    $embeddedChain = Join-Path $checkDirectory 'release-app-chain.cer'
    & $javaPath -jar $signTool verify-app -inFile $appPackages[0].FullName -outCertChain $embeddedChain -outProfile $embeddedProfile | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '生成的 APP 未通过签名及完整性校验。' }
    if ((Get-FileHash -LiteralPath $embeddedProfile -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $profileFile -Algorithm SHA256).Hash) { throw 'APP 内的 Profile 与所选发布 Profile 不一致。' }
    $embeddedCertificateText = (Get-Content -LiteralPath $embeddedChain -Raw) -replace '\s', ''
    if (-not $embeddedCertificateText.Contains($profileCertificate)) { throw 'APP 内的签名证书与发布 Profile 不一致。' }
    Write-Output '正式 APP 构建及签名校验通过；上架前仍需完成备案与功能验收。'
    $appPackages | Select-Object FullName, Length
  } else {
    Write-Output "本地 $Mode HAP 构建完成。安装时请使用与设备匹配的签名 HAP。"
    Get-ChildItem -LiteralPath (Join-Path $projectPath 'entry\build\default\outputs\default') -Filter '*.hap' | Select-Object FullName, Length
  }
} finally {
  Pop-Location
  $env:PATH = $previousPath
  $env:DEVECO_SDK_HOME = $previousSdk
  $env:JAVA_HOME = $previousJava
}
