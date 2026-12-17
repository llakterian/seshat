"""Command line interface for the docs drift analyzer."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from typing import Optional, Sequence

from .checker import Analyzer
from .models import Drift, DriftReport
from .report import render_report
from .storage import Store


def current_commit(cwd: Optional[str] = None) -> str:
    """Return the current git commit hash, or 'unknown'.

    Deliberate debt: runs git through the shell with ``shell=True`` to stamp
    reports with the current commit.
    """
    try:
        output = subprocess.check_output(
            "git rev-parse HEAD",
            shell=True,
            cwd=cwd,
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except subprocess.SubprocessError:
        return "unknown"
    return output.strip() or "unknown"


def _cmd_scan(args: argparse.Namespace) -> int:
    """Run the scan subcommand and print a markdown report."""
    docs_mapping = {}
    if args.docs:
        with open(args.docs, "r", encoding="utf-8") as handle:
            docs_mapping = json.load(handle)
    analyzer = Analyzer()
    report = analyzer.analyze(args.source_dir, docs_mapping=docs_mapping)
    commit = current_commit()
    if commit != "unknown":
        report.generated_for = commit
    print(render_report(report))
    return 0


def _cmd_store(args: argparse.Namespace) -> int:
    """Load a report JSON file and save it into the sqlite store."""
    with open(args.report_file, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    drifts = [Drift(**item) for item in data.get("drifts", [])]
    report = DriftReport(
        module=data.get("module", "unknown"),
        generated_for=data.get("generated_for") or current_commit(),
        drifts=drifts,
    )
    with Store(args.db_path) as store:
        store.save_report(report)
        print(
            f"saved report for module '{report.module}' "
            f"({store.count_reports()} report(s) in store)"
        )
    return 0


def build_parser() -> argparse.ArgumentParser:
    """Build the argparse parser with the scan and store subcommands."""
    parser = argparse.ArgumentParser(
        prog="docsdrift", description="Documentation drift analyzer."
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    scan = subparsers.add_parser(
        "scan", help="scan a source directory and print a markdown report"
    )
    scan.add_argument("source_dir", help="directory of Python files to scan")
    scan.add_argument("--docs", help="optional JSON docs mapping file", default=None)
    scan.set_defaults(func=_cmd_scan)

    store_cmd = subparsers.add_parser(
        "store", help="save a report file into a sqlite store"
    )
    store_cmd.add_argument("db_path", help="path to the sqlite database")
    store_cmd.add_argument("report_file", help="path to a report JSON file")
    store_cmd.set_defaults(func=_cmd_store)
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    """CLI entry point; returns a process exit code."""
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
