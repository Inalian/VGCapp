param([string]$Sdk = "$env:USERPROFILE\AppData\Local\Android\Sdk", [string]$OutFile = 'build/vgc-companion-debug.apk',
    [string]$Keystore = $env:VGC_SIGNING_KEYSTORE)
$ErrorActionPreference = 'Stop'
$Project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Project
$env:JAVA_HOME = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { throw 'Set JAVA_HOME to a JDK.' }
$Tools = Get-ChildItem -LiteralPath (Join-Path $Sdk 'build-tools') -Directory | Sort-Object Name -Descending | Select-Object -First 1
$Platform = Join-Path $Sdk 'platforms/android-35/android.jar'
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
Invoke-Checked $Javac @('--release','8','-classpath',$Platform,'-d',$Classes,'android/MainActivity.java')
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
$Destination = [System.IO.Path]::GetFullPath($OutFile)
$StorePass = if ($env:VGC_SIGNING_STOREPASS) { 'env:VGC_SIGNING_STOREPASS' } else { 'pass:android' }
Invoke-Checked $ApkSigner @('sign','--ks',$Key,'--ks-pass',$StorePass,'--v4-signing-enabled','false','--out',$Destination,$Zip)
Invoke-Checked $ApkSigner @('verify','--verbose',$Destination)
