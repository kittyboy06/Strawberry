import sys
from strawberry_cli.services.daemon import (
    acquire_daemon_mutex,
    release_daemon_mutex,
    is_daemon_running,
    register_windows_startup,
    ensure_background_services,
)


def test_daemon_mutex_lifecycle():
    # If on windows, verify acquiring and releasing mutex works cleanly
    if sys.platform == "win32":
        acquired = acquire_daemon_mutex()
        assert acquired is True
        assert is_daemon_running() is True
        release_daemon_mutex()


def test_ensure_background_services(monkeypatch):
    # Ensure calling ensure_background_services executes cleanly without raising any exceptions
    ensure_background_services()


def test_start_daemon_background_uses_no_window_without_detached(monkeypatch):
    if sys.platform != "win32":
        return

    import subprocess
    import strawberry_cli.services.daemon as daemon_mod

    captured = {}

    def fake_popen(cmd, **kwargs):
        captured["cmd"] = cmd
        captured["kwargs"] = kwargs

    monkeypatch.setattr(daemon_mod, "is_daemon_running", lambda: False)
    monkeypatch.setattr(subprocess, "Popen", fake_popen)

    assert daemon_mod.start_daemon_background() is True
    flags = captured["kwargs"]["creationflags"]
    assert flags == getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    assert not (flags & 0x00000008)  # Must not combine with DETACHED_PROCESS
    si = captured["kwargs"]["startupinfo"]
    assert si.wShowWindow == 0
