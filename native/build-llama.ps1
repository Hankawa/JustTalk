param([string]$Src)
$ErrorActionPreference = 'Stop'
$env:PATH = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer;$env:PATH"
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -prerelease -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$cmake = "$vs\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"; $ninja = "$vs\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja"
# only the server and its libraries; the ggml libraries with the Vulkan and processor code stay those of the official release of the same version
$opt = '-DCMAKE_BUILD_TYPE=Release -DGGML_BACKEND_DL=ON -DBUILD_SHARED_LIBS=ON -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_WEBUI=OFF'
$flags = "/EHsc /d1trimfile:$Src\llama-jt\" # keeps this computer's folders out of the program
@"
@echo off
call "$vs\VC\Auxiliary\Build\vcvars64.bat"
set "PATH=$ninja;%PATH%"
"$cmake" -S "$Src\llama-jt" -B "$Src\build-llama" -G Ninja $opt "-DCMAKE_CXX_FLAGS=$flags" "-DCMAKE_C_FLAGS=/d1trimfile:$Src\llama-jt\" || exit /b 1
"$cmake" --build "$Src\build-llama" --target llama-server || exit /b 1
"@ | Set-Content -Encoding ascii "$Src\build-llama.cmd"
$p = Start-Process cmd.exe -ArgumentList "/c", "$Src\build-llama.cmd" -RedirectStandardOutput "$Src\build-llama.log" -RedirectStandardError "$Src\build-llama.err" -WindowStyle Hidden -Wait -PassThru
Get-Content "$Src\build-llama.log" -Tail 2
exit $p.ExitCode
