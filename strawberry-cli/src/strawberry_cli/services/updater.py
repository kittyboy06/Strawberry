"""Automatic self-updater for Strawberry CLI via GitHub Releases."""

import hashlib
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Optional
import httpx

from strawberry_cli.core.config import config

GITHUB_REPO = "kittyboy06/Strawberry"
RELEASES_LATEST_URL = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
DEFAULT_CHECK_INTERVAL_SECONDS = 900  # 15 minutes (respects GitHub API rate limits)


def parse_version(version_str: str) -> tuple[int, ...]:
    """Parses a semver/tag string like 'v1.0.1' or '1.0.1' into a comparable tuple."""
    cleaned = version_str.strip().lstrip("vV")
    parts = re.findall(r"\d+", cleaned.split("-")[0])
    return tuple(int(p) for p in parts) if parts else (0,)


def is_newer_version(remote_tag: str, current_version: str) -> bool:
    """Returns True if `remote_tag` is strictly newer than `current_version`."""
    return parse_version(remote_tag) > parse_version(current_version)


def extract_sha256_for_asset(checksums_text: str, asset_name: str = "strawberry.exe") -> Optional[str]:
    """Extracts the expected lowercase SHA-256 hex digest for `asset_name`."""
    for line in checksums_text.splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) >= 2 and parts[-1].lstrip("*").lower() == asset_name.lower():
            digest = parts[0].strip().lower()
            if re.fullmatch(r"[0-9a-f]{64}", digest):
                return digest
    return None


def cleanup_old_binaries(exe_dir: Optional[Path] = None) -> int:
    """Removes leftover `.old` backup binaries from previous self-updates."""
    target_dir = exe_dir or (Path(sys.executable).parent if getattr(sys, "frozen", False) else None)
    if target_dir is None or not target_dir.exists():
        return 0

    removed = 0
    for pattern in ("strawberry.exe.old*", "strawberry.exe.new*"):
        for item in target_dir.glob(pattern):
            try:
                item.unlink(missing_ok=True)
                removed += 1
            except Exception:
                pass
    return removed


class AutoUpdater:
    """Checks GitHub Releases and performs SHA-256 verified self-updates."""

    def __init__(self, check_interval_seconds: int = DEFAULT_CHECK_INTERVAL_SECONDS):
        self.check_interval_seconds = check_interval_seconds
        self._last_check_monotonic: float = 0.0

    def should_check(self, force: bool = False) -> bool:
        """Rate-limits update checks to avoid hitting GitHub API limits."""
        if force or self._last_check_monotonic == 0.0:
            return True
        return (time.monotonic() - self._last_check_monotonic) >= self.check_interval_seconds

    def fetch_latest_release(self) -> Optional[dict[str, Any]]:
        """Fetches latest release metadata from GitHub Releases API."""
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": f"Strawberry-CLI/{config.version}",
        }
        with httpx.Client(timeout=config.network_timeout_seconds, follow_redirects=True) as client:
            res = client.get(RELEASES_LATEST_URL, headers=headers)
            if res.status_code != 200:
                return None
            data = res.json()
            return data if isinstance(data, dict) else None

    def check_and_update(
        self,
        force: bool = False,
        exe_path: Optional[Path] = None,
    ) -> dict[str, Any]:
        """Checks for a newer release and updates `strawberry.exe` if available."""
        if not getattr(sys, "frozen", False) and exe_path is None:
            return {"status": "skipped_not_frozen", "updated": False}

        if sys.platform != "win32" and exe_path is None:
            return {"status": "skipped_non_windows", "updated": False}

        if not self.should_check(force=force):
            return {"status": "throttled", "updated": False}

        self._last_check_monotonic = time.monotonic()

        try:
            release = self.fetch_latest_release()
            if not release:
                return {"status": "no_release_info", "updated": False}

            tag_name = str(release.get("tag_name", "")).strip()
            if not tag_name or not is_newer_version(tag_name, config.version):
                return {"status": "up_to_date", "updated": False, "version": config.version}

            assets = release.get("assets") or []
            exe_url: Optional[str] = None
            sums_url: Optional[str] = None
            for asset in assets:
                name = str(asset.get("name", "")).lower()
                url = str(asset.get("browser_download_url", ""))
                if name == "strawberry.exe" and url:
                    exe_url = url
                elif name == "sha256sums.txt" and url:
                    sums_url = url

            if not exe_url or not sums_url:
                return {"status": "missing_release_assets", "updated": False, "tag": tag_name}

            target_exe = exe_path or Path(sys.executable)
            temp_new = target_exe.with_name(f"{target_exe.name}.new")
            backup_old = target_exe.with_name(f"{target_exe.name}.old.{os.getpid()}")

            with httpx.Client(timeout=60.0, follow_redirects=True) as client:
                sums_res = client.get(sums_url)
                if sums_res.status_code != 200:
                    return {"status": "checksum_download_failed", "updated": False}

                expected_sha = extract_sha256_for_asset(sums_res.text, "strawberry.exe")
                if not expected_sha:
                    return {"status": "checksum_missing_entry", "updated": False}

                exe_res = client.get(exe_url)
                if exe_res.status_code != 200:
                    return {"status": "binary_download_failed", "updated": False}

                actual_sha = hashlib.sha256(exe_res.content).hexdigest().lower()
                if actual_sha != expected_sha:
                    return {
                        "status": "checksum_mismatch",
                        "updated": False,
                        "expected": expected_sha,
                        "actual": actual_sha,
                    }

                temp_new.write_bytes(exe_res.content)

            # Atomic Windows binary swap: rename running exe -> .old.<pid>, then .new -> exe
            try:
                if target_exe.exists():
                    target_exe.replace(backup_old)
                temp_new.replace(target_exe)
            except Exception as swap_err:
                if not target_exe.exists() and backup_old.exists():
                    try:
                        backup_old.replace(target_exe)
                    except Exception:
                        pass
                temp_new.unlink(missing_ok=True)
                return {"status": "swap_failed", "updated": False, "error": str(swap_err)}

            return {
                "status": "updated",
                "updated": True,
                "from_version": config.version,
                "to_version": tag_name,
                "exe_path": str(target_exe),
            }
        except Exception as exc:
            return {"status": "error", "updated": False, "error": str(exc)}


def spawn_updated_daemon(exe_path: Optional[Path] = None) -> bool:
    """Spawns the newly updated `strawberry.exe daemon` in a hidden background process."""
    if sys.platform != "win32":
        return False

    try:
        target = str(exe_path or Path(sys.executable))
        CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0  # SW_HIDE

        spawn_env = os.environ.copy()
        spawn_env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
        for pyi_var in ("_MEIPASS2", "_PYI_APPLICATION_HOME_DIR", "_PYI_PARENT_PROCESS_LEVEL"):
            spawn_env.pop(pyi_var, None)

        subprocess.Popen(
            [target, "daemon"],
            env=spawn_env,
            creationflags=CREATE_NO_WINDOW,
            startupinfo=startupinfo,
            close_fds=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
        )
        return True
    except Exception:
        return False


auto_updater = AutoUpdater()
