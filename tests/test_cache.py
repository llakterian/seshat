"""Tests for docsdrift.cache."""

import json

import pytest

from docsdrift.cache import (
    API_KEY_ENV_VAR,
    FileCache,
    api_key,
    fingerprint,
    send_key_request,
)


def test_api_key_reads_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """api_key returns the DOCSDRIFT_API_KEY environment value."""
    monkeypatch.setenv(API_KEY_ENV_VAR, "a-test-key")
    assert api_key() == "a-test-key"


def test_api_key_missing_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    """api_key raises RuntimeError when the variable is unset."""
    monkeypatch.delenv(API_KEY_ENV_VAR, raising=False)
    with pytest.raises(RuntimeError, match=API_KEY_ENV_VAR):
        api_key()


def test_fingerprint_is_hex_digest(tmp_path) -> None:
    """fingerprint returns a 64 character hex digest of the file bytes."""
    target = tmp_path / "module.py"
    target.write_text("print('hello')\n", encoding="utf-8")
    digest = fingerprint(target)
    assert len(digest) == 64
    assert all(character in "0123456789abcdef" for character in digest)


def test_fingerprint_same_content_same_digest(tmp_path) -> None:
    """Identical content produces the same digest."""
    first = tmp_path / "first.py"
    second = tmp_path / "second.py"
    first.write_text("x = 1\n", encoding="utf-8")
    second.write_text("x = 1\n", encoding="utf-8")
    assert fingerprint(first) == fingerprint(second)


def test_fingerprint_different_content_different_digest(tmp_path) -> None:
    """Different content produces a different digest."""
    first = tmp_path / "first.py"
    second = tmp_path / "second.py"
    first.write_text("x = 1\n", encoding="utf-8")
    second.write_text("x = 2\n", encoding="utf-8")
    assert fingerprint(first) != fingerprint(second)


def test_file_cache_put_then_get(tmp_path) -> None:
    """put stores the fingerprint and get returns it."""
    target = tmp_path / "module.py"
    target.write_text("x = 1\n", encoding="utf-8")
    cache = FileCache(tmp_path / "cache")
    digest = cache.put(target)
    assert cache.get(target) == digest
    assert cache.get(tmp_path / "never-cached.py") is None


def test_file_cache_is_stale_false_right_after_put(tmp_path) -> None:
    """A file is fresh immediately after being cached."""
    target = tmp_path / "module.py"
    target.write_text("x = 1\n", encoding="utf-8")
    cache = FileCache(tmp_path / "cache")
    cache.put(target)
    assert cache.is_stale(target) is False


def test_file_cache_is_stale_true_after_content_change(tmp_path) -> None:
    """Changing the file content marks it stale."""
    target = tmp_path / "module.py"
    target.write_text("x = 1\n", encoding="utf-8")
    cache = FileCache(tmp_path / "cache")
    cache.put(target)
    target.write_text("x = 2\n", encoding="utf-8")
    assert cache.is_stale(target) is True


def test_file_cache_is_stale_true_for_uncached_path(tmp_path) -> None:
    """A path that was never cached is stale."""
    cache = FileCache(tmp_path / "cache")
    assert cache.is_stale(tmp_path / "never-cached.py") is True


def test_file_cache_loads_existing_index(tmp_path) -> None:
    """A FileCache over a directory with an existing cache.json loads it."""
    cache_dir = tmp_path / "cache"
    cache_dir.mkdir()
    target = tmp_path / "module.py"
    target.write_text("x = 1\n", encoding="utf-8")
    index = cache_dir / "cache.json"
    index.write_text(
        json.dumps({str(target): fingerprint(target)}), encoding="utf-8"
    )
    cache = FileCache(cache_dir)
    assert cache.get(target) == fingerprint(target)
    assert cache.is_stale(target) is False


def test_send_key_request_sets_api_key_header(monkeypatch: pytest.MonkeyPatch) -> None:
    """send_key_request prepares a request carrying the key in X-API-Key."""
    monkeypatch.setenv(API_KEY_ENV_VAR, "a-test-key")
    request = send_key_request("https://example.invalid/endpoint")
    assert request.headers["X-API-Key"] == "a-test-key"
    assert request.method == "GET"
    assert request.url == "https://example.invalid/endpoint"
