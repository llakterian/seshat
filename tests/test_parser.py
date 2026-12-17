"""Tests for docsdrift.parser.parse_module."""

from pathlib import Path

import pytest

from docsdrift.models import ModuleInfo
from docsdrift.parser import parse_module

SAMPLE = '''"""Sample module for the parser tests."""


def documented(x: int) -> int:
    """Return x doubled."""
    return x * 2


def undocumented(x: int) -> int:
    return x + 1


class Widget:
    """A widget."""
'''


def test_parse_module_name(tmp_path: Path) -> None:
    """The module name is the file stem."""
    path = tmp_path / "widget.py"
    path.write_text(SAMPLE, encoding="utf-8")
    module = parse_module(path)
    assert isinstance(module, ModuleInfo)
    assert module.name == "widget"
    assert module.docstring is not None and "Sample module" in module.docstring


def test_documented_function_reported(tmp_path: Path) -> None:
    """A function with a docstring is marked documented with a signature."""
    path = tmp_path / "widget.py"
    path.write_text(SAMPLE, encoding="utf-8")
    module = parse_module(path)
    by_name = {symbol.name: symbol for symbol in module.symbols}
    assert "documented" in by_name
    assert by_name["documented"].documented is True
    assert by_name["documented"].kind == "function"
    assert by_name["documented"].signature == "(x: int)"
    assert by_name["documented"].line > 0


def test_undocumented_function_reported(tmp_path: Path) -> None:
    """A function without a docstring is marked not documented."""
    path = tmp_path / "widget.py"
    path.write_text(SAMPLE, encoding="utf-8")
    module = parse_module(path)
    by_name = {symbol.name: symbol for symbol in module.symbols}
    assert "undocumented" in by_name
    assert by_name["undocumented"].documented is False


def test_missing_file_raises(tmp_path: Path) -> None:
    """A nonexistent file raises a clear FileNotFoundError."""
    with pytest.raises(FileNotFoundError):
        parse_module(tmp_path / "nope.py")
