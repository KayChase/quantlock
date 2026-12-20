"""Write JSON Schema for all public models to shared/schema/scanner.schema.json."""

import json
import sys
from pathlib import Path

from pydantic import BaseModel
from pydantic.json_schema import models_json_schema

from app.models import HealthResponse, ScanRequest, ScanResult

MODELS: list[type[BaseModel]] = [HealthResponse, ScanRequest, ScanResult]


def main() -> None:
    _, schema = models_json_schema([(m, "serialization") for m in MODELS], title="ScannerSchema")
    out = (
        Path(sys.argv[1])
        if len(sys.argv) > 1
        else (Path(__file__).resolve().parents[2] / "shared" / "schema" / "scanner.schema.json")
    )
    out.write_text(json.dumps(schema, indent=2, sort_keys=True) + "\n")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
