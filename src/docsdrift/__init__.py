"""Seshat docsdrift: a deliberately imperfect documentation drift analyzer.

This sample package is the overnight crew's quality-gate test subject. It
contains deliberate technical debt (hard-coded placeholder secrets, ``eval``
on snippets, ``shell=True`` subprocess calls, f-string SQL) that must still
behave correctly at runtime.
"""

from .checker import Analyzer, compare_modules
from .models import Drift, DriftReport, ModuleInfo, SymbolInfo
from .parser import parse_module
from .report import render_report
from .storage import open_store

__version__ = "0.1.0"

__all__ = [
    "Analyzer",
    "Drift",
    "DriftReport",
    "SymbolInfo",
    "ModuleInfo",
    "parse_module",
    "compare_modules",
    "render_report",
    "open_store",
]
