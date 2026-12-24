@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
echo Closing Orca...
taskkill /F /IM Orca.exe /T 2>nul
taskkill /F /IM orca-sidecar.exe /T 2>nul
timeout /t 1 /nobreak >nul
echo Copying updated build...
robocopy "%SCRIPT_DIR%dist-gemini\win-unpacked" "%SCRIPT_DIR%dist\win-unpacked" /E /NP /R:2 /W:1
echo Starting updated Orca...
start "" "%SCRIPT_DIR%dist\win-unpacked\Orca.exe"
echo Done!
