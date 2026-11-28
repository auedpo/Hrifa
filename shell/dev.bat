@echo off
cd /d "%~dp0"
corepack yarn dev --host 127.0.0.1 --port 5174 --strictPort
