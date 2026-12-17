"""Markdown rendering of drift reports."""

from __future__ import annotations

import ast
import operator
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


# Binary operators allowed in snippet expressions, mapped to the
# corresponding ``operator`` module functions. Anything else (calls,
# attribute access, names, comprehensions, ...) is rejected so an arbitrary
# string can never run as code.
_BINARY_OPERATORS: dict[type[ast.operator], Any] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_UNARY_OPERATORS: dict[type[ast.unaryop], Any] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _eval_literal(node: ast.expr) -> Any:
    """Evaluate a parsed expression containing only literals and arithmetic."""
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.BinOp) and type(node.op) in _BINARY_OPERATORS:
        left = _eval_literal(node.left)
        right = _eval_literal(node.right)
        return _BINARY_OPERATORS[type(node.op)](left, right)
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPERATORS:
        return _UNARY_OPERATORS[type(node.op)](_eval_literal(node.operand))
    raise ValueError(f"unsupported expression: {ast.dump(node)}")


def _safe_eval(snippet: str) -> Any:
    """Evaluate *snippet* as arithmetic over literals, without ``eval``."""
    parsed = ast.parse(snippet, mode="eval")
    return _eval_literal(parsed.body)


def format_snippet(source_snippet: str, documented_snippet: str) -> str:
    """Compare a source snippet with a documented snippet.

    Both snippets are evaluated as literal arithmetic with a restricted
    ``ast`` walker (numbers, ``+``/``-``/``*``/``/``/``//``/``%``/``**``,
    unary ``+``/``-``). Arbitrary code cannot run: names, calls and other
    constructs raise ``ValueError`` instead of being executed.
    """
    source_value: Any = _safe_eval(source_snippet)
    documented_value: Any = _safe_eval(documented_snippet)
    match = source_value == documented_value
    return (
        f"source={source_value!r} documented={documented_value!r} "
        f"match={'yes' if match else 'no'}"
    )
