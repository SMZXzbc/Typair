@echo off
setlocal DisableDelayedExpansion

set "project=%~dp0harmony"
set "profile=%project%\build-profile.json5"
set "template=%project%\build-profile.example.json5"

if exist "%profile%" (
    echo Existing build profile kept.
) else (
    if not exist "%template%" (
        echo Build profile template is missing. Extract the complete source ZIP first.
        pause
        exit /b 1
    )
    copy /-y "%template%" "%profile%" <nul >nul
    if errorlevel 1 (
        echo Could not create the build profile. Check that the folder is writable.
        pause
        exit /b 1
    )
    echo Build profile created.
)

echo Open this folder in DevEco Studio:
echo "%project%"
echo Then connect your phone, configure automatic signing, and click Run.
pause
exit /b 0
