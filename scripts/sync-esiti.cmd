@echo off
rem Lanciato dall'attivita' pianificata "Tender AI DB - Esiti ANAC" il 15 di ogni mese (ANAC blocca GitHub).
rem unzip arriva da Git per Windows. Esito in tmp\sync-esiti.log
cd /d "%~dp0.."
set "PATH=%ProgramFiles%\nodejs;%ProgramFiles%\Git\usr\bin;%PATH%"
echo === %date% %time% >> tmp\sync-esiti.log
node --env-file=.env.local scripts\sync-esiti.mjs %* >> tmp\sync-esiti.log 2>&1
