"""Finished runs are kept as JSON files in a Docker volume (no database access needed)."""

from __future__ import annotations

import re
from pathlib import Path
from typing import TypeVar

from pydantic import BaseModel

from bench.models import PqcRun, TestRun

T = TypeVar("T", bound=BaseModel)
_ID = re.compile(r"^[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$")


class Store:
    def __init__(self, root: str) -> None:
        self.root = Path(root)
        for sub in ("tests", "pqc"):
            (self.root / sub).mkdir(parents=True, exist_ok=True)

    def _path(self, sub: str, run_id: str) -> Path:
        if not _ID.match(run_id):  # ids come from URLs: never let one escape the folder
            raise KeyError(run_id)
        return self.root / sub / f"{run_id}.json"

    def save_test(self, run: TestRun) -> None:
        self._path("tests", run.id).write_text(run.model_dump_json())

    def save_pqc(self, run: PqcRun) -> None:
        self._path("pqc", run.id).write_text(run.model_dump_json())

    def _load(self, sub: str, run_id: str, model: type[T]) -> T:
        p = self._path(sub, run_id)
        if not p.exists():
            raise KeyError(run_id)
        return model.model_validate_json(p.read_text())

    def test(self, run_id: str) -> TestRun:
        return self._load("tests", run_id, TestRun)

    def pqc(self, run_id: str) -> PqcRun:
        return self._load("pqc", run_id, PqcRun)

    def list_ids(self, sub: str, limit: int = 30) -> list[str]:
        files = sorted((self.root / sub).glob("*.json"), reverse=True)[:limit]
        return [f.stem for f in files]
