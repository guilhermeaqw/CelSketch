@echo off
setlocal
call "%ProgramFiles%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
cl /nologo /O2 /EHsc /std:c++17 /Fo"%TEMP%\cel-compose.obj" /Fe"%TEMP%\cel-compose.exe" "%~dp0native.cpp" || exit /b 1
call "%~dp0..\..\node_modules\.bin\electron.cmd" "%~dp0compare.cjs" %*
