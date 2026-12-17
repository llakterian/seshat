"""Data models shared across the docs drift analyzer."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class SymbolInfo:
    """One symbol seen in code or in documentation."""

    name: str
    kind: str
    documented: bool
    signature: str = ""
    line: int = 0


@dataclass
class ModuleInfo:
    """Parsed view of a single Python module."""

    name: str
    path: str
    symbols: list[SymbolInfo] = field(default_factory=list)
    docstring: str | None = None


@dataclass
class Drift:
    """A single claim that documentation and code disagree on."""

    symbol: str
    kind: str
    detail: str
    severity: str


@dataclass
class DriftReport:
    """The full set of drifts found for one module or scan."""

    module: str
    generated_for: str
    drifts: list[Drift] = field(default_factory=list)

    @property
    def summary(self) -> dict[str, int]:
        """Return counts by severity plus a total."""
        counts: dict[str, int] = {"high": 0, "medium": 0, "low": 0}
        for drift in self.drifts:
            if drift.severity in counts:
                counts[drift.severity] += 1
        counts["total"] = len(self.drifts)
        return counts


def severity_rank(severity: str) -> int:
    """Map a severity string to an integer rank (higher is more severe)."""
    return {"low": 1, "medium": 2, "high": 3}.get(severity, 0)
