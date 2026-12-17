"""Tests for docsdrift.checker.compare_modules."""

from docsdrift.checker import compare_modules
from docsdrift.models import ModuleInfo, SymbolInfo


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
