function Invoke-StrawberryInstaller {
    [CmdletBinding()]
    param(
        [string]$Version = "latest",
        [switch]$Uninstall
    )

    $ErrorActionPreference = "Stop"

    $Repo = "kittyboy06/Strawberry"
    $InstallRoot = Join-Path $env:LOCALAPPDATA "Strawberry"
    $BinDir = Join-Path $InstallRoot "bin"
    $ExePath = Join-Path $BinDir "strawberry.exe"
    $StartupVbs = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\StrawberryDaemon.vbs"

    function Remove-StrawberryFromPath {
        $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
        if (-not $userPath) { return }
        $parts = $userPath -split ";" | Where-Object {
            $_ -and ($_.Trim().TrimEnd("\") -ine $BinDir.TrimEnd("\"))
        }
        [Environment]::SetEnvironmentVariable("Path", ($parts -join ";"), "User")
    }

    function Add-StrawberryToPath {
        $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
        $entries = @()
        if ($userPath) {
            $entries = $userPath -split ";" | Where-Object { $_ }
        }
        $alreadyPresent = $entries | Where-Object {
            $_.Trim().TrimEnd("\") -ieq $BinDir.TrimEnd("\")
        }
        if (-not $alreadyPresent) {
            $newPath = if ($userPath) { "$($userPath.TrimEnd(';'));$BinDir" } else { $BinDir }
            [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
            Write-Host "[+] Added $BinDir to user PATH." -ForegroundColor Green
        } else {
            Write-Host "[=] $BinDir is already in user PATH." -ForegroundColor DarkGray
        }

        if (($env:PATH -split ";") -notcontains $BinDir) {
            $env:PATH = "$env:PATH;$BinDir"
        }
    }

    if ($Uninstall) {
        Write-Host "Uninstalling Strawberry CLI..." -ForegroundColor Yellow
        Stop-Process -Name "strawberry" -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 300

        Remove-StrawberryFromPath
        if (Test-Path $StartupVbs) {
            Remove-Item $StartupVbs -Force -ErrorAction SilentlyContinue
        }
        if (Test-Path $InstallRoot) {
            Remove-Item $InstallRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
        Write-Host "[OK] Strawberry CLI uninstalled." -ForegroundColor Green
        return
    }

    Write-Host ""
    Write-Host "  Strawberry CLI - Terminal Installer" -ForegroundColor Red
    Write-Host "  Target: $ExePath" -ForegroundColor DarkGray
    Write-Host ""

    # Ensure TLS 1.2+ for older Windows PowerShell 5.1 hosts
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

    if ($Version -eq "latest") {
        $ResolvedVersion = "latest"
        try {
            $releaseInfo = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "Strawberry-Installer" } -UseBasicParsing
            if ($releaseInfo -and $releaseInfo.tag_name) {
                $ResolvedVersion = [string]$releaseInfo.tag_name
            }
        }
        catch {
            $ResolvedVersion = "latest"
        }

        if ($ResolvedVersion -ne "latest") {
            $BaseUrl = "https://github.com/$Repo/releases/download/$ResolvedVersion"
        } else {
            $BaseUrl = "https://github.com/$Repo/releases/latest/download"
        }
    } else {
        $Tag = if ($Version.StartsWith("v")) { $Version } else { "v$Version" }
        $ResolvedVersion = $Tag
        $BaseUrl = "https://github.com/$Repo/releases/download/$Tag"
    }

    $TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("strawberry-install-" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $TempDir -Force | Out-Null

    try {
        $TempExe = Join-Path $TempDir "strawberry.exe"
        $TempSums = Join-Path $TempDir "SHA256SUMS.txt"

        Write-Host "[1/5] Downloading strawberry.exe ($ResolvedVersion)..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri "$BaseUrl/strawberry.exe" -OutFile $TempExe -UseBasicParsing

        Write-Host "[2/5] Verifying SHA-256 checksum..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri "$BaseUrl/SHA256SUMS.txt" -OutFile $TempSums -UseBasicParsing
        $ExpectedLine = Get-Content $TempSums | Where-Object { $_ -match "\bstrawberry\.exe$" } | Select-Object -First 1
        if (-not $ExpectedLine) {
            throw "Could not find strawberry.exe entry in SHA256SUMS.txt."
        }
        $ExpectedHash = ($ExpectedLine -split "\s+")[0].Trim().ToLowerInvariant()
        $ActualHash = (Get-FileHash -Path $TempExe -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($ActualHash -ne $ExpectedHash) {
            throw "SHA-256 checksum mismatch! Expected $ExpectedHash, got $ActualHash"
        }
        Write-Host "      SHA-256 verified ($ActualHash)" -ForegroundColor Green

        Write-Host "[3/5] Installing to $BinDir..." -ForegroundColor Cyan
        Stop-Process -Name "strawberry" -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 300

        New-Item -ItemType Directory -Path $BinDir -Force | Out-Null
        Copy-Item -Path $TempExe -Destination $ExePath -Force

        # Remove any legacy plain-text .env from earlier installations
        $LegacyEnv = Join-Path $InstallRoot ".env"
        if (Test-Path $LegacyEnv) {
            Remove-Item $LegacyEnv -Force -ErrorAction SilentlyContinue
            Write-Host "      Removed legacy plain-text .env" -ForegroundColor DarkGray
        }

        Write-Host "[4/5] Configuring PATH and Windows Startup..." -ForegroundColor Cyan
        Add-StrawberryToPath
        & $ExePath install-startup | Out-Null

        Write-Host "[5/5] Syncing catalog and starting background daemon..." -ForegroundColor Cyan
        & $ExePath sync
        & $ExePath daemon --detach

        Write-Host ""
        Write-Host "[OK] Strawberry installed successfully!" -ForegroundColor Green
        Write-Host "    Run 'strawberry' (or 'strawberry pro') in this or a new terminal." -ForegroundColor White
        Write-Host ""
    }
    finally {
        if (Test-Path $TempDir) {
            Remove-Item $TempDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

$installerParams = @{}
if ($env:STRAWBERRY_VERSION) {
    $installerParams["Version"] = $env:STRAWBERRY_VERSION
}
if ($env:STRAWBERRY_UNINSTALL -eq "1" -or $args -contains "-Uninstall") {
    $installerParams["Uninstall"] = $true
}

Invoke-StrawberryInstaller @installerParams
