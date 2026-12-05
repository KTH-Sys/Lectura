// Pure helpers used by the pipeline. No I/O, so they are unit-tested in tests/.
import type { SceneState, Word } from "./types";

/** Pull the Python file out of a model reply (fenced or bare) and check it defines the scene. */
export function extractPython(text: string) {
  const fence = text.match(/```(?:python|py)?\s*\n([\s\S]*?)```/);
  const code = (fence ? fence[1] : text).trim();
  if (!/class\s+Main\s*\(/.test(code)) throw new Error("Generated code has no `class Main(LecturaScene)`");
  return code;
}

/** Fallback word timings: spread the words evenly across the clip. */
export function evenWords(text: string, seconds: number): Word[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  const step = seconds / Math.max(1, tokens.length);
  return tokens.map((word, i) => ({ word, start: i * step, end: (i + 1) * step }));
}

/** HH:MM:SS.mmm (WebVTT) or HH:MM:SS,mmm (SRT). */
export function toTimestamp(sec: number, sep: "." | ",") {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(r, 3)}`;
}

/** Group word timings into short caption cues, offset by each scene's start in the final video. */
export function buildCues(scenes: Pick<SceneState, "words">[], offsets: number[]) {
  const cues: { start: number; end: number; text: string }[] = [];
  scenes.forEach((scene, i) => {
    const words = scene.words ?? [];
    let cur: Word[] = [];
    const flush = () => {
      if (!cur.length) return;
      cues.push({ start: offsets[i] + cur[0].start, end: offsets[i] + cur[cur.length - 1].end + 0.15, text: cur.map((w) => w.word.trim()).join(" ") });
      cur = [];
    };
    for (const w of words) {
      cur.push(w);
      const text = cur.map((x) => x.word).join(" ");
      if (/[.!?;:]$/.test(w.word.trim()) || cur.length >= 9 || text.length > 46) flush();
    }
    flush();
  });
  // Never overlap the next cue.
  for (let i = 0; i < cues.length - 1; i++) cues[i].end = Math.min(cues[i].end, cues[i + 1].start - 0.01);
  return cues;
}
