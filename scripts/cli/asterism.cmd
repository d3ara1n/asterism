@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
set "ASTERISM_PACKAGED=1"
"%~dp0..\..\Asterism.exe" "%~dp0..\app.asar\dist\main\headless.js" %*
exit /b %ERRORLEVEL%
