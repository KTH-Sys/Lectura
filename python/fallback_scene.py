"""Deterministic fallback scene.

Used when generated code still fails after the repair loop, so a video always
completes. Reads LECTURA_FALLBACK = path to {"heading": str, "points": [str]}.
"""

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.environ.get("LECTURA_KIT", str(Path(__file__).parent)))

from manim import DOWN, LEFT, UP, FadeIn, LaggedStart, Write  # noqa: E402

from lectura_kit import LecturaScene, bullets, heading  # noqa: E402


class Main(LecturaScene):
    def construct(self):
        spec = json.loads(Path(os.environ["LECTURA_FALLBACK"]).read_text())
        title = heading(spec.get("heading", ""))
        self.play(FadeIn(title, shift=UP * 0.1), run_time=0.6)
        points = [p for p in spec.get("points", []) if p][:5]
        if points:
            group = bullets(points).next_to(title, DOWN, buff=0.8).align_to(title, LEFT)
            slot = max(0.6, (self.narration_length - 1.0) / (len(points) + 1))
            for i, row in enumerate(group):
                self.hold_to(0.8 + i * slot)
                self.play(FadeIn(row, shift=UP * 0.12), run_time=0.5)
        self.finish()
