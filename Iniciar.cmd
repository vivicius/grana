@echo off
cd /d C:\Financas
echo Abrindo o Grana em http://127.0.0.1:5173  (feche esta janela para parar)
start "" http://127.0.0.1:5173
"%USERPROFILE%\.deno\bin\deno.exe" run -A dev.ts
