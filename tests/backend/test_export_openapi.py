import json

from backend.app.main import app
from backend.scripts.export_openapi import main, render_openapi


def test_render_openapi_matches_app_schema() -> None:
    assert json.loads(render_openapi()) == app.openapi()


def test_render_openapi_is_deterministic() -> None:
    assert render_openapi() == render_openapi()


def test_main_writes_file(tmp_path) -> None:
    output = tmp_path / "nested" / "openapi.json"

    assert main([str(output)]) == 0

    document = json.loads(output.read_text(encoding="utf-8"))
    assert document["openapi"].startswith("3.")
    assert "/api/v1/findings" in document["paths"]


def test_main_writes_stdout(capsys) -> None:
    assert main([]) == 0

    assert json.loads(capsys.readouterr().out) == app.openapi()
