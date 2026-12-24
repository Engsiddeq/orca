@echo off
echo Closing Orca...
taskkill /F /IM Orca.exe /T 2>nul
taskkill /F /IM orca-sidecar.exe /T 2>nul
timeout /t 1 /nobreak >nul
echo Copying updated build...
robocopy "G:\Tools\Orca\orca-hybrid\dist-gemini\win-unpacked" "G:\Tools\Orca\orca-hybrid\dist\win-unpacked" /E /NP /R:2 /W:1
echo Starting updated Orca...
start "" "G:\Tools\Orca\orca-hybrid\dist\win-unpacked\Orca.exe"
echo Done!

