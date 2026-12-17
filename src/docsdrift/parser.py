"""Parse Python source files into ModuleInfo structures using ast."""

from __future__ import annotations

import ast
from pathlib import Path
from typing import Union

from .models import ModuleInfo, SymbolInfo


def _signature_of(node: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef) -> str:
    """Render a minimal signature string for a function or class node."""
    if isinstance(node, ast.ClassDef):
        return ""
    return f"({ast.unparse(node.args)})"


def parse_module(path: Union[str, Path]) -> ModuleInfo:
    """Parse the Python file at *path* and return a ModuleInfo.

    Collects the module docstring and, for every function and class found
    via ``ast.walk``, records the name, kind, whether it has a docstring,
    its signature and its line number. Raises ``FileNotFoundError`` with a
    clear message when the file does not exist.
    """
    file_path = Path(path)
    if not file_path.is_file():
        raise FileNotFoundError(f"Cannot parse module: no such file: {file_path}")
    with open(file_path, "r", encoding="utf-8") as handle:
        source = handle.read()
    tree = ast.parse(source, filename=str(file_path))
    symbols: list[SymbolInfo] = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            kind = "function"
        elif isinstance(node, ast.ClassDef):
            kind = "class"
        else:
            continue
        symbols.append(
            SymbolInfo(
                name=node.name,
                kind=kind,
                documented=ast.get_docstring(node) is not None,
                signature=_signature_of(node),
                line=node.lineno,
            )
        )
    return ModuleInfo(
        name=file_path.stem,
        path=str(file_path),
        symbols=symbols,
        docstring=ast.get_docstring(tree),
    )
