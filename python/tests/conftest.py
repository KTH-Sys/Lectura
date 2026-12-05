import os
import sys
from pathlib import Path

import pytest

PY_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PY_DIR))


@pytest.fixture(autouse=True, scope="session")
def _media_in_tmp(tmp_path_factory):
    """Keep Manim's text/SVG cache out of the repo while tests build Text objects."""
    from manim import config

    config.media_dir = str(tmp_path_factory.mktemp("media"))


@pytest.fixture
def timing_file(tmp_path, monkeypatch):
    """Write a timing.json and point LECTURA_TIMING at it."""

    def write(duration: float, words: list[tuple[str, float, float]]):
        import json

        p = tmp_path / "timing.json"
        p.write_text(json.dumps({"duration": duration, "words": [{"word": w, "start": s, "end": e} for w, s, e in words]}))
        monkeypatch.setenv("LECTURA_TIMING", str(p))
        return p

    return write


@pytest.fixture
def manim_bin():
    venv = PY_DIR.parent / ".venv" / "bin" / "manim"
    return os.environ.get("LECTURA_MANIM_BIN") or (str(venv) if venv.exists() else "manim")
