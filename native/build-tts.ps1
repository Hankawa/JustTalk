param([string]$Src)
$ErrorActionPreference = 'Stop'
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$cmake = "$vs\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"; $ninja = "$vs\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja"
cmd /c "`"$vs\VC\Auxiliary\Build\vcvars64.bat`" >nul && set PATH=$ninja;%PATH% && `"$cmake`" -S `"$Src\qwentts.cpp`" -B `"$Src\build-qtts`" -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_SOURCE_DIR=`"$($Src -replace '\\','/')/llama.cpp/ggml`" -DGGML_BACKEND_DL=ON -DBUILD_SHARED_LIBS=ON -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF && `"$cmake`" --build `"$Src\build-qtts`" --target tts-server"
if ($LASTEXITCODE) { exit $LASTEXITCODE }
