@echo off
rem ASCII only + CRLF. A Chinese file name inside a .bat is parsed byte-wise on
rem machines whose code page is not GBK, which breaks the script. So we do not
rem hardcode the exe name: launch the single .exe sitting next to this file.
cd /d "%~dp0"
set "FOUND="
for %%f in (*.exe) do (
  if not defined FOUND (
    set "FOUND=1"
    start "" "%%~ff"
  )
)
if not defined FOUND (
  echo [bimo] cannot find the executable in this folder.
  pause
)
