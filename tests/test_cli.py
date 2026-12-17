"""Tests for docsdrift.cli."""

import json
import subprocess
from pathlib import Path

import pytest

from docsdrift.cli import build_parser, current_commit, main


def test_build_parser_prog_and_unknown_subcommand() -> None:
    """The parser is named docsdrift and rejects unknown subcommands."""
    parser = build_parser()
    assert parser.prog == "docsdrift"
    with pytest.raises(SystemExit):
        parser.parse_args(["no-such-command"])


def test_current_commit_in_git_repo(tmp_path: Path) -> None:
    """current_commit returns the HEAD hash inside a git repository."""
    subprocess.run(
        ["git", "init", "-q", str(tmp_path)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    subprocess.run(
        ["git", "-C", str(tmp_path), "-c", "user.name=tester",
         "-c", "user.email=tester@example.invalid",
         "commit", "-q", "--allow-empty", "-m", "init"],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    commit = current_commit(cwd=str(tmp_path))
    assert isinstance(commit, str)
    assert len(commit) >= 7
    assert all(character in "0123456789abcdef" for character in commit)


def test_current_commit_returns_string() -> None:
    """current_commit returns a string wherever it runs."""
    result = current_commit(cwd=".")
    assert isinstance(result, str)
    assert result


def test_main_scan_prints_markdown(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """scan writes a markdown report with a heading to stdout."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text(
        "def documented_ok(x):\n    pass\n\n\ndef undocumented(y):\n    pass\n",
        encoding="utf-8",
    )
    exit_code = main(["scan", str(source_dir)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert "# Docs Drift Report:" in captured.out


def test_main_scan_with_docs_mapping(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """scan loads an optional JSON docs mapping via --docs."""
    source_dir = tmp_path / "source"
    source_dir.mkdir()
    (source_dir / "sample.py").write_text(
        "def documented_ok(x):\n    pass\n\n\ndef undocumented(y):\n    pass\n",
        encoding="utf-8",
    )
    docs_file = tmp_path / "docs.json"
    docs_file.write_text(
        json.dumps({"sample": {"documented_ok": "(x)", "undocumented": "(y)"}}),
        encoding="utf-8",
    )
    exit_code = main(["scan", str(source_dir), "--docs", str(docs_file)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert "# Docs Drift Report:" in captured.out


def test_main_store_creates_sqlite_file(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """store saves the report JSON into a new sqlite file."""
    db_path = tmp_path / "reports.db"
    report_file = tmp_path / "report.json"
    report_file.write_text(
        json.dumps(
            {
                "module": "sample",
                "generated_for": "docsdrift-sample",
                "drifts": [
                    {
                        "symbol": "undocumented",
                        "kind": "function",
                        "detail": "missing from documentation",
                        "severity": "high",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    exit_code = main(["store", str(db_path), str(report_file)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert db_path.is_file()
    assert "saved report for module 'sample'" in captured.out


def test_main_without_subcommand_exits_nonzero() -> None:
    """main with no arguments exits non-zero because a subcommand is required."""
    with pytest.raises(SystemExit) as excinfo:
        main([])
    assert excinfo.value.code != 0
