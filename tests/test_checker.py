"""Tests for docsdrift.checker: compare_modules and Analyzer.analyze."""

import json
from pathlib import Path

from docsdrift.checker import Analyzer, compare_modules
from docsdrift.models import DriftReport, ModuleInfo, SymbolInfo


def _module() -> ModuleInfo:
    """Build a small module with three symbols for the comparison tests."""
    return ModuleInfo(
        name="sample",
        path="sample.py",
        symbols=[
            SymbolInfo(name="documented_ok", kind="function", documented=True, signature="(x)"),
            SymbolInfo(name="undocumented", kind="function", documented=False, signature="(y)"),
            SymbolInfo(name="signature_changed", kind="function", documented=True, signature="(a, b)"),
        ],
    )


def test_missing_from_documentation() -> None:
    """A symbol in code but not in docs is high severity."""
    drifts = compare_modules(_module(), {"documented_ok": "(x)"})
    missing = [d for d in drifts if d.symbol == "undocumented"]
    assert len(missing) == 1
    assert missing[0].severity == "high"
    assert missing[0].detail == "missing from documentation"


def test_documented_but_missing_from_code() -> None:
    """A symbol in docs but not in code is medium severity."""
    drifts = compare_modules(
        _module(),
        {"documented_ok": "(x)", "removed_thing": "()"},
    )
    ghost = [d for d in drifts if d.symbol == "removed_thing"]
    assert len(ghost) == 1
    assert ghost[0].severity == "medium"
    assert ghost[0].detail == "documented but missing from code"


def test_signature_mismatch() -> None:
    """A symbol documented with a different signature is low severity."""
    drifts = compare_modules(
        _module(),
        {"documented_ok": "(x)", "signature_changed": "(a)"},
    )
    mismatch = [d for d in drifts if d.symbol == "signature_changed"]
    assert len(mismatch) == 1
    assert mismatch[0].severity == "low"
    assert mismatch[0].detail == "signature mismatch"


def test_no_drift_when_docs_match() -> None:
    """No drifts when documented symbols match the code exactly."""
    drifts = compare_modules(
        _module(),
        {
            "documented_ok": "(x)",
            "undocumented": "(y)",
            "signature_changed": "(a, b)",
        },
    )
    assert drifts == []


def test_analyze_reports_missing_symbol(tmp_path: Path) -> None:
    """analyze walks the source directory and flags undocumented symbols."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text(
        "def undocumented(y):\n    pass\n",
        encoding="utf-8",
    )
    report = Analyzer().analyze(source_dir)
    assert isinstance(report, DriftReport)
    assert report.module == str(source_dir)
    missing = [drift for drift in report.drifts if drift.symbol == "undocumented"]
    assert len(missing) == 1
    assert missing[0].severity == "high"
    assert missing[0].detail == "missing from documentation"


def test_analyze_valid_config_sets_generated_for(tmp_path: Path) -> None:
    """A valid JSON config file contributes its project value."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text("x = 1\n", encoding="utf-8")
    config_path = tmp_path / "config.json"
    config_path.write_text(
        json.dumps({"project": "nightshift"}), encoding="utf-8"
    )
    report = Analyzer().analyze(source_dir, config_path=config_path)
    assert report.generated_for == "docsdrift-nightshift"


def test_analyze_malformed_config_does_not_raise(tmp_path: Path) -> None:
    """A malformed config file is ignored and analysis still succeeds."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text("x = 1\n", encoding="utf-8")
    config_path = tmp_path / "config.json"
    config_path.write_text("{not valid json", encoding="utf-8")
    report = Analyzer().analyze(source_dir, config_path=config_path)
    assert isinstance(report, DriftReport)
    assert report.generated_for == "docsdrift-sample"


def test_analyze_missing_config_does_not_raise(tmp_path: Path) -> None:
    """A missing config file path is ignored and analysis still succeeds."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text("x = 1\n", encoding="utf-8")
    report = Analyzer().analyze(source_dir, config_path=tmp_path / "nope.json")
    assert isinstance(report, DriftReport)
    assert report.generated_for == "docsdrift-sample"


def test_analyze_strict_sorts_high_severity_first(tmp_path: Path) -> None:
    """strict mode orders drifts from the most severe to the least."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text(
        "def documented_changed(x):\n    pass\n\n\ndef undocumented(y):\n    pass\n",
        encoding="utf-8",
    )
    docs = {"sample": {"documented_changed": "(wrong)"}}
    report = Analyzer().analyze(source_dir, docs_mapping=docs, strict=True)
    assert [drift.severity for drift in report.drifts] == ["high", "low"]


def test_analyze_non_recursive_skips_subdirectories(tmp_path: Path) -> None:
    """recursive=False only scans the top-level directory."""
    source_dir = tmp_path / "source"
    nested = source_dir / "nested"
    nested.mkdir(parents=True)
    (source_dir / "top.py").write_text(
        "def top_symbol(x):\n    pass\n", encoding="utf-8"
    )
    (nested / "inner.py").write_text(
        "def inner_symbol(x):\n    pass\n", encoding="utf-8"
    )
    report = Analyzer().analyze(source_dir, recursive=False)
    assert {drift.symbol for drift in report.drifts} == {"top_symbol"}
