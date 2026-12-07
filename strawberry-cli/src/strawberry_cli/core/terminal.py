"""Windows terminal helpers: Virtual Terminal ANSI support and host shell closure."""

import os
import sys
from typing import Optional

try:
    import ctypes
    from ctypes import wintypes
except ImportError:
    ctypes = None
    wintypes = None

SHELL_PROCESS_NAMES = frozenset({"cmd.exe", "powershell.exe", "pwsh.exe"})
TERMINAL_HOST_NAMES = SHELL_PROCESS_NAMES | frozenset({
    "windowsterminal.exe",
    "openconsole.exe",
    "conhost.exe",
    "code.exe",
    "strawberry.exe",
})


def enable_windows_vt_mode() -> None:
    """Enable Virtual Terminal processing for ANSI colors in Windows CMD/conhost."""
    if sys.platform != "win32" or ctypes is None:
        return
    try:
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
        mode = wintypes.DWORD()
        if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            # ENABLE_VIRTUAL_TERMINAL_PROCESSING = 0x0004
            kernel32.SetConsoleMode(handle, mode.value | 0x0004)
    except Exception:
        pass


def clear_console_screen() -> None:
    """Clears the console screen and resets cursor to (0, 0) on interactive TTYs."""
    try:
        if not sys.stdout.isatty():
            return
    except Exception:
        return

    if sys.platform == "win32" and ctypes is not None:
        try:
            class COORD(ctypes.Structure):
                _fields_ = [("X", wintypes.SHORT), ("Y", wintypes.SHORT)]

            class SMALL_RECT(ctypes.Structure):
                _fields_ = [
                    ("Left", wintypes.SHORT),
                    ("Top", wintypes.SHORT),
                    ("Right", wintypes.SHORT),
                    ("Bottom", wintypes.SHORT),
                ]

            class CONSOLE_SCREEN_BUFFER_INFO(ctypes.Structure):
                _fields_ = [
                    ("dwSize", COORD),
                    ("dwCursorPosition", COORD),
                    ("wAttributes", wintypes.WORD),
                    ("srWindow", SMALL_RECT),
                    ("dwMaximumWindowSize", COORD),
                ]

            kernel32 = ctypes.windll.kernel32
            handle = kernel32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
            csbi = CONSOLE_SCREEN_BUFFER_INFO()
            if kernel32.GetConsoleScreenBufferInfo(handle, ctypes.byref(csbi)):
                cells = csbi.dwSize.X * csbi.dwSize.Y
                written = wintypes.DWORD(0)
                origin = COORD(0, 0)
                kernel32.FillConsoleOutputCharacterW(
                    handle, ctypes.c_wchar(" "), cells, origin, ctypes.byref(written)
                )
                kernel32.FillConsoleOutputAttribute(
                    handle, csbi.wAttributes, cells, origin, ctypes.byref(written)
                )
                kernel32.SetConsoleCursorPosition(handle, origin)
        except Exception:
            pass

    sys.stdout.write("\033[2J\033[3J\033[H")
    sys.stdout.flush()


def find_host_shell_pid(
    current_pid: int,
    process_map: dict[int, tuple[int, str]],
) -> Optional[int]:
    """Walks ancestor processes from `current_pid` to find the host shell PID.

    Skips PyInstaller --onefile wrapper `strawberry.exe` ancestors so the
    underlying `cmd.exe` / `powershell.exe` / `pwsh.exe` process is found.
    """
    visited: set[int] = set()
    pid = current_pid

    while pid and pid not in visited:
        visited.add(pid)
        entry = process_map.get(pid)
        if entry is None:
            return None
        parent_pid, _ = entry
        if not parent_pid or parent_pid in visited:
            return None

        parent_entry = process_map.get(parent_pid)
        if parent_entry is None:
            return None

        _, parent_name = parent_entry
        lower_name = parent_name.lower()
        if lower_name in SHELL_PROCESS_NAMES:
            return parent_pid
        if lower_name == "strawberry.exe":
            pid = parent_pid
            continue
        return None

    return None


def get_ancestor_pids(
    current_pid: int,
    process_map: dict[int, tuple[int, str]],
) -> set[int]:
    """Returns the set of terminal/shell ancestor PIDs for `current_pid`."""
    ancestors: set[int] = set()
    visited: set[int] = set()
    pid = current_pid
    while pid and pid not in visited:
        visited.add(pid)
        entry = process_map.get(pid)
        if entry is None:
            break
        parent_pid, _ = entry
        if not parent_pid or parent_pid in visited:
            break
        parent_entry = process_map.get(parent_pid)
        if parent_entry is not None and parent_entry[1].lower() in TERMINAL_HOST_NAMES:
            ancestors.add(parent_pid)
        pid = parent_pid
    return ancestors


def get_current_ancestor_pids() -> set[int]:
    """Returns ancestor PIDs of the current process on Windows."""
    if sys.platform != "win32" or ctypes is None:
        return set()
    try:
        return get_ancestor_pids(os.getpid(), _get_windows_process_map())
    except Exception:
        return set()


def _get_windows_process_map() -> dict[int, tuple[int, str]]:
    """Returns {pid: (parent_pid, exe_name)} via Win32 Toolhelp32 snapshot."""
    if sys.platform != "win32" or ctypes is None:
        return {}

    TH32CS_SNAPPROCESS = 0x00000002

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [
            ("dwSize", wintypes.DWORD),
            ("cntUsage", wintypes.DWORD),
            ("th32ProcessID", wintypes.DWORD),
            ("th32DefaultHeapID", ctypes.POINTER(ctypes.c_ulong)),
            ("th32ModuleID", wintypes.DWORD),
            ("cntThreads", wintypes.DWORD),
            ("th32ParentProcessID", wintypes.DWORD),
            ("pcPriClassBase", ctypes.c_long),
            ("dwFlags", wintypes.DWORD),
            ("szExeFile", wintypes.WCHAR * 260),
        ]

    kernel32 = ctypes.windll.kernel32
    snapshot = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value
    if not snapshot or snapshot == INVALID_HANDLE_VALUE:
        return {}

    process_map: dict[int, tuple[int, str]] = {}
    try:
        entry = PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
        if kernel32.Process32FirstW(snapshot, ctypes.byref(entry)):
            while True:
                process_map[int(entry.th32ProcessID)] = (
                    int(entry.th32ParentProcessID),
                    str(entry.szExeFile),
                )
                if not kernel32.Process32NextW(snapshot, ctypes.byref(entry)):
                    break
    finally:
        kernel32.CloseHandle(snapshot)

    return process_map


def close_host_terminal() -> None:
    """Closes the host CMD / PowerShell terminal window on Windows."""
    if sys.platform != "win32" or ctypes is None:
        return
    if os.getenv("PYTEST_CURRENT_TEST"):
        return
    try:
        if not sys.stdin.isatty():
            return
    except Exception:
        return

    try:
        process_map = _get_windows_process_map()
        shell_pid = find_host_shell_pid(os.getpid(), process_map)
        if shell_pid:
            PROCESS_TERMINATE = 0x0001
            kernel32 = ctypes.windll.kernel32
            handle = kernel32.OpenProcess(PROCESS_TERMINATE, False, shell_pid)
            if handle:
                try:
                    kernel32.TerminateProcess(handle, 0)
                finally:
                    kernel32.CloseHandle(handle)
    except Exception:
        pass
