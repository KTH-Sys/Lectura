import path from "node:path";
import fs from "node:fs";

const ROOT = process.cwd();

function venvBin(name: string) {
  const unix = path.join(/*turbopackIgnore: true*/ ROOT, ".venv", "bin", name);
  const win = path.join(/*turbopackIgnore: true*/ ROOT, ".venv", "Scripts", `${name}.exe`);
  return fs.existsSync(unix) ? unix : fs.existsSync(win) ? win : name;
}

export const config = {
  root: ROOT,
  dataDir: path.resolve(/*turbopackIgnore: true*/ ROOT, process.env.LECTURA_DATA_DIR ?? "data/jobs"),
  kitDir: path.join(/*turbopackIgnore: true*/ ROOT, "python"),
  fallbackScene: path.join(/*turbopackIgnore: true*/ ROOT, "python", "fallback_scene.py"),
  manim: process.env.LECTURA_MANIM_BIN ?? venvBin("manim"),
  ffmpeg: process.env.FFMPEG_BIN ?? "ffmpeg",
  ffprobe: process.env.FFPROBE_BIN ?? "ffprobe",

  // OpenAI. Every model is overridable; each call falls back down the chain if a
  // model is unavailable to the account.
  models: {
    reasoning: process.env.LECTURA_MODEL ?? "gpt-5.5",
    code: process.env.LECTURA_CODE_MODEL ?? "gpt-5.1-codex-max",
    fallback: (process.env.LECTURA_FALLBACK_MODELS ?? "gpt-5.1,gpt-5").split(",").map((s) => s.trim()).filter(Boolean),
    tts: process.env.LECTURA_TTS_MODEL ?? "gpt-4o-mini-tts",
    transcribe: "whisper-1", // only whisper-1 returns word-level timestamps
  },
  elevenlabs: {
    apiKey: process.env.ELEVENLABS_API_KEY ?? "",
    model: process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2",
  },
  renderConcurrency: Number(process.env.LECTURA_RENDER_CONCURRENCY ?? 2),
  codegenConcurrency: Number(process.env.LECTURA_CODEGEN_CONCURRENCY ?? 4),
  maxRepairs: Number(process.env.LECTURA_MAX_REPAIRS ?? 2),
  visualQA: !/^(0|false|off|no)$/i.test(process.env.LECTURA_VISUAL_QA?.trim() ?? ""),
  maxQAFixes: Number(process.env.LECTURA_MAX_QA_FIXES || 1) >= 1 ? 1 : 0,
  maxUploadMB: 25,
};

export function hasOpenAIKey() {
  return Boolean(process.env.OPENAI_API_KEY);
}
