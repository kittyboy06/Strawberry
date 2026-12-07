import hashlib
import httpx
from strawberry_cli.core.config import config
from strawberry_cli.services.updater import (
    AutoUpdater,
    cleanup_old_binaries,
    extract_sha256_for_asset,
    is_newer_version,
    parse_version,
    spawn_updated_daemon,
)


def test_version_comparison():
    assert parse_version("v1.0.1") == (1, 0, 1)
    assert parse_version("1.2.0") == (1, 2, 0)
    assert is_newer_version("v1.0.2", "1.0.1") is True
    assert is_newer_version("v1.1.0", "1.0.9") is True
    assert is_newer_version("v1.0.1", "1.0.1") is False
    assert is_newer_version("v1.0.0", "1.0.1") is False


def test_extract_sha256_for_asset():
    sha = "a" * 64
    sums = f"{'b' * 64}  Strawberry_Setup.exe\n{sha}  strawberry.exe\n"
    assert extract_sha256_for_asset(sums, "strawberry.exe") == sha
    assert extract_sha256_for_asset(sums, "missing.exe") is None


def test_auto_updater_swaps_binary_when_sha_matches(tmp_path, monkeypatch):
    target_exe = tmp_path / "strawberry.exe"
    target_exe.write_bytes(b"old-binary-content")

    new_bytes = b"new-binary-content-v9.9.9"
    new_sha = hashlib.sha256(new_bytes).hexdigest()
    sums_text = f"{new_sha}  strawberry.exe\n"

    release_payload = {
        "tag_name": "v9.9.9",
        "assets": [
            {"name": "strawberry.exe", "browser_download_url": "https://example.test/strawberry.exe"},
            {"name": "SHA256SUMS.txt", "browser_download_url": "https://example.test/SHA256SUMS.txt"},
        ],
    }

    def fake_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/releases/latest"):
            return httpx.Response(200, json=release_payload)
        if request.url.path.endswith("/SHA256SUMS.txt"):
            return httpx.Response(200, text=sums_text)
        if request.url.path.endswith("/strawberry.exe"):
            return httpx.Response(200, content=new_bytes)
        return httpx.Response(404)

    transport = httpx.MockTransport(fake_handler)
    orig_client = httpx.Client

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return orig_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", mock_client)
    monkeypatch.setattr("sys.frozen", True, raising=False)

    updater = AutoUpdater(check_interval_seconds=0)
    res = updater.check_and_update(force=True, exe_path=target_exe)

    assert res["updated"] is True
    assert res["to_version"] == "v9.9.9"
    assert res["from_version"] == config.version
    assert target_exe.read_bytes() == new_bytes
    assert cleanup_old_binaries(tmp_path) >= 1


def test_auto_updater_aborts_on_checksum_mismatch(tmp_path, monkeypatch):
    target_exe = tmp_path / "strawberry.exe"
    target_exe.write_bytes(b"original-safe-binary")

    bad_bytes = b"corrupted-binary"
    wrong_sha = "0" * 64
    sums_text = f"{wrong_sha}  strawberry.exe\n"

    release_payload = {
        "tag_name": "v9.9.9",
        "assets": [
            {"name": "strawberry.exe", "browser_download_url": "https://example.test/strawberry.exe"},
            {"name": "SHA256SUMS.txt", "browser_download_url": "https://example.test/SHA256SUMS.txt"},
        ],
    }

    def fake_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/releases/latest"):
            return httpx.Response(200, json=release_payload)
        if request.url.path.endswith("/SHA256SUMS.txt"):
            return httpx.Response(200, text=sums_text)
        if request.url.path.endswith("/strawberry.exe"):
            return httpx.Response(200, content=bad_bytes)
        return httpx.Response(404)

    transport = httpx.MockTransport(fake_handler)
    orig_client = httpx.Client

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return orig_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", mock_client)
    monkeypatch.setattr("sys.frozen", True, raising=False)

    updater = AutoUpdater(check_interval_seconds=0)
    res = updater.check_and_update(force=True, exe_path=target_exe)

    assert res["updated"] is False
    assert res["status"] == "checksum_mismatch"
    assert target_exe.read_bytes() == b"original-safe-binary"


def test_spawn_updated_daemon_creates_no_window(tmp_path, monkeypatch):
    import subprocess
    import sys

    if sys.platform != "win32":
        return

    captured = {}

    def fake_popen(cmd, **kwargs):
        captured["cmd"] = cmd
        captured["kwargs"] = kwargs

    monkeypatch.setattr(subprocess, "Popen", fake_popen)
    fake_exe = tmp_path / "strawberry.exe"

    assert spawn_updated_daemon(exe_path=fake_exe) is True
    assert captured["cmd"] == [str(fake_exe), "daemon"]
    flags = captured["kwargs"]["creationflags"]
    assert flags == getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    assert not (flags & 0x00000008)  # Must not combine with DETACHED_PROCESS
    assert captured["kwargs"]["startupinfo"].wShowWindow == 0
    assert captured["kwargs"]["stdin"] == subprocess.DEVNULL
    assert captured["kwargs"]["stdout"] == subprocess.DEVNULL
    assert captured["kwargs"]["stderr"] == subprocess.DEVNULL
