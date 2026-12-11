@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

cd /d "%~dp0strawberry-download"

echo ============================================================
echo   Strawberry Download Page - Vercel Production Deployment
echo ============================================================
echo.

set "VERCEL_CMD=npx --yes vercel@latest"
where vercel >nul 2>nul
if not errorlevel 1 (
    set "VERCEL_CMD=vercel"
)

echo [1/3] Checking Vercel CLI authentication...
call %VERCEL_CMD% whoami >nul 2>nul
if errorlevel 1 (
    echo Not logged into Vercel. Launching login...
    call %VERCEL_CMD% login
    if errorlevel 1 (
        echo [ERROR] Vercel login failed.
        pause
        exit /b 1
    )
)
for /f "delims=" %%U in ('call %VERCEL_CMD% whoami 2^>nul') do set "VC_USER=%%U"
echo [OK] Logged in as: !VC_USER!
echo.

echo [2/3] Linking separate Vercel project for strawberry-download...
if not exist ".vercel\project.json" (
    echo Project not linked yet. Select "Create a new project" when prompted.
    call %VERCEL_CMD% link
    if errorlevel 1 (
        echo [ERROR] Vercel project link failed.
        pause
        exit /b 1
    )
)

echo [3/3] Deploying strawberry-download to Vercel production...
call %VERCEL_CMD% --prod
if errorlevel 1 (
    echo [ERROR] Vercel deployment failed.
    pause
    exit /b 1
)

echo.
echo [OK] Strawberry Download Page deployed!
pause
exit /b 0
