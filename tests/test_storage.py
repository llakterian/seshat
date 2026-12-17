"""Tests for docsdrift.storage.Store."""

from pathlib import Path

from docsdrift.models import Drift, DriftReport
from docsdrift.storage import Store, open_store


def _report(module: str, detail: str) -> DriftReport:
    """Build a one-drift report for storage tests."""
    return DriftReport(
        module=module,
        generated_for="testcommit",
        drifts=[
            Drift(
                symbol="some_symbol",
                kind="function",
                detail=detail,
                severity="low",
            )
        ],
    )


def test_save_load_and_count(tmp_path: Path) -> None:
    """Two saved reports load back with the right contents and count."""
    db = tmp_path / "reports.db"
    with Store(db) as store:
        store.save_report(_report("alpha", "missing from documentation"))
        store.save_report(_report("beta", "signature mismatch"))
        assert store.count_reports() == 2
        reports = store.load_reports()
        assert len(reports) == 2
        assert {r.module for r in reports} == {"alpha", "beta"}
        assert reports[0].drifts[0].detail == "missing from documentation"
        assert reports[1].generated_for == "testcommit"


def test_count_per_module(tmp_path: Path) -> None:
    """count_reports can filter by module name."""
    with open_store(tmp_path / "one.db") as store:
        store.save_report(_report("alpha", "missing from documentation"))
        store.save_report(_report("alpha", "signature mismatch"))
        store.save_report(_report("beta", "missing from documentation"))
        assert store.count_reports() == 3
        assert store.count_reports("alpha") == 2
        assert store.count_reports("beta") == 1
        alpha = store.load_reports("alpha")
        assert len(alpha) == 2
