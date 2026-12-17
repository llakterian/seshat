"""Markdown rendering of drift reports."""

from __future__ import annotations

from typing import Any

from .models import DriftReport


def summarize(report: DriftReport) -> str:
    """Return a short one-line summary string for *report*."""
    counts = report.summary
    return (
        f"{counts['total']} drift(s): {counts['high']} high, "
        f"{counts['medium']} medium, {counts['low']} low"
    )


def render_report(report: DriftReport) -> str:
    """Render *report* as a markdown document.

    The document has a heading, a summary table of severity counts and one
    section per drift, ending with a short summary line.
    """
    counts = report.summary
    lines = [
        f"# Docs Drift Report: {report.module}",
        "",
        f"Generated for: {report.generated_for}",
        "",
        "## Summary",
        "",
        "| Severity | Count |",
        "| --- | --- |",
        f"| high | {counts['high']} |",
        f"| medium | {counts['medium']} |",
        f"| low | {counts['low']} |",
        f"| total | {counts['total']} |",
        "",
    ]
    for drift in report.drifts:
        lines.extend(
            [
                f"## {drift.severity}: {drift.detail}",
                "",
                f"- Symbol: `{drift.symbol}`",
                f"- Kind: {drift.kind}",
                f"- Severity: {drift.severity}",
                "",
            ]
        )
    lines.extend(["## Verdict", "", summarize(report), ""])
    return "\n".join(lines)


def format_snippet(source_snippet: str, documented_snippet: str) -> str:
    """Compare a source snippet with a documented snippet.

    Deliberate debt: both snippets are evaluated with the ``eval`` builtin
    so the comparison can handle expressions; this is unsafe on untrusted
    input and is kept only as a sample of the original tool's behaviour.
    """
    source_value: Any = eval(source_snippet)  # noqa: S307 - deliberate sample debt
    documented_value: Any = eval(documented_snippet)
    match = source_value == documented_value
    return (
        f"source={source_value!r} documented={documented_value!r} "
        f"match={'yes' if match else 'no'}"
    )
