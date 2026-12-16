param([string]$Sdk, [string]$OutFile = 'build/vgc-companion-debug.apk',
    [string]$Keystore = $env:VGC_SIGNING_KEYSTORE)
$ErrorActionPreference = 'Stop'
$Project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Project
$PreferredJdk = 'C:\Tools\jdk\jdk-17.0.20+8'
if (!$env:JAVA_HOME -and (Test-Path -LiteralPath "$PreferredJdk\bin\javac.exe")) {
    $env:JAVA_HOME = $PreferredJdk
}
if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath "$env:JAVA_HOME\bin\javac.exe" -PathType Leaf)) {
    throw 'Set JAVA_HOME to an installed JDK with bin\javac.exe.'
}
function Get-AndroidBuildTools([string]$Root) {
    $ToolsPath = Join-Path $Root 'build-tools'
    if (!(Test-Path -LiteralPath $ToolsPath -PathType Container)) { return }
    Get-ChildItem -LiteralPath $ToolsPath -Directory |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } |
        Sort-Object { [version]$_.Name } -Descending |
        Where-Object {
            $path = $_.FullName
            !(('aapt2.exe','d8.bat','apksigner.bat','zipalign.exe') | Where-Object {
                !(Test-Path -LiteralPath (Join-Path $path $_) -PathType Leaf)
            })
        } | Select-Object -First 1
}
$Candidates = if ($Sdk) { @($Sdk) } else {
    @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, 'C:\Tools\android-sdk', "$env:LOCALAPPDATA\Android\Sdk", "$Project\build\android-sdk")
}
foreach ($Root in $Candidates) {
    if (!$Root) { continue }
    $Platform = Join-Path $Root 'platforms/android-35/android.jar'
    if (!(Test-Path -LiteralPath $Platform -PathType Leaf)) { continue }
    $Tools = Get-AndroidBuildTools $Root
    if ($Tools) { break }
}
if (!$Tools) { throw 'Android SDK with Platform 35 and Build-Tools is required. Set ANDROID_HOME or pass -Sdk.' }
$Build = Join-Path $Project 'build'
$Classes = Join-Path $Build 'classes'
$Dex = Join-Path $Build 'dex'
$Assets = Join-Path $Build 'assets'
New-Item -ItemType Directory -Force -Path $Build,$Classes,$Dex,$Assets | Out-Null
function Invoke-Checked($File, [string[]]$Arguments) {
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$File failed ($LASTEXITCODE)" }
}
$Javac = Join-Path $env:JAVA_HOME 'bin/javac.exe'
$Jar = Join-Path $env:JAVA_HOME 'bin/jar.exe'
$Keytool = Join-Path $env:JAVA_HOME 'bin/keytool.exe'
$Aapt = Join-Path $Tools.FullName 'aapt2.exe'
$ApkSigner = Join-Path $Tools.FullName 'apksigner.bat'
$D8 = Join-Path $Tools.FullName 'd8.bat'
$Unsigned = Join-Path $Build 'unsigned.apk'
$Zip = Join-Path $Build 'aligned.apk'
$Launcher = Join-Path $Build 'launcher-resources'
$ProjectKey = Join-Path $Project '.signing/debug.keystore'
if ($Keystore -and !(Test-Path -LiteralPath $Keystore -PathType Leaf)) { throw "Keystore file does not exist: $Keystore" }
$Key = if ($Keystore) { (Resolve-Path -LiteralPath $Keystore).Path } elseif (Test-Path -LiteralPath $ProjectKey -PathType Leaf) { $ProjectKey } else { Join-Path $Build 'debug.keystore' }
Invoke-Checked 'npm.cmd' @('run','build')
Invoke-Checked $Javac @('-encoding','UTF-8','--release','8','-classpath',$Platform,'-d',$Classes,'android/MainActivity.java','android/Showdown.java','android/SyncJob.java')
$Bytecode = @(Get-ChildItem -LiteralPath $Classes -Recurse -Filter '*.class' | ForEach-Object FullName)
Invoke-Checked $D8 (@('--min-api','26','--lib',$Platform,'--output',$Dex) + $Bytecode)
Copy-Item -LiteralPath 'dist/index.html','dist/snapshot.json' -Destination $Assets -Force
Copy-Item -LiteralPath 'dist/assets' -Destination $Assets -Recurse -Force
Invoke-Checked 'python' @('scripts/build-launcher-icons.py',$Launcher)
Invoke-Checked $Aapt @('compile','--dir',"$Launcher/res",'-o',"$Launcher/resources.zip")
Invoke-Checked $Aapt @('link','-o',$Unsigned,'-I',$Platform,'--manifest',"$Launcher/AndroidManifest.xml","$Launcher/resources.zip")
$ArchiveArgs = @('uf',$Unsigned,'-C',$Dex,'classes.dex','-C',$Build,'assets/index.html','-C',$Build,'assets/snapshot.json')
foreach ($Asset in Get-ChildItem -LiteralPath 'dist/assets' -File) {
    $ArchiveArgs += @('-C',$Build,"assets/assets/$($Asset.Name)")
}
Invoke-Checked $Jar $ArchiveArgs
$Archive = & $Jar tf $Unsigned
if ($LASTEXITCODE -ne 0 -or !($Archive -match '^assets/assets/index-.+\.js$') -or !($Archive -match '^assets/assets/index-.+\.css$') -or !($Archive -contains 'assets/snapshot.json')) { throw 'APK web assets are missing.' }
Invoke-Checked (Join-Path $Tools.FullName 'zipalign.exe') @('-f','4',$Unsigned,$Zip)
if (!(Test-Path -LiteralPath $Key)) {
    Invoke-Checked $Keytool @('-genkeypair','-keystore',$Key,'-storepass','android','-keypass','android','-alias','androiddebugkey','-keyalg','RSA','-keysize','2048','-validity','10000','-dname','CN=Android Debug,O=Android,C=US')
}
# Resolve against the PowerShell project location, independent of the host process directory.
$Destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutFile)
[void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Destination))
$StorePass = if ($env:VGC_SIGNING_STOREPASS) { 'env:VGC_SIGNING_STOREPASS' } else { 'pass:android' }
Invoke-Checked $ApkSigner @('sign','--ks',$Key,'--ks-pass',$StorePass,'--v4-signing-enabled','false','--out',$Destination,$Zip)
Invoke-Checked $ApkSigner @('verify','--verbose',$Destination)
