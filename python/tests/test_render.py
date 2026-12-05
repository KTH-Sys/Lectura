"""Smoke renders through the real Manim CLI at a tiny size: every theme, and the fallback scene."""

import json
import os
import subprocess
from pathlib import Path

import pytest

PY_DIR = Path(__file__).resolve().parents[1]

TINY_SCENE = """
import os, sys
sys.path.insert(0, os.environ["LECTURA_KIT"])
from manim import *
from lectura_kit import *

class Main(LecturaScene):
    def construct(self):
        self.play(FadeIn(heading("Theme check")), run_time=0.3)
        self.add(boxed("ACCENT", color=ACCENT).shift(DOWN))
        self.finish(tail=0.1)
"""


def render(manim_bin, script: Path, workdir: Path, **env):
    timing = workdir / "timing.json"
    if not timing.exists():
        timing.write_text(json.dumps({"duration": 0.6, "words": []}))
    result = subprocess.run(
        [manim_bin, "render", "--disable_caching", "--format", "mp4", "--progress_bar", "none",
         "-r", "160,90", "--frame_rate", "5", "--media_dir", str(workdir / "media"), "-o", "scene",
         str(script), "Main"],
        cwd=workdir, capture_output=True, text=True, timeout=180,
        env={**os.environ, "LECTURA_KIT": str(PY_DIR), "LECTURA_TIMING": str(timing), **env},
    )
    videos = [p for p in (workdir / "media").rglob("scene.mp4") if "partial_movie_files" not in p.parts]
    assert result.returncode == 0 and videos, result.stderr[-2000:]
    return videos[0]


@pytest.mark.parametrize("theme", ["midnight", "ember", "chalk"])
def test_every_theme_renders(tmp_path, manim_bin, theme):
    script = tmp_path / "scene.py"
    script.write_text(TINY_SCENE)
    assert render(manim_bin, script, tmp_path, LECTURA_THEME=theme).stat().st_size > 0


@pytest.mark.parametrize("points", [
    [],
    ["A very long key point that keeps going " * 6, "Second point " * 10, "3", "4", "5", "6 is dropped"],
], ids=["no-points", "long-points"])
def test_fallback_scene_renders(tmp_path, manim_bin, points):
    spec = tmp_path / "fallback.json"
    spec.write_text(json.dumps({"heading": "Fallback heading that is fairly long", "points": points}))
    (tmp_path / "timing.json").write_text(json.dumps({"duration": 1.5, "words": []}))
    video = render(manim_bin, PY_DIR / "fallback_scene.py", tmp_path, LECTURA_FALLBACK=str(spec))
    assert video.stat().st_size > 0
