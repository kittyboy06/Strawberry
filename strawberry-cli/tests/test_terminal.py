from strawberry_cli.core.terminal import close_host_terminal, find_host_shell_pid, get_ancestor_pids


def test_find_host_shell_pid_direct_cmd():
    proc_map = {
        100: (1, "explorer.exe"),
        200: (100, "cmd.exe"),
        300: (200, "strawberry.exe"),
    }
    assert find_host_shell_pid(300, proc_map) == 200


def test_find_host_shell_pid_skips_pyinstaller_onefile_wrapper():
    proc_map = {
        100: (1, "WindowsTerminal.exe"),
        200: (100, "powershell.exe"),
        300: (200, "strawberry.exe"),  # PyInstaller bootloader
        400: (300, "strawberry.exe"),  # Unpacked Python child
    }
    assert find_host_shell_pid(400, proc_map) == 200


def test_find_host_shell_pid_ignores_non_shell_parent():
    proc_map = {
        100: (1, "explorer.exe"),
        300: (100, "strawberry.exe"),
    }
    assert find_host_shell_pid(300, proc_map) is None


def test_close_host_terminal_is_noop_under_pytest():
    # PYTEST_CURRENT_TEST is set, so this must safely return without terminating anything
    close_host_terminal()


def test_get_ancestor_pids_includes_windows_terminal_and_shell():
    proc_map = {
        50: (1, "explorer.exe"),
        100: (50, "WindowsTerminal.exe"),
        200: (100, "cmd.exe"),
        300: (200, "strawberry.exe"),
        400: (300, "strawberry.exe"),
    }
    assert get_ancestor_pids(400, proc_map) == {300, 200, 100}
