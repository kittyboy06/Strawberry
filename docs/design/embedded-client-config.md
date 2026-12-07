# Design: Embedded Client Config & `.env`-Free Windows Installer

**Date:** 2026-12-07  
**Status:** Validated (Ready for Implementation)

---

## 1. Understanding Summary

- **What is being changed:** Embed the public Supabase client configuration (`STRAWBERRY_SUPABASE_URL` and `STRAWBERRY_SUPABASE_PUBLISHABLE_KEY`) directly into `strawberry.exe` at build time, remove plain-text `.env` deployment from the Inno Setup installer (`Strawberry_Setup.exe`), and clean up legacy `.env` files on client upgrade.
- **Why it exists:** Previously, `Strawberry_Setup.exe` extracted a plain-text `.env` file into `%LOCALAPPDATA%\Strawberry\.env`, exposing the Supabase URL and publishable key in the install directory, while the standalone `strawberry.exe` lacked built-in configuration when run without the installer.
- **Who it is for:** Students on Windows lab/personal PCs (running `Strawberry_Setup.exe` or standalone `strawberry.exe`) and maintainers building releases via `build-release.bat` or GitHub Actions (`release.yml`).
- **Key constraints:**
  - Keep the existing `PyInstaller --onefile` + `Inno Setup` (`Strawberry_Setup.exe`) packaging and `%LOCALAPPDATA%\Strawberry\` runtime layout (`bin\`, `cache\`, `catalog.db`, etc.).
  - Never commit live Supabase URLs/keys into git or include `STRAWBERRY_SUPABASE_SECRET_KEY` in client builds.
  - Preserve `.env` / environment-variable overrides for local development and `pytest`.
  - Delete any leftover `%LOCALAPPDATA%\Strawberry\.env` during installation/upgrade.
- **Explicit non-goals:**
  - Not introducing a backend API proxy or student authentication.
  - Not switching PyInstaller from `--onefile` to `--onedir`.
  - Not claiming cryptographic invulnerability against binary reverse-engineering (client-side read-only security still relies on Supabase RLS).

---

## 2. Assumptions

- **Security model:** Embedding/obfuscating the public config inside `strawberry.exe` eliminates plain-text `.env` exposure on disk and makes `strawberry.exe` self-contained; Supabase Row-Level Security (`TO anon` read-only on `is_active = true` / `is_published = true`) remains the authoritative access boundary.
- **Performance & startup:** Reading embedded config in-memory has zero disk I/O overhead and preserves sub-100ms CLI startup.
- **Build & CI parity:** Both local builds (`build-release.bat`) and CI builds (`.github/workflows/release.yml`) will inject the build-time config before running PyInstaller and clean up any generated build artifact afterward so the working tree stays clean.
- **Code signing:** Existing Azure Trusted Signing steps for `strawberry.exe` and `Strawberry_Setup.exe` remain unchanged.

---

## 3. Decision Log

| # | Decision | Alternatives Considered | Rationale |
|---|----------|------------------------|-----------|
| 1 | Embed public config inside `strawberry.exe` + rely on Supabase RLS | Backend API proxy; per-student auth | Keeps offline-first direct Supabase sync simple with zero extra backend infrastructure. |
| 2 | Keep `PyInstaller --onefile` + `Inno Setup` (`Strawberry_Setup.exe`) and stop deploying `.env` | Switch to `--onedir`; replace Inno Setup with self-installing `.exe` | Preserves existing installer UX, Startup registration, PATH setup, and signing flow while making `strawberry.exe` work standalone. |
| 3 | Keep `.env` / env-var override for local dev & delete legacy `%LOCALAPPDATA%\Strawberry\.env` on upgrade | Ignore `.env` completely in compiled `.exe`; Registry/CLI flag override | Preserves local dev & `pytest` ergonomics while cleaning up existing client machines automatically. |
| 4 | Generate a gitignored `_embedded_config.py` (XOR + Base64) compiled into PyInstaller bytecode | PyInstaller `--add-data` blob in `_MEIPASS`; Cython `.pyd` extension | Pure stdlib, zero new dependencies, no temp file extracted to `_MEI*`, and trivial CI/local cleanup. |

---

## 4. Final Design

### 4.1 Architecture & Runtime Config Resolution

We introduce a build-time generated module `strawberry-cli/src/strawberry_cli/core/_embedded_config.py` (listed in `.gitignore`) that is compiled into `strawberry.exe` by PyInstaller and deleted from the source tree immediately after the build.

**Runtime Resolution Order** in `strawberry-cli/src/strawberry_cli/core/config.py`:
1. **Environment variables / `.env` files (highest priority):** `_load_environment()` continues checking `cwd/.env`, repo root `.env`, and `%LOCALAPPDATA%\Strawberry\.env` (if present). Local development and `pytest` continue working unchanged.
2. **Embedded fallback (`_embedded_config.py`):** If `STRAWBERRY_SUPABASE_URL` or `STRAWBERRY_SUPABASE_PUBLISHABLE_KEY` is empty after env/`.env` resolution, `StrawberryConfig` calls `get_embedded_config()` from `strawberry_cli.core._embedded_config` (imported inside `try/except ImportError`) to populate any missing value.
3. **Empty default:** If neither `.env`/env nor `_embedded_config.py` is present, values default to `""`.

**Obfuscation Format:**
- `strawberry-cli/scripts/embed_config.py` serializes `{"url": "...", "key": "..."}` as UTF-8 JSON, XOR-masks it with a per-build 32-byte `os.urandom(32)` mask, and Base64-encodes both mask and payload into `_embedded_config.py`.
- `get_embedded_config()` unmasks and returns `(url, key)` in memory—no `.env` or raw plaintext keys ever touch disk on the client.

### 4.2 Build Pipeline & Installer Extraction Changes

1. **Generator Script (`strawberry-cli/scripts/embed_config.py`):**
   - Reads `STRAWBERRY_SUPABASE_URL` and `STRAWBERRY_SUPABASE_PUBLISHABLE_KEY` from environment variables (exiting non-zero if either is missing/empty).
   - Never reads or embeds `STRAWBERRY_SUPABASE_SECRET_KEY`.
   - Supports `--clean` to delete `_embedded_config.py`.
2. **Local & CI Build Flow (`build-release.bat` & `.github/workflows/release.yml`):**
   - Validate `PUB_URL` and `PUB_KEY` **before** running PyInstaller.
   - Run `embed_config.py` → build `strawberry.exe` with PyInstaller → immediately run `embed_config.py --clean` (including on build failure).
   - Remove `installer\.env.student` staging and cleanup steps.
3. **Client Installer (`installer/strawberry.iss`):**
   - Remove the `[Files]` entry copying `..\installer\.env.student` to `{app}\.env`.
   - Add `[InstallDelete]` (`Type: files; Name: "{app}\.env"`) so upgrading clients automatically delete any legacy plain-text `.env` from `%LOCALAPPDATA%\Strawberry\`.
   - `[Run]` continues executing `strawberry.exe install-startup`, `sync`, and `daemon --detach`, using the embedded config.

### 4.3 Error Handling, Edge Cases & Testing Strategy

- **PyInstaller Bundling:** Importing `strawberry_cli.core._embedded_config` inside `try/except ImportError` in `config.py` lets PyInstaller's static analyzer automatically bundle it when present during build, and cleanly ignore it when absent.
- **Standalone `.exe` Portability:** Downloading `strawberry.exe` directly from GitHub Releases works out of the box without any external `.env` file.
- **Unit Tests (`strawberry-cli/tests/test_config.py`):**
  - Verify `embed_config.py` generates an obfuscated module that does not contain plaintext URL/key literals and decodes back to the original values.
  - Verify `StrawberryConfig` falls back to embedded config when env vars and `.env` are absent.
  - Verify env vars / `.env` override embedded config when set.
  - Verify `--clean` removes the generated module cleanly.
