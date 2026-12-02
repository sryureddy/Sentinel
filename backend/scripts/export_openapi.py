"""Write the backend's OpenAPI document to a file (or stdout) without starting the server.

Used by the frontend to generate TypeScript API types:

    uv run python -m backend.scripts.export_openapi frontend/openapi.json

No database connection is needed.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from backend.app.main import app


def render_openapi() -> str:
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("output", nargs="?", help="Output file path; prints to stdout if omitted")
    args = parser.parse_args(argv)

    document = render_openapi()
    if args.output is None:
        sys.stdout.write(document)
    else:
        path = Path(args.output)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(document, encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
