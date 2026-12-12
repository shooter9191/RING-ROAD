@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
set "NODE=C:\Users\ShooTer\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if not exist "%NODE%" set "NODE=node"
echo 正在启动冠军之路...
start "" http://127.0.0.1:5178/
"%NODE%" "%ROOT%tools\serve.mjs" 5178
