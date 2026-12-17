"""Tests for docsdrift.report.render_report."""

from docsdrift.models import Drift, DriftReport
from docsdrift.report import format_snippet, render_report, summarize


def _report() -> DriftReport:
    """Build a small drift report by hand."""
    return DriftReport(
        module="widget.py",
        generated_for="abc123",
        drifts=[
            Drift(
                symbol="undocumented",
                kind="function",
                detail="missing from documentation",
                severity="high",
            ),
            Drift(
                symbol="removed_thing",
                kind="unknown",
                detail="documented but missing from code",
                severity="medium",
            ),
        ],
    )


def test_render_contains_module_name() -> None:
    """The rendered markdown names the module."""
    text = render_report(_report())
    assert "widget.py" in text
    assert text.startswith("# Docs Drift Report:")


def test_render_contains_drift_detail() -> None:
    """Each drift detail appears in the rendered markdown."""
    text = render_report(_report())
    assert "missing from documentation" in text
    assert "documented but missing from code" in text
    assert "undocumented" in text
    assert "removed_thing" in text


def test_render_contains_summary_table() -> None:
    """The summary table with severity counts is present."""
    text = render_report(_report())
    assert "| Severity | Count |" in text
    assert "| high | 1 |" in text
    assert "| medium | 1 |" in text
    assert "| total | 2 |" in text


def test_summarize_short_string() -> None:
    """summarize returns a short counts line."""
    assert summarize(_report()) == "2 drift(s): 1 high, 1 medium, 0 low"


def test_format_snippet_compares_values() -> None:
    """format_snippet evaluates both snippets and reports equality."""
    assert "match=yes" in format_snippet("1 + 1", "2")
    assert "match=no" in format_snippet("1 + 1", "3")
