"""Build-time generator for the embedded Strawberry CLI client configuration."""

import argparse
import base64
import json
import os
import sys
from pathlib import Path

DEFAULT_OUTPUT_PATH = (
    Path(__file__).resolve().parents[1]
    / "src"
    / "strawberry_cli"
    / "core"
    / "_embedded_config.py"
)


def _xor_bytes(data: bytes, mask: bytes) -> bytes:
    """XOR-masks `data` using a repeating `mask`."""
    mask_len = len(mask)
    return bytes(b ^ mask[i % mask_len] for i, b in enumerate(data))


def generate_embedded_module(
    url: str,
    publishable_key: str,
    output_path: Path = DEFAULT_OUTPUT_PATH,
) -> Path:
    """Generates an obfuscated Python module containing public Supabase config."""
    clean_url = url.strip()
    clean_key = publishable_key.strip()
    if not clean_url or not clean_key:
        raise ValueError("Both Supabase URL and publishable key must be non-empty.")

    payload = json.dumps({"url": clean_url, "key": clean_key}, separators=(",", ":")).encode("utf-8")
    mask = os.urandom(32)
    masked = _xor_bytes(payload, mask)

    mask_b64 = base64.b64encode(mask).decode("ascii")
    payload_b64 = base64.b64encode(masked).decode("ascii")

    content = f'''"""Auto-generated build-time client configuration. Do not commit."""

import base64
import json

_MASK_B64 = "{mask_b64}"
_PAYLOAD_B64 = "{payload_b64}"


def get_embedded_config() -> tuple[str, str]:
    """Decodes and returns (supabase_url, supabase_publishable_key)."""
    mask = base64.b64decode(_MASK_B64)
    masked = base64.b64decode(_PAYLOAD_B64)
    raw = bytes(b ^ mask[i % len(mask)] for i, b in enumerate(masked))
    data = json.loads(raw.decode("utf-8"))
    return str(data.get("url", "")), str(data.get("key", ""))
'''
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(content, encoding="utf-8")
    return output_path


def clean_embedded_module(output_path: Path = DEFAULT_OUTPUT_PATH) -> bool:
    """Removes the generated embedded config module if it exists."""
    if output_path.exists():
        output_path.unlink()
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate or clean embedded Strawberry client config.")
    parser.add_argument("--clean", action="store_true", help="Remove the generated _embedded_config.py module.")
    parser.add_argument("--url", default="", help="Supabase URL (defaults to STRAWBERRY_SUPABASE_URL).")
    parser.add_argument("--key", default="", help="Supabase publishable key (defaults to STRAWBERRY_SUPABASE_PUBLISHABLE_KEY).")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH, help="Output module path.")
    args = parser.parse_args()

    if args.clean:
        clean_embedded_module(args.output)
        return 0

    url = args.url or os.getenv("STRAWBERRY_SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or ""
    key = (
        args.key
        or os.getenv("STRAWBERRY_SUPABASE_PUBLISHABLE_KEY")
        or os.getenv("VITE_SUPABASE_PUBLISHABLE_KEY")
        or ""
    )

    try:
        generate_embedded_module(url=url, publishable_key=key, output_path=args.output)
    except ValueError as exc:
        sys.stderr.write(f"[ERROR] {exc}\n")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
