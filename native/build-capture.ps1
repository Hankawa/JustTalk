# native/bin/capture.exe, our own small program (native/capture). Needs Visual Studio C++; everybody else uses the file in native/bin.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$env:PATH = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer;$env:PATH"
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$tmp = Join-Path $env:TEMP 'jt-capture'; New-Item -ItemType Directory -Force $tmp | Out-Null
@"
@echo off
call "$vs\VC\Auxiliary\Build\vcvars64.bat" >nul
cd /d "$tmp"
cl /nologo /std:c++20 /EHsc /O2 /MT /W3 /Brepro "/d1trimfile:$root\\" "$root\native\capture\capture.cpp" /Fe:"$root\native\bin\capture.exe" /link /Brepro /SUBSYSTEM:CONSOLE d3d11.lib dxgi.lib windowsapp.lib user32.lib winmm.lib shell32.lib dwmapi.lib || exit /b 1
"@ | Set-Content -Encoding ascii "$tmp\build.cmd"
& cmd.exe /c "$tmp\build.cmd"
exit $LASTEXITCODE
