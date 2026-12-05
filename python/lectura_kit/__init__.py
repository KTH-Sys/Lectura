"""Lectura render kit for Manim Community.

Every generated scene imports this module. It provides:

* the active theme palette (BG, SURFACE, INK, MUTED, ACCENT, ACCENT_2, GOOD, BAD)
* registered fonts (Inter for text, JetBrains Mono for code)
* ``LecturaScene``: a Scene whose clock is the narration. ``self.cue("phrase")``
  waits until the narrator says that phrase, so animation lands on the word.
* small layout helpers that are known to work on this Manim version.

The pipeline sets two environment variables before rendering:
  LECTURA_THEME   midnight | ember | chalk
  LECTURA_TIMING  path to {"duration": float, "words": [{"word", "start", "end"}]}
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import manimpango
from manim import (
    DOWN,
    LEFT,
    RIGHT,
    UP,
    UL,
    Arrow,
    Code,
    FadeIn,
    Line,
    MarkupText,
    Paragraph,
    RoundedRectangle,
    Scene,
    Text,
    VGroup,
    config,
)

# --------------------------------------------------------------------------- fonts

_FONT_DIR = Path(__file__).parent / "fonts"
for _f in ("Inter.ttf", "JetBrainsMono.ttf"):
    _p = _FONT_DIR / _f
    if _p.exists():
        manimpango.register_font(str(_p))

FONT = "Inter"
MONO = "JetBrains Mono"

# --------------------------------------------------------------------------- theme

THEMES = {
    # Deep black with a cold blue nebula accent.
    "midnight": dict(
        BG="#05060A", SURFACE="#0E1220", EDGE="#232A3D", INK="#F3F5FA", MUTED="#8C93A6",
        ACCENT="#5B8CFF", ACCENT_2="#7FE0D4", GOOD="#5FD39A", BAD="#FF6B6B", GRID="#151A28",
    ),
    # Black with warm ember highlights.
    "ember": dict(
        BG="#070504", SURFACE="#16100C", EDGE="#33241A", INK="#FAF5F0", MUTED="#A39486",
        ACCENT="#FF7A3D", ACCENT_2="#FFC26B", GOOD="#7ED69A", BAD="#FF5F5F", GRID="#1C140F",
    ),
    # Light paper for print-like lectures.
    "chalk": dict(
        BG="#F4F1EA", SURFACE="#FFFFFF", EDGE="#D9D3C7", INK="#16181D", MUTED="#6B6F78",
        ACCENT="#2F5BEA", ACCENT_2="#E0662B", GOOD="#1E8E5A", BAD="#C8372D", GRID="#E6E1D6",
    ),
}

THEME_NAME = os.environ.get("LECTURA_THEME", "midnight")
_T = THEMES.get(THEME_NAME, THEMES["midnight"])
BG = _T["BG"]
SURFACE = _T["SURFACE"]
EDGE = _T["EDGE"]
INK = _T["INK"]
MUTED = _T["MUTED"]
ACCENT = _T["ACCENT"]
ACCENT_2 = _T["ACCENT_2"]
GOOD = _T["GOOD"]
BAD = _T["BAD"]
GRID = _T["GRID"]

config.background_color = BG
Text.set_default(font=FONT, color=INK)
MarkupText.set_default(font=FONT, color=INK)
Paragraph.set_default(font=FONT, color=INK)

# Frame is 16:9: 14.22 x 8 units. Keep content inside this safe area.
SAFE_W = 12.6
SAFE_H = 6.6
TOP_Y = 3.3
BOTTOM_Y = -2.9  # below this a caption band is reserved

# --------------------------------------------------------------------------- timing


def _norm(s: str) -> str:
    return re.sub(r"[^\w]+", "", s.lower())


def _load_timing() -> dict:
    p = os.environ.get("LECTURA_TIMING")
    if p and Path(p).exists():
        try:
            return json.loads(Path(p).read_text())
        except Exception:
            pass
    return {"duration": 0.0, "words": []}


class LecturaScene(Scene):
    """A Scene clocked by its narration. Subclass it and implement ``construct``."""

    LEAD = 0.12  # start a move slightly before the word, so it does not read as lag

    def setup(self):
        self.camera.background_color = BG
        t = _load_timing()
        self.narration_length: float = float(t.get("duration") or 0.0)
        self.narration_words: list[dict] = t.get("words") or []
        self._tokens = [_norm(w.get("word", "")) for w in self.narration_words]
        self._last_cue_index = 0

    # -- the clock ---------------------------------------------------------
    def now(self) -> float:
        return float(self.time)

    def at(self, phrase: str, n: int = 1) -> float | None:
        """Time (s) when ``phrase`` is spoken (nth occurrence), minus a small lead.

        Matching ignores case and punctuation. Returns None if the phrase is not
        in the narration.
        """
        target = [_norm(x) for x in phrase.split() if _norm(x)]
        if not target or not self._tokens:
            return None
        hits = 0
        for i in range(len(self._tokens) - len(target) + 1):
            if self._tokens[i : i + len(target)] == target:
                hits += 1
                if hits == n:
                    return max(0.0, float(self.narration_words[i]["start"]) - self.LEAD)
        # fall back to a prefix match on the first word (handles plurals etc.)
        for i, tok in enumerate(self._tokens):
            if tok.startswith(target[0][:5]) and i >= self._last_cue_index:
                return max(0.0, float(self.narration_words[i]["start"]) - self.LEAD)
        return None

    def hold_to(self, t: float | None) -> None:
        """Wait until absolute scene time ``t``. No-op if already past it."""
        if t is None:
            return
        dt = t - self.now()
        if dt > 1.0 / config.frame_rate:
            self.wait(dt)

    def cue(self, phrase: str, n: int = 1) -> None:
        """Wait until the narrator says ``phrase``."""
        self.hold_to(self.at(phrase, n))

    def remaining(self) -> float:
        return max(0.0, self.narration_length - self.now())

    def finish(self, tail: float = 0.4) -> None:
        """Hold the final frame until the narration ends (plus a short tail)."""
        self.hold_to(self.narration_length + tail)
        if self.now() < 0.5:
            self.wait(0.5)


# --------------------------------------------------------------------------- helpers


def fit(mob, max_w: float = SAFE_W, max_h: float = SAFE_H):
    """Scale ``mob`` down (never up) so it fits within max_w x max_h."""
    if mob.width > max_w:
        mob.scale_to_fit_width(max_w)
    if mob.height > max_h:
        mob.scale_to_fit_height(max_h)
    return mob


def heading(text: str, size: int = 40):
    """Section heading pinned to the top-left with a short accent rule."""
    t = Text(text, font_size=size, weight="MEDIUM")
    fit(t, SAFE_W, 1.0)
    t.to_corner(UL, buff=0.6)
    start = t.get_corner(DOWN + LEFT) + DOWN * 0.18
    rule = Line(start, start + RIGHT * 0.9, color=ACCENT, stroke_width=4)
    return VGroup(t, rule)


def body(text: str, size: int = 28, color: str | None = None, width: float = 9.0):
    """Wrapped paragraph text. Use sparingly: the voice carries the words."""
    words = text.split()
    lines, line = [], ""
    max_chars = max(12, int(width * 72 / size * 1.15))
    for w in words:
        if len(line) + len(w) + 1 > max_chars and line:
            lines.append(line)
            line = w
        else:
            line = f"{line} {w}".strip()
    if line:
        lines.append(line)
    p = Paragraph(*lines, font_size=size, color=color or INK, line_spacing=0.9)
    return fit(p, width, SAFE_H)


def label(text: str, size: int = 24, color: str | None = None):
    return Text(text, font_size=size, color=color or MUTED)


def mono(text: str, size: int = 26, color: str | None = None):
    return Text(text, font=MONO, font_size=size, color=color or INK)


def card(width: float = 3.0, height: float = 1.6, color: str | None = None, fill: str | None = None):
    """Rounded surface card like the UI's glass panels."""
    return RoundedRectangle(
        width=width, height=height, corner_radius=0.22,
        stroke_color=color or EDGE, stroke_width=2,
        fill_color=fill or SURFACE, fill_opacity=1.0,
    )


def boxed(text: str, color: str | None = None, size: int = 28, pad: float = 0.35, fill: str | None = None):
    """Text inside a rounded card, as one VGroup (card, text)."""
    t = Text(text, font_size=size, color=INK)
    ref_h = Text("Ag", font_size=size).height  # uniform height regardless of glyphs
    c = card(t.width + pad * 2, max(t.height, ref_h) + pad * 2, color=color or EDGE, fill=fill)
    t.move_to(c)
    return VGroup(c, t)


def chip(text: str, color: str | None = None, size: int = 20):
    """Small pill, like the UI's tags."""
    t = Text(text, font_size=size, color=INK)
    r = RoundedRectangle(width=t.width + 0.5, height=t.height + 0.3, corner_radius=(t.height + 0.3) / 2,
                         stroke_color=color or EDGE, stroke_width=1.6, fill_color=SURFACE, fill_opacity=1)
    t.move_to(r)
    return VGroup(r, t)


def stat(value: str, caption: str, color: str | None = None):
    """Big number with a muted caption under it."""
    v = Text(value, font_size=72, color=color or INK, weight="MEDIUM")
    c = Text(caption, font_size=22, color=MUTED).next_to(v, DOWN, buff=0.2)
    return VGroup(v, c)


def bullets(items: list[str], size: int = 28, color: str | None = None, gap: float = 0.32):
    """Vertical list with accent dots. Animate with LaggedStart(*[FadeIn(b) for b in group])."""
    rows = VGroup()
    for it in items:
        dot = Text("•", font_size=size, color=color or ACCENT)
        t = Text(it, font_size=size, color=INK)
        rows.add(VGroup(dot, t).arrange(RIGHT, buff=0.22))
    rows.arrange(DOWN, aligned_edge=LEFT, buff=gap)
    return fit(rows)


def code_panel(source: str, language: str = "python", size: int = 22):
    """Syntax-highlighted code on a themed panel (works on Manim 0.19+ API)."""
    c = Code(
        code_string=source.strip("\n"),
        language=language,
        formatter_style="monokai" if THEME_NAME != "chalk" else "friendly",
        add_line_numbers=False,
        background="rectangle",
        background_config={"fill_color": SURFACE, "stroke_color": EDGE, "stroke_width": 2, "buff": 0.3},
        paragraph_config={"font": MONO, "font_size": size},
    )
    return fit(c, SAFE_W, SAFE_H - 0.8)


def connect(a, b, color: str | None = None, buff: float = 0.12):
    """Arrow from mobject ``a`` to ``b`` (edge to edge)."""
    return Arrow(a.get_center(), b.get_center(), buff=0, color=color or MUTED, stroke_width=4,
                 max_tip_length_to_length_ratio=0.12).put_start_and_end_on(
        _edge_toward(a, b, buff), _edge_toward(b, a, buff))


def _edge_toward(a, b, buff):
    import numpy as np

    d = b.get_center() - a.get_center()
    if np.allclose(d, 0):
        return a.get_center()
    d = d / np.linalg.norm(d)
    # pick the boundary point of a's bounding box along direction d
    hw, hh = a.width / 2 + buff, a.height / 2 + buff
    sx = hw / abs(d[0]) if abs(d[0]) > 1e-6 else float("inf")
    sy = hh / abs(d[1]) if abs(d[1]) > 1e-6 else float("inf")
    return a.get_center() + d * min(sx, sy)


def reveal(*mobs, shift=UP * 0.15):
    """Soft fade-up used across Lectura videos."""
    return [FadeIn(m, shift=shift) for m in mobs]


__all__ = [
    "BG", "SURFACE", "EDGE", "INK", "MUTED", "ACCENT", "ACCENT_2", "GOOD", "BAD", "GRID",
    "FONT", "MONO", "SAFE_W", "SAFE_H", "TOP_Y", "BOTTOM_Y", "THEME_NAME",
    "LecturaScene", "fit", "heading", "body", "label", "mono", "card", "boxed", "chip",
    "stat", "bullets", "code_panel", "connect", "reveal",
]
