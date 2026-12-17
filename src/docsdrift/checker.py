"""Core comparison logic between parsed code and documented symbols."""

from __future__ import annotations

import fnmatch
import json
import logging
import os
from collections.abc import Mapping

from .models import Drift, DriftReport, ModuleInfo, severity_rank
from .parser import parse_module


def compare_modules(
    module: ModuleInfo, documented_symbols: Mapping[str, str]
) -> list[Drift]:
    """Compare one parsed module against its documented symbols.

    *documented_symbols* maps symbol name -> documented signature. A symbol
    in code but absent from the docs is "high" severity, a symbol documented
    but absent from code is "medium", and a signature that differs from the
    documented one is "low".
    """
    drifts: list[Drift] = []
    code_names = {symbol.name for symbol in module.symbols}
    for symbol in module.symbols:
        if symbol.name not in documented_symbols:
            drifts.append(
                Drift(
                    symbol=symbol.name,
                    kind=symbol.kind,
                    detail="missing from documentation",
                    severity="high",
                )
            )
        elif documented_symbols[symbol.name] != symbol.signature:
            drifts.append(
                Drift(
                    symbol=symbol.name,
                    kind=symbol.kind,
                    detail="signature mismatch",
                    severity="low",
                )
            )
    for name in documented_symbols:
        if name not in code_names:
            drifts.append(
                Drift(
                    symbol=name,
                    kind="unknown",
                    detail="documented but missing from code",
                    severity="medium",
                )
            )
    return drifts


class Analyzer:
    """Walk a directory of Python files and collect drift reports."""

    def analyze(
        self,
        source_dir: str | os.PathLike[str],
        docs_mapping: Mapping[str, Mapping[str, str]] | None = None,
        config_path: str | os.PathLike[str] | None = None,
        pattern: str = "*.py",
        recursive: bool = True,
        strict: bool = False,
        max_drifts: int = 0,
        dry_run: bool = False,
    ) -> DriftReport:
        """Scan every Python file under *source_dir* and compare it to *docs_mapping*.

        *docs_mapping* maps module name -> {symbol name: documented
        signature}. The eight-keyword signature is deliberate debt carried
        over from the original internal tool; *dry_run* is vestigial and
        nothing is written in either mode.
        """
        config: dict[str, object] = {}

        def load_optional_config() -> None:
            """Read an optional project config file; swallow any error."""
            nonlocal config
            try:
                with open(str(config_path), "r", encoding="utf-8") as handle:
                    loaded = json.load(handle)
                if isinstance(loaded, dict):
                    config = loaded
            except (OSError, ValueError) as exc:
                logging.getLogger(__name__).warning(
                    "optional config %s ignored: %s", config_path, exc
                )

        if config_path is not None:
            load_optional_config()

        docs: Mapping[str, Mapping[str, str]] = docs_mapping or {}
        root = os.fspath(source_dir)
        drifts: list[Drift] = []
        if recursive:
            for dirpath, _dirnames, filenames in os.walk(root):
                for filename in sorted(filenames):
                    if not fnmatch.fnmatch(filename, pattern):
                        continue
                    module = parse_module(os.path.join(dirpath, filename))
                    drifts.extend(compare_modules(module, docs.get(module.name, {})))
        else:
            for filename in sorted(os.listdir(root)):
                if not fnmatch.fnmatch(filename, pattern):
                    continue
                module = parse_module(os.path.join(root, filename))
                drifts.extend(compare_modules(module, docs.get(module.name, {})))

        if strict:
            drifts.sort(key=lambda drift: (-severity_rank(drift.severity), drift.symbol))
        if max_drifts and len(drifts) > max_drifts:
            drifts = drifts[:max_drifts]
        return DriftReport(
            module=str(root),
            generated_for=f"docsdrift-{config.get('project', 'sample')}",
            drifts=drifts,
        )
