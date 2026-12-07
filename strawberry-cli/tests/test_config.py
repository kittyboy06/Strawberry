import importlib.util
from pathlib import Path
import pytest
import strawberry_cli.core.config as config_module
from strawberry_cli.core.config import StrawberryConfig


def test_config_publishable_and_secret_keys(monkeypatch):
    monkeypatch.setenv("STRAWBERRY_SUPABASE_URL", "https://modern.supabase.co")
    monkeypatch.setenv("STRAWBERRY_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_123")
    monkeypatch.setenv("STRAWBERRY_SUPABASE_SECRET_KEY", "sb_secret_test_456")
    monkeypatch.setenv("STRAWBERRY_INPUT_TIMEOUT_SECONDS", "5.5")
    monkeypatch.setenv("STRAWBERRY_DAEMON_POLL_INTERVAL_SECONDS", "180")

    cfg = StrawberryConfig()
    assert cfg.supabase_url == "https://modern.supabase.co"
    assert cfg.supabase_publishable_key == "sb_publishable_test_123"
    assert cfg.supabase_anon_key == "sb_publishable_test_123"
    assert cfg.supabase_secret_key == "sb_secret_test_456"
    assert cfg.input_timeout_seconds == 5.5
    assert cfg.daemon_poll_interval_seconds == 180


def test_config_vite_publishable_prefix(monkeypatch):
    monkeypatch.delenv("STRAWBERRY_SUPABASE_URL", raising=False)
    monkeypatch.delenv("STRAWBERRY_SUPABASE_PUBLISHABLE_KEY", raising=False)
    monkeypatch.delenv("STRAWBERRY_SUPABASE_ANON_KEY", raising=False)
    monkeypatch.setenv("VITE_SUPABASE_URL", "https://vite.supabase.co")
    monkeypatch.setenv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_vite_789")

    cfg = StrawberryConfig()
    assert cfg.supabase_url == "https://vite.supabase.co"
    assert cfg.supabase_publishable_key == "sb_publishable_vite_789"
    assert cfg.supabase_anon_key == "sb_publishable_vite_789"


def test_config_legacy_anon_key_backward_compatibility(monkeypatch):
    monkeypatch.delenv("STRAWBERRY_SUPABASE_PUBLISHABLE_KEY", raising=False)
    monkeypatch.delenv("VITE_SUPABASE_PUBLISHABLE_KEY", raising=False)
    monkeypatch.setenv("STRAWBERRY_SUPABASE_ANON_KEY", "legacy_jwt_anon_key")

    cfg = StrawberryConfig()
    assert cfg.supabase_publishable_key == "legacy_jwt_anon_key"
    assert cfg.supabase_anon_key == "legacy_jwt_anon_key"


def test_config_defaults_empty_without_env(monkeypatch):
    for var in (
        "STRAWBERRY_SUPABASE_URL",
        "VITE_SUPABASE_URL",
        "STRAWBERRY_SUPABASE_PUBLISHABLE_KEY",
        "VITE_SUPABASE_PUBLISHABLE_KEY",
        "STRAWBERRY_SUPABASE_ANON_KEY",
        "VITE_SUPABASE_ANON_KEY",
        "STRAWBERRY_SUPABASE_SECRET_KEY",
    ):
        monkeypatch.delenv(var, raising=False)

    cfg = StrawberryConfig()
    assert cfg.base_supabase_url == ""
    assert cfg.supabase_publishable_key == ""
    assert cfg.supabase_secret_key == ""


def _load_embed_script():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "embed_config.py"
    spec = importlib.util.spec_from_file_location("embed_config", script_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_embed_config_obfuscates_and_cleans(tmp_path):
    embed_mod = _load_embed_script()
    out_file = tmp_path / "_embedded_config.py"
    test_url = "https://embedded.supabase.co"
    test_key = "sb_publishable_embedded_999"

    embed_mod.generate_embedded_module(test_url, test_key, output_path=out_file)
    assert out_file.is_file()

    raw_source = out_file.read_text(encoding="utf-8")
    assert test_url not in raw_source
    assert test_key not in raw_source

    spec = importlib.util.spec_from_file_location("_embedded_config_test", out_file)
    assert spec is not None and spec.loader is not None
    gen_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen_mod)
    assert gen_mod.get_embedded_config() == (test_url, test_key)

    assert embed_mod.clean_embedded_module(out_file) is True
    assert not out_file.exists()
    assert embed_mod.clean_embedded_module(out_file) is False


def test_embed_config_rejects_empty_values(tmp_path):
    embed_mod = _load_embed_script()
    with pytest.raises(ValueError):
        embed_mod.generate_embedded_module("", "sb_publishable_123", output_path=tmp_path / "out.py")
    with pytest.raises(ValueError):
        embed_mod.generate_embedded_module("https://example.supabase.co", "   ", output_path=tmp_path / "out.py")


def test_config_uses_embedded_fallback_and_allows_env_override(monkeypatch):
    for var in (
        "STRAWBERRY_SUPABASE_URL",
        "VITE_SUPABASE_URL",
        "STRAWBERRY_SUPABASE_PUBLISHABLE_KEY",
        "VITE_SUPABASE_PUBLISHABLE_KEY",
        "STRAWBERRY_SUPABASE_ANON_KEY",
        "VITE_SUPABASE_ANON_KEY",
    ):
        monkeypatch.delenv(var, raising=False)

    monkeypatch.setattr(
        config_module,
        "_resolve_embedded_config",
        lambda: ("https://embedded.supabase.co", "sb_publishable_embedded_999"),
    )

    cfg = StrawberryConfig()
    assert cfg.supabase_url == "https://embedded.supabase.co"
    assert cfg.supabase_publishable_key == "sb_publishable_embedded_999"

    monkeypatch.setenv("STRAWBERRY_SUPABASE_URL", "https://override.supabase.co")
    monkeypatch.setenv("STRAWBERRY_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_override_111")
    cfg_override = StrawberryConfig()
    assert cfg_override.supabase_url == "https://override.supabase.co"
    assert cfg_override.supabase_publishable_key == "sb_publishable_override_111"
