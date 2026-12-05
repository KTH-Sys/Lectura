"""Unit tests for lectura_kit's narration clock and layout helpers (no rendering)."""

import pytest

from lectura_kit import LecturaScene, body, fit
from manim import Square, config

WORDS = [("Look", 0.0, 0.3), ("at", 0.3, 0.4), ("bucket", 0.5, 0.9), ("three,", 0.9, 1.3),
         ("then", 1.5, 1.7), ("BUCKET", 2.0, 2.4), ("three!", 2.4, 2.8)]


@pytest.fixture
def scene(timing_file):
    timing_file(3.0, WORDS)
    s = LecturaScene()
    s.setup()
    s.waits = []
    s.wait = lambda dt=1.0, **_: s.waits.append(dt)  # record instead of rendering
    return s


def test_reads_narration_length_and_words(scene):
    assert scene.narration_length == 3.0
    assert len(scene.narration_words) == len(WORDS)


def test_cue_lands_just_before_the_word(scene):
    assert scene.at("bucket three") == pytest.approx(0.5 - LecturaScene.LEAD)


def test_matching_ignores_case_and_punctuation_and_counts_occurrences(scene):
    assert scene.at("Bucket Three!", n=2) == pytest.approx(2.0 - LecturaScene.LEAD)


def test_lead_never_goes_negative(scene):
    assert scene.at("look") == 0.0


def test_unknown_phrase_returns_none_and_cue_does_not_wait(scene):
    assert scene.at("xylophone") is None
    scene.cue("xylophone")
    assert scene.waits == []


def test_cue_waits_until_the_word(scene):
    scene.cue("then")
    assert scene.waits == [pytest.approx(1.5 - LecturaScene.LEAD)]


def test_hold_to_never_waits_a_negative_or_tiny_amount(scene):
    scene.renderer.time = 2.0
    scene.hold_to(1.0)  # already past
    scene.hold_to(2.0 + 0.5 / config.frame_rate)  # less than a frame away
    scene.hold_to(None)
    assert scene.waits == []
    scene.hold_to(2.5)
    assert scene.waits == [pytest.approx(0.5)]


def test_finish_holds_to_the_end_of_narration_plus_tail(scene):
    scene.renderer.time = 1.0
    scene.finish(tail=0.4)
    assert scene.waits == [pytest.approx(2.4)]
    assert all(w > 0 for w in scene.waits)


def test_finish_with_no_timing_still_produces_a_short_clip(timing_file):
    timing_file(0.0, [])
    s = LecturaScene()
    s.setup()
    waits = []
    s.wait = lambda dt=1.0, **_: waits.append(dt)
    s.finish()
    assert waits and all(w > 0 for w in waits)


def test_kit_never_overrides_manims_duration():
    # Manim uses `duration` internally; the kit exposes narration_length instead.
    assert "duration" not in LecturaScene.__dict__


def test_fit_scales_down_but_never_up():
    big = Square(side_length=20)
    fit(big, 4, 4)
    assert big.width == pytest.approx(4)
    small = Square(side_length=1)
    fit(small, 4, 4)
    assert small.width == pytest.approx(1)


def test_body_wraps_long_text_inside_its_width():
    p = body("word " * 80, width=6.0)
    assert p.width <= 6.0 + 1e-6
    assert len(p.submobjects) > 1  # wrapped onto several lines
