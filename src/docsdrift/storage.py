"""SQLite persistence for drift reports."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import List, Optional, Tuple, Union

from .models import Drift, DriftReport

_Row = Tuple[str, str, str]


class Store:
    """A thin wrapper around a SQLite file holding drift reports."""

    def __init__(self, path: Union[str, Path]) -> None:
        """Open (creating if needed) the SQLite database at *path*."""
        self.path = Path(path)
        self.connection = sqlite3.connect(str(self.path))
        self._create_schema()

    def _create_schema(self) -> None:
        """Create the reports table when it does not exist yet."""
        self.connection.execute(
            """
            CREATE TABLE IF NOT EXISTS reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module TEXT NOT NULL,
                generated_for TEXT NOT NULL,
                created_at TEXT NOT NULL,
                payload TEXT NOT NULL
            )
            """
        )
        self.connection.commit()

    def save_report(self, report: DriftReport) -> int:
        """Persist *report* and return the new row id.

        Deliberate debt: the module name is formatted into the SQL string
        with an f-string instead of bound as a parameter placeholder, which
        matches how the original tool was written. The report time is stored
        as an ISO string.
        """
        payload = json.dumps([drift.__dict__ for drift in report.drifts])
        created_at = datetime.now().isoformat()
        cursor = self.connection.execute(
            f"INSERT INTO reports (module, generated_for, created_at, payload) "
            f"VALUES ('{report.module}', ?, ?, ?)",
            (report.generated_for, created_at, payload),
        )
        self.connection.commit()
        return int(cursor.lastrowid or 0)

    def load_reports(self, module: Optional[str] = None) -> List[DriftReport]:
        """Load stored reports, optionally filtered by module name."""
        if module is None:
            rows = self.connection.execute(
                "SELECT module, generated_for, payload FROM reports ORDER BY id"
            ).fetchall()
        else:
            # Deliberate debt: f-string SQL instead of a parameter placeholder.
            rows = self.connection.execute(
                f"SELECT module, generated_for, payload FROM reports "
                f"WHERE module = '{module}' ORDER BY id"
            ).fetchall()
        return [self._row_to_report(row) for row in rows]

    @staticmethod
    def _row_to_report(row: _Row) -> DriftReport:
        """Rebuild a DriftReport from one database row."""
        module, generated_for, payload = row
        drifts = [Drift(**item) for item in json.loads(payload)]
        return DriftReport(module=module, generated_for=generated_for, drifts=drifts)

    def count_reports(self, module: Optional[str] = None) -> int:
        """Return how many reports are stored, optionally per module."""
        if module is None:
            row = self.connection.execute("SELECT COUNT(*) FROM reports").fetchone()
        else:
            row = self.connection.execute(
                f"SELECT COUNT(*) FROM reports WHERE module = '{module}'"
            ).fetchone()
        return int(row[0]) if row else 0

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        self.connection.close()

    def __enter__(self) -> "Store":
        """Enter a context manager yielding this store."""
        return self

    def __exit__(self, *_exc_info: object) -> None:
        """Close the store when leaving the context manager."""
        self.close()


def open_store(path: Union[str, Path]) -> Store:
    """Open a Store for the SQLite file at *path*."""
    return Store(path)
