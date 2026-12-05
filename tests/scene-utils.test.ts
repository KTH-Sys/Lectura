import { describe, expect, it } from "vitest";
import { buildCues, evenWords, extractPython, toTimestamp } from "../src/lib/scene-utils";
import type { Word } from "../src/lib/types";

describe("extractPython", () => {
  it("takes the code out of a ```python fence", () => {
    const reply = "Here you go:\n```python\nclass Main(LecturaScene):\n    pass\n```\nEnjoy.";
    expect(extractPython(reply)).toBe("class Main(LecturaScene):\n    pass");
  });

  it("accepts a bare reply with no fence", () => {
    expect(extractPython("  class Main(LecturaScene):\n    pass\n")).toBe("class Main(LecturaScene):\n    pass");
  });

  it("uses the first fence when there are several", () => {
    const reply = "```py\nclass Main(LecturaScene): pass\n```\n```python\nprint('other')\n```";
    expect(extractPython(reply)).toBe("class Main(LecturaScene): pass");
  });

  it("rejects code without the Main scene", () => {
    expect(() => extractPython("```python\nclass Intro(Scene): pass\n```")).toThrow(/class Main/);
  });
});

describe("evenWords", () => {
  it("spreads the words evenly across the clip", () => {
    const words = evenWords("one two  three\nfour", 8);
    expect(words.map((w) => w.word)).toEqual(["one", "two", "three", "four"]);
    expect(words.map((w) => w.start)).toEqual([0, 2, 4, 6]);
    expect(words.at(-1)!.end).toBe(8);
  });

  it("returns nothing for empty narration", () => {
    expect(evenWords("   ", 5)).toEqual([]);
  });
});

describe("toTimestamp", () => {
  it("formats WebVTT and SRT separators", () => {
    expect(toTimestamp(0, ".")).toBe("00:00:00.000");
    expect(toTimestamp(61.5, ".")).toBe("00:01:01.500");
    expect(toTimestamp(3661.007, ",")).toBe("01:01:01,007");
  });

  it("rounds to the nearest millisecond, carrying into seconds", () => {
    expect(toTimestamp(59.9996, ".")).toBe("00:01:00.000");
  });
});

describe("buildCues", () => {
  const w = (word: string, start: number, end = start + 0.4): Word => ({ word, start, end });

  it("breaks cues at sentence punctuation and offsets them by scene start", () => {
    const cues = buildCues([{ words: [w("Hello", 0), w("world.", 0.5), w("Next", 1.2), w("bit", 1.6)] }], [10]);
    expect(cues.map((c) => c.text)).toEqual(["Hello world.", "Next bit"]);
    expect(cues[0].start).toBe(10);
    expect(cues[1].start).toBeCloseTo(11.2);
  });

  it("caps a cue at nine words", () => {
    const words = Array.from({ length: 12 }, (_, i) => w(`w${i}`, i * 0.3, i * 0.3 + 0.2));
    const cues = buildCues([{ words }], [0]);
    expect(cues[0].text.split(" ")).toHaveLength(9);
    expect(cues[1].text.split(" ")).toHaveLength(3);
  });

  it("never lets a cue overlap the next one", () => {
    const cues = buildCues([{ words: [w("A.", 0, 1)] }, { words: [w("B.", 0, 1)] }], [0, 1.05]);
    expect(cues[0].end).toBeLessThan(cues[1].start);
  });

  it("skips scenes that have no words", () => {
    expect(buildCues([{ words: [] }, {}], [0, 3])).toEqual([]);
  });
});
