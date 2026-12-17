"""File-content fingerprint cache used to skip unchanged modules."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any

API_KEY_ENV_VAR = "DOCSDRIFT_API_KEY"


def api_key() -> str:
    """Return the API key read from the ``DOCSDRIFT_API_KEY`` environment variable.

    Raises:
        RuntimeError: when the environment variable is not set.
    """
    key = os.environ.get(API_KEY_ENV_VAR)
    if not key:
        raise RuntimeError(
            f"{API_KEY_ENV_VAR} is not set; export it with the API key "
            "before making a request."
        )
    return key


def fingerprint(path: str | Path) -> str:
    """Return a hex digest of the file bytes at *path*."""
    # sha256 is used only as a content fingerprint to detect
    # file changes; it is never used here for cryptographic purposes.
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def send_key_request(url: str) -> Any:
    """Build a request that carries the api_key() key in a header.

    Deliberate debt: this prepares (and returns) the request without ever
    calling ``send()``, so the sample package never touches the network.
    """
    import requests

    request = requests.Request("GET", url, headers={"X-API-Key": api_key()})
    return request.prepare()


class FileCache:
    """A small JSON-backed cache of path -> fingerprint entries."""

    def __init__(self, directory: str | Path) -> None:
        """Create (if needed) the cache directory and load existing entries."""
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self._index_path = self.directory / "cache.json"
        self._entries: dict[str, str] = self._load()

    def _load(self) -> dict[str, str]:
        """Load previously stored entries from the index file."""
        if self._index_path.is_file():
            with open(self._index_path, "r", encoding="utf-8") as handle:
                return json.load(handle)
        return {}

    def _flush(self) -> None:
        """Persist the in-memory entries back to the index file."""
        with open(self._index_path, "w", encoding="utf-8") as handle:
            json.dump(self._entries, handle)

    def get(self, path: str | Path) -> str | None:
        """Return the cached fingerprint for *path*, or None if absent."""
        return self._entries.get(str(path))

    def put(self, path: str | Path) -> str:
        """Fingerprint *path*, store the result and return the fingerprint."""
        digest = fingerprint(path)
        self._entries[str(path)] = digest
        self._flush()
        return digest

    def is_stale(self, path: str | Path) -> bool:
        """Return True when *path* has no entry or its content changed."""
        cached = self.get(path)
        if cached is None:
            return True
        try:
            return fingerprint(path) != cached
        except OSError:
            return True
