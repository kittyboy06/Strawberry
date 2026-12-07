"""Focus-aware Windows Standalone ALT Emergency Kill-Switch."""

import atexit
import os
import sys
import threading
from typing import Optional

try:
    import ctypes
    from ctypes import wintypes
except ImportError:
    ctypes = None
    wintypes = None


class KeyboardController:
    """Monitors keyboard input for a standalone ALT key press and release.

    Terminates the process instantly and silently if triggered while the console has focus.
    """

    def __init__(self):
        self._hook = None
        self._thread: Optional[threading.Thread] = None
        self._thread_id: Optional[int] = None
        self._alt_pressed: bool = False
        self._combo_detected: bool = False
        self._hook_proc_ref = None  # Prevent garbage collection of callback

    def handle_key_event(self, wparam: int, vk_code: int, is_focused: bool) -> bool:
        """Evaluates Win32 low-level keyboard events and returns True on standalone ALT release."""
        WM_KEYDOWN = 0x0100
        WM_KEYUP = 0x0101
        WM_SYSKEYDOWN = 0x0104
        WM_SYSKEYUP = 0x0105

        VK_MENU = 0x12
        VK_LMENU = 0xA4
        VK_RMENU = 0xA5
        is_alt = vk_code in (VK_MENU, VK_LMENU, VK_RMENU)

        if wparam in (WM_KEYDOWN, WM_SYSKEYDOWN):
            if is_alt:
                if is_focused:
                    self._alt_pressed = True
                    self._combo_detected = False
            elif self._alt_pressed:
                self._combo_detected = True
            return False

        if wparam in (WM_KEYUP, WM_SYSKEYUP) and is_alt:
            should_exit = self._alt_pressed and not self._combo_detected and is_focused
            self._alt_pressed = False
            self._combo_detected = False
            return should_exit

        return False

    def start(self) -> None:
        """Starts the low-level keyboard listener thread on Windows."""
        if sys.platform != "win32" or ctypes is None:
            return

        self._thread = threading.Thread(target=self._run_hook_loop, daemon=True, name="StrawberryAltHook")
        self._thread.start()
        atexit.register(self.stop)

    def stop(self) -> None:
        """Cleans up the Windows hook handle."""
        if sys.platform != "win32" or ctypes is None:
            return

        if self._hook and ctypes:
            try:
                ctypes.windll.user32.UnhookWindowsHookEx(self._hook)
                self._hook = None
            except Exception:
                pass

        if self._thread_id and ctypes:
            try:
                # WM_QUIT = 0x0012
                ctypes.windll.user32.PostThreadMessageW(self._thread_id, 0x0012, 0, 0)
            except Exception:
                pass

    def _run_hook_loop(self) -> None:
        """Message pump loop for the low-level keyboard hook."""
        try:
            from strawberry_cli.core.terminal import close_host_terminal, get_current_ancestor_pids

            user32 = ctypes.windll.user32
            kernel32 = ctypes.windll.kernel32

            self._thread_id = kernel32.GetCurrentThreadId()
            ancestor_pids = get_current_ancestor_pids()

            WH_KEYBOARD_LL = 13

            class KBDLLHOOKSTRUCT(ctypes.Structure):
                _fields_ = [
                    ("vkCode", wintypes.DWORD),
                    ("scanCode", wintypes.DWORD),
                    ("flags", wintypes.DWORD),
                    ("time", wintypes.DWORD),
                    ("dwExtraInfo", ctypes.c_size_t),
                ]

            LRESULT = ctypes.c_ssize_t
            HOOKPROC = ctypes.WINFUNCTYPE(
                LRESULT, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM
            )

            kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
            kernel32.GetModuleHandleW.restype = wintypes.HMODULE
            kernel32.GetConsoleWindow.restype = wintypes.HWND

            user32.GetForegroundWindow.restype = wintypes.HWND
            user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
            user32.GetWindowThreadProcessId.restype = wintypes.DWORD
            user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
            user32.GetClassNameW.restype = ctypes.c_int

            user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wintypes.HMODULE, wintypes.DWORD]
            user32.SetWindowsHookExW.restype = wintypes.HHOOK
            user32.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
            user32.CallNextHookEx.restype = LRESULT
            user32.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
            user32.UnhookWindowsHookEx.restype = wintypes.BOOL

            def _is_terminal_focused() -> bool:
                foreground_hwnd = user32.GetForegroundWindow()
                if not foreground_hwnd:
                    return False
                console_hwnd = kernel32.GetConsoleWindow()
                if console_hwnd and console_hwnd == foreground_hwnd:
                    return True
                if ancestor_pids:
                    fg_pid = wintypes.DWORD(0)
                    user32.GetWindowThreadProcessId(foreground_hwnd, ctypes.byref(fg_pid))
                    if int(fg_pid.value) in ancestor_pids:
                        return True
                # Windows 11 delegates cmd.exe/powershell.exe to Windows Terminal
                # (CASCADIA_HOSTING_WINDOW_CLASS) without it being a direct parent PID.
                class_buf = ctypes.create_unicode_buffer(128)
                length = user32.GetClassNameW(foreground_hwnd, class_buf, 128)
                if length > 0 and class_buf.value[:length] == "CASCADIA_HOSTING_WINDOW_CLASS":
                    return True
                return False

            def low_level_keyboard_proc(nCode, wParam, lParam):
                if nCode >= 0 and lParam:
                    kb = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
                    is_focused = _is_terminal_focused()

                    if self.handle_key_event(wParam, kb.vkCode, is_focused):
                        self.stop()
                        close_host_terminal()
                        os._exit(0)

                return user32.CallNextHookEx(self._hook, nCode, wParam, lParam)

            self._hook_proc_ref = HOOKPROC(low_level_keyboard_proc)
            self._hook = user32.SetWindowsHookExW(
                WH_KEYBOARD_LL,
                self._hook_proc_ref,
                kernel32.GetModuleHandleW(None),
                0,
            )

            if not self._hook:
                return

            # Windows message pump to keep hook alive
            msg = wintypes.MSG()
            while user32.GetMessageW(ctypes.byref(msg), 0, 0, 0) > 0:
                user32.TranslateMessage(ctypes.byref(msg))
                user32.DispatchMessageW(ctypes.byref(msg))

        except Exception:
            pass
        finally:
            self.stop()


# Global singleton
keyboard_controller = KeyboardController()
