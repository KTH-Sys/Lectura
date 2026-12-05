import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { toFile } from "openai";
import type { ResponseInputContent } from "openai/resources/responses/responses";
import { z } from "zod";
import { config } from "./config";
import { elevenSpeak } from "./elevenlabs";
import { openai, respondStructured, respondText } from "./openai";
import { ffmpeg, pool, probeDuration, run } from "./proc";
import {
  INGEST_INSTRUCTIONS,
  VISUAL_REVIEW_INSTRUCTIONS,
  editSceneInput,
  manimInput,
  manimInstructions,
  repairInput,
  storyboardInput,
  storyboardInstructions,
  ttsInstructions,
  visualFixInput,
} from "./prompts";
import { buildCues, evenWords, extractPython, toTimestamp } from "./scene-utils";
import {
  clearAfterNarration,
  isActive,
  isResumable,
  markStopped,
  needsCode,
  needsDigest,
  needsNarration,
  needsRender,
  needsReview,
  needsStoryboard,
  needsTiming,
  prepareResume,
} from "./resume";
import { JobContext, readJob, writeJob } from "./store";
import { QUALITIES, TONES, VISUAL_ISSUE_KINDS, type Job, type SceneAction, type SceneQA, type SceneRevision, type SceneState, type StageId, type VisualReview } from "./types";

// ------------------------------------------------------------------ registry

const g = globalThis as unknown as { __lecturaRunning?: Set<string>; __lecturaAbort?: Map<string, AbortController>; __lecturaRecovered?: boolean };
const running = (g.__lecturaRunning ??= new Set());
const controllers = (g.__lecturaAbort ??= new Map());
export const isRunning = (id: string) => running.has(id);

export function startJob(id: string) {
  if (running.has(id)) return;
  running.add(id);
  const controller = new AbortController();
  controllers.set(id, controller);
  void (async () => {
    const job = await readJob(id);
    if (!job) {
      controllers.delete(id);
      return running.delete(id);
    }
    const ctx = new JobContext(job, controller.signal);
    try {
      job.status = "running";
      await ctx.save();
      await runPipeline(ctx);
      job.status = "done";
      ctx.log("Video ready");
    } catch (err) {
      if (controller.signal.aborted) {
        markStopped(job, "cancelled", "Cancelled");
        ctx.log("Cancelled. Finished work is kept; resume to continue.", undefined, "warn");
      } else {
        markStopped(job, "failed", err instanceof Error ? err.message : String(err));
        ctx.log(job.error!, undefined, "error");
      }
    } finally {
      await ctx.save();
      controllers.delete(id);
      running.delete(id);
    }
  })();
}

/** Stop a running job or scene revision. Child processes are killed and in-flight API calls aborted. */
export function cancelJob(id: string) {
  const controller = controllers.get(id);
  if (!controller || controller.signal.aborted) return false;
  controller.abort();
  return true;
}

/** Pick a stopped job back up. Stages and scenes that already finished are skipped. */
export async function resumeJob(id: string) {
  if (running.has(id)) return { status: 409, error: "This job is already running." } as const;
  const job = await readJob(id);
  if (!job) return { status: 404, error: "Job not found." } as const;
  if (!isResumable(job)) return { status: 409, error: `A ${job.status} job can't be resumed.` } as const;
  prepareResume(job);
  job.logs.push({ t: Date.now(), level: "info", msg: "Resuming: finished stages and scenes will be reused" });
  await writeJob(job);
  startJob(id);
  return { status: 202 } as const;
}

/** A job saved as active that this process isn't running was cut off by a restart. */
export async function markIfInterrupted(job: Job) {
  // The grace period covers the moment between a job being saved and its runner starting.
  if (!isActive(job) || isRunning(job.id) || Date.now() - job.updatedAt < 10_000) return false;
  markStopped(job, "interrupted", "The server stopped while this video was being made.");
  await writeJob(job);
  return true;
}

/** Once per server process, on the first API hit: flag every job a restart left hanging. */
export async function recoverInterruptedJobs() {
  if (g.__lecturaRecovered) return;
  g.__lecturaRecovered = true;
  let ids: string[] = [];
  try {
    ids = await fs.readdir(config.dataDir);
  } catch {
    return;
  }
  for (const id of ids) {
    const job = await readJob(id);
    if (job && (await markIfInterrupted(job))) console.log(`[${id}] marked interrupted after restart`);
  }
}

async function stage<T>(ctx: JobContext, id: StageId, fn: () => Promise<T>): Promise<T> {
  ctx.checkpoint();
  ctx.stage(id, { status: "running" });
  try {
    const r = await fn();
    ctx.checkpoint();
    ctx.stage(id, { status: "done" });
    return r;
  } catch (err) {
    const detail = ctx.signal?.aborted ? "Cancelled" : err instanceof Error ? err.message.slice(0, 300) : String(err);
    ctx.stage(id, { status: "failed", detail });
    throw err;
  }
}

async function runPipeline(ctx: JobContext) {
  const { job } = ctx;
  await fs.mkdir(ctx.p("scenes"), { recursive: true });
  await fs.mkdir(ctx.p("output"), { recursive: true });

  // Every stage skips work a previous (interrupted or cancelled) run already finished.

  // 1. Read uploaded notes with GPT vision / native PDF input.
  if (!job.input.files.length) ctx.stage("ingest", { status: "skipped", detail: "Prompt only" });
  else if (needsDigest(job)) await stage(ctx, "ingest", () => ingest(ctx));

  // 2. Storyboard with Structured Outputs.
  if (needsStoryboard(job)) await stage(ctx, "storyboard", () => storyboard(ctx));

  // 3 + 4. Narration and word timings.
  await stage(ctx, "narration", () => narrate(ctx));
  if (job.options.voiceProvider === "elevenlabs") ctx.stage("timing", { status: "done", detail: "From ElevenLabs alignment" });
  else await stage(ctx, "timing", () => timing(ctx));

  // 5 + 6. Codex writes Manim per scene, renders, self-repairs.
  await stage(ctx, "animate", () => writeAllScenes(ctx));
  await stage(ctx, "render", () => renderAllScenes(ctx));

  // 7. Review rendered scenes with vision and try one layout fix when needed.
  if (config.visualQA) await stage(ctx, "visual_qa", () => reviewAllScenes(ctx));
  else ctx.stage("visual_qa", { status: "skipped", detail: "Disabled by LECTURA_VISUAL_QA" });

  // 8. Assemble.
  await stage(ctx, "assemble", async () => {
    job.output = await assemble(ctx);
  });
}

// ------------------------------------------------------------------ 1. ingest

async function toModelImage(ctx: JobContext, abs: string, type: string): Promise<{ data: Buffer; mime: string }> {
  if (/image\/(png|jpe?g|webp|gif)/.test(type)) return { data: await fs.readFile(abs), mime: type };
  // HEIC and other formats: convert to JPEG (sips on macOS, else ffmpeg).
  const out = `${abs}.jpg`;
  const sips = await run("sips", ["-s", "format", "jpeg", abs, "--out", out]);
  if (sips.code !== 0) await ffmpeg(["-i", abs, out]);
  ctx.log(`Converted ${path.basename(abs)} to JPEG for vision input`, "ingest");
  return { data: await fs.readFile(out), mime: "image/jpeg" };
}

async function ingest(ctx: JobContext) {
  const content: ResponseInputContent[] = [
    { type: "input_text", text: ctx.job.input.prompt ? `Focus requested by the learner: ${ctx.job.input.prompt}` : "Transcribe these lecture notes." },
  ];
  for (const f of ctx.job.input.files) {
    const abs = ctx.p(f.path);
    if (f.type === "application/pdf") {
      const b64 = (await fs.readFile(abs)).toString("base64");
      content.push({ type: "input_file", filename: f.name, file_data: `data:application/pdf;base64,${b64}` });
    } else if (f.type.startsWith("image/")) {
      const img = await toModelImage(ctx, abs, f.type);
      content.push({ type: "input_image", detail: "high", image_url: `data:${img.mime};base64,${img.data.toString("base64")}` });
    } else if (f.type.startsWith("text/") || /\.(md|txt)$/i.test(f.name)) {
      content.push({ type: "input_text", text: `File ${f.name}:\n${await fs.readFile(abs, "utf8")}` });
    }
  }
  ctx.log(`Reading ${ctx.job.input.files.length} file(s) with GPT vision`, "ingest");
  const { text } = await respondText({
    ctx,
    purpose: "ingest",
    model: "reasoning",
    effort: "low",
    instructions: INGEST_INSTRUCTIONS,
    input: [{ role: "user", content }],
  });
  if (!text.trim()) throw new Error("Could not read any content from the uploaded files");
  ctx.job.digest = text;
  ctx.stage("ingest", { detail: `${text.split(/\s+/).length} words extracted` });
}

// ------------------------------------------------------------------ 2. storyboard

const StoryboardSchema = z.object({
  title: z.string().describe("Video title, ≤ 7 words"),
  logline: z.string().describe("One sentence: what the viewer will understand"),
  scenes: z.array(
    z.object({
      heading: z.string(),
      narration: z.string(),
      visual: z.string(),
      keyPoints: z.array(z.string()),
    }),
  ),
});

async function storyboard(ctx: JobContext) {
  const { job } = ctx;
  ctx.log("Directing the storyboard", "storyboard");
  const sb = await respondStructured({
    ctx,
    purpose: "storyboard",
    model: "reasoning",
    effort: "medium",
    instructions: storyboardInstructions(job.options),
    input: storyboardInput(job.input.prompt, job.digest),
    schema: StoryboardSchema,
    schemaName: "storyboard",
  });
  if (!sb.scenes.length) throw new Error("Storyboard came back empty");
  job.storyboard = sb;
  job.scenes = sb.scenes.map((s, index): SceneState => ({ index, ...s, attempts: 0, status: "pending" }));
  ctx.stage("storyboard", { detail: `${sb.scenes.length} scenes · "${sb.title}"` });
}

// ------------------------------------------------------------------ 3. narration

const sceneDir = (ctx: JobContext, i: number) => ctx.p("scenes", `s${String(i + 1).padStart(2, "0")}`);
const rel = (ctx: JobContext, abs: string) => path.relative(ctx.dir, abs);

export async function startSceneRevision(id: string, index: number, action: SceneAction) {
  const conflict = { status: 409, error: "This job is already running." } as const;
  if (isRunning(id)) return conflict;
  running.add(id);
  const controller = new AbortController();
  controllers.set(id, controller);
  let accepted = false;
  try {
    const job = await readJob(id);
    if (!job) return { status: 404, error: "Job not found." } as const;
    if (job.status === "queued" || job.status === "running") return conflict;
    if (job.status !== "done" || !job.output) return { status: 409, error: "Only finished jobs can be revised." } as const;
    const scene = job.scenes.find((item) => item.index === index);
    if (!scene) return { status: 404, error: "Scene not found." } as const;
    if (action.action === "revert" && !(scene.versions ?? [scene.version ?? 1]).includes(action.version)) {
      return { status: 404, error: "Scene version not found." } as const;
    }
    if (action.action === "revert" && action.version === (scene.version ?? 1)) return { status: 204 } as const;

    const ctx = new JobContext(job, controller.signal);
    const revision: SceneRevision = { sceneIndex: index, status: "queued" };
    job.revision = revision;
    await ctx.save();
    accepted = true;
    void reviseScene(ctx, scene, action)
      .catch((err) => console.error(`[${id}] Could not save scene revision status`, err))
      .finally(() => {
        controllers.delete(id);
        running.delete(id);
      });
    return { status: 202, revision } as const;
  } finally {
    if (!accepted) {
      controllers.delete(id);
      running.delete(id);
    }
  }
}

async function saveSceneVersion(ctx: JobContext, scene: SceneState, dir: string, version: number) {
  const video = path.join(dir, "scene.mp4");
  const audio = path.join(dir, "voice.wav");
  const source = ctx.p(scene.video!);
  if (source.startsWith(dir + path.sep)) await fs.rename(source, video);
  else await fs.copyFile(source, video);
  if (ctx.p(scene.audio!) !== audio) await fs.copyFile(ctx.p(scene.audio!), audio);
  const code = scene.code ? HEADER + "\n" + scene.code + "\n" : await fs.readFile(config.fallbackScene, "utf8");
  await fs.writeFile(path.join(dir, "scene.py"), code);
  await fs.writeFile(path.join(dir, "timing.json"), JSON.stringify({ duration: scene.audioSec, words: scene.words ?? [] }));
  const snapshot: SceneState = { ...scene, version, versions: undefined, video: rel(ctx, video), audio: rel(ctx, audio) };
  await fs.writeFile(path.join(dir, "scene.json"), JSON.stringify(snapshot, null, 2));
  return snapshot;
}

async function reviseScene(ctx: JobContext, previous: SceneState, request: SceneAction) {
  const { job } = ctx;
  const { scenes, storyboard, output } = job;
  const root = sceneDir(ctx, previous.index);
  const tag = `Scene ${previous.index + 1}`;
  const versions = previous.versions ?? [1];
  let draftDir: string | undefined;
  let outputDir: string | undefined;
  const progress = async (status: SceneRevision["status"]) => {
    job.revision = { sceneIndex: previous.index, status };
    await ctx.save();
  };

  try {
    ctx.log(`${tag}: preparing ${request.action} revision`);
    let next: SceneState;
    if (request.action === "revert") {
      await progress("restoring");
      const file = path.join(root, `v${request.version}`, "scene.json");
      next = JSON.parse(await fs.readFile(file, "utf8")) as SceneState;
      next.versions = versions;
    } else {
      if (!previous.versions) {
        const original = path.join(root, "v1");
        await fs.mkdir(original, { recursive: true });
        await saveSceneVersion(ctx, previous, original, 1);
      }

      // Interrupted revisions may have left a directory before publication.
      const occupied = (await fs.readdir(root)).map((name) => Number(/^v(\d+)$/.exec(name)?.[1] ?? 0));
      const version = Math.max(...versions, ...occupied) + 1;
      const dir = path.join(root, `v${version}`);
      await fs.mkdir(dir);
      draftDir = dir;

      const draft: SceneState = { ...previous, qa: undefined, code: undefined, lastError: undefined, attempts: 0 };
      if (request.action === "narration") {
        draft.narration = request.narration;
        draft.words = undefined;
        await progress("voicing");
        await narrateScene(ctx, draft, dir);
        await progress("timing");
        await timeScene(ctx, draft);
      }

      await progress("writing");
      let edit: string | undefined;
      if (request.action === "instruct") {
        const code = previous.status === "fallback"
          ? await fs.readFile(config.fallbackScene, "utf8")
          : previous.code ?? await fs.readFile(path.join(root, "scene.py"), "utf8");
        edit = editSceneInput(code, request);
      } else if (request.action === "narration" && previous.status === "done" && previous.code) {
        edit = editSceneInput(previous.code, request);
      }
      await writeScene(ctx, draft, edit);
      await progress("rendering");
      await renderScene(ctx, draft, dir);
      next = await saveSceneVersion(ctx, draft, dir, version);
      next.versions = [...versions, version];
    }

    await progress("assembling");
    outputDir = await fs.mkdtemp(ctx.p("output", "revision-"));
    const revisedScenes = scenes.map((scene) => scene === previous ? next : scene);
    const revisedOutput = await assemble(ctx, { scenes: revisedScenes, outputDir });
    job.scenes = revisedScenes;
    if (storyboard) {
      job.storyboard = {
        ...storyboard,
        scenes: storyboard.scenes.map((scene, i) => i === previous.index ? { ...scene, narration: next.narration } : scene),
      };
    }
    job.output = revisedOutput;
    job.revision = undefined;
    await ctx.save();
  } catch (err) {
    job.scenes = scenes;
    job.storyboard = storyboard;
    job.output = output;
    const error = ctx.signal?.aborted ? "Cancelled" : (err instanceof Error ? err.message : String(err)).slice(0, 600);
    job.revision = { sceneIndex: previous.index, status: "failed", error };
    for (const dir of [draftDir, outputDir]) {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    ctx.log(`${tag}: ${error}`, undefined, "warn");
    await ctx.save();
  }
}

async function narrateScene(ctx: JobContext, scene: SceneState, dir = sceneDir(ctx, scene.index)) {
  const { job } = ctx;
  const tone = TONES.find((t) => t.id === job.options.tone) ?? TONES[0];
  await fs.mkdir(dir, { recursive: true });
  const wav = path.join(dir, "voice.wav");
  if (job.options.voiceProvider === "elevenlabs") {
    const { audio, words } = await elevenSpeak(scene.narration, job.options.voice, ctx.signal);
    const mp3 = path.join(dir, "voice.mp3");
    await fs.writeFile(mp3, audio);
    await ffmpeg(["-i", mp3, "-ac", "1", "-ar", "24000", wav]);
    scene.words = words;
  } else {
    const res = await openai().audio.speech.create({
      model: config.models.tts,
      voice: job.options.voice,
      input: scene.narration,
      instructions: ttsInstructions(tone.instructions, job.options.language),
      response_format: "pcm", // 24 kHz 16-bit mono: exact durations, no header quirks
    }, { signal: ctx.signal });
    const pcm = path.join(dir, "voice.pcm");
    await fs.writeFile(pcm, Buffer.from(await res.arrayBuffer()));
    await ffmpeg(["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", pcm, wav]);
    job.usage.push({ model: config.models.tts, purpose: `narration s${scene.index + 1}`, inputTokens: 0, outputTokens: 0, ms: 0 });
  }
  scene.audio = rel(ctx, wav);
  scene.audioSec = await probeDuration(wav);
}

async function narrate(ctx: JobContext) {
  const { job } = ctx;
  const todo = job.scenes.filter((scene) => needsNarration(scene, (p) => existsSync(ctx.p(p))));
  let done = job.scenes.length - todo.length;
  await pool(todo, 4, async (scene) => {
    ctx.checkpoint();
    clearAfterNarration(scene);
    await narrateScene(ctx, scene);
    ctx.stage("narration", { detail: `${++done}/${job.scenes.length} scenes voiced` });
  });
  const total = job.scenes.reduce((a, s) => a + (s.audioSec ?? 0), 0);
  ctx.log(`Narration ready: ${total.toFixed(1)}s across ${job.scenes.length} scenes`, "narration");
}

// ------------------------------------------------------------------ 4. timing

async function timeScene(ctx: JobContext, scene: SceneState) {
  const { job } = ctx;
  if (job.options.voiceProvider === "openai") {
    try {
      const started = Date.now();
      const tr = await openai().audio.transcriptions.create({
        file: await toFile(await fs.readFile(ctx.p(scene.audio!)), "voice.wav"),
        model: config.models.transcribe,
        response_format: "verbose_json",
        timestamp_granularities: ["word"],
      }, { signal: ctx.signal });
      job.usage.push({ model: config.models.transcribe, purpose: `timing s${scene.index + 1}`, inputTokens: 0, outputTokens: 0, ms: Date.now() - started });
      scene.words = (tr.words ?? []).map((w) => ({ word: w.word, start: w.start, end: w.end }));
    } catch (err) {
      ctx.checkpoint();
      ctx.log(`Whisper timing failed for scene ${scene.index + 1}, pacing evenly: ${String(err).slice(0, 160)}`, "timing", "warn");
    }
  }
  if (!scene.words?.length) scene.words = evenWords(scene.narration, scene.audioSec ?? 5);
}

async function timing(ctx: JobContext) {
  const { job } = ctx;
  await pool(job.scenes.filter(needsTiming), 4, (scene) => {
    ctx.checkpoint();
    return timeScene(ctx, scene);
  });
  ctx.stage("timing", { detail: `${job.scenes.reduce((a, s) => a + (s.words?.length ?? 0), 0)} words aligned` });
}

// ------------------------------------------------------------------ 5. write Manim (Codex)

let latexCache: boolean | null = null;
async function hasLatex() {
  if (latexCache === null) latexCache = (await run("latex", ["--version"])).code === 0;
  return latexCache;
}

const HEADER = `# Generated by Lectura. Rendered with Manim Community.
import os, sys
sys.path.insert(0, os.environ["LECTURA_KIT"])
from manim import *
from lectura_kit import *
`;

async function codexInstructions(ctx: JobContext) {
  return manimInstructions({ latex: await hasLatex(), theme: ctx.job.options.theme });
}

async function writeScene(ctx: JobContext, scene: SceneState, edit?: string) {
  scene.status = "writing";
  void ctx.save();
  const brief = manimInput({
    storyboard: ctx.job.storyboard!,
    scene,
    index: scene.index,
    audioSec: scene.audioSec ?? 6,
    words: scene.words,
  });
  const { text, model } = await respondText({
    ctx,
    purpose: `manim s${scene.index + 1}`,
    model: "code",
    effort: "medium",
    instructions: await codexInstructions(ctx),
    input: edit ? [{ role: "user", content: brief }, { role: "user", content: edit }] : brief,
  });
  scene.code = extractPython(text);
  ctx.log(`Scene ${scene.index + 1} written by ${model} (${scene.code.split("\n").length} lines)`, "animate");
}

async function writeAllScenes(ctx: JobContext) {
  const todo = ctx.job.scenes.filter(needsCode);
  let done = ctx.job.scenes.length - todo.length;
  await pool(todo, config.codegenConcurrency, async (scene) => {
    ctx.checkpoint();
    try {
      await writeScene(ctx, scene);
    } catch (err) {
      ctx.checkpoint();
      scene.lastError = String(err).slice(0, 500);
      ctx.log(`Scene ${scene.index + 1} codegen failed: ${scene.lastError}`, "animate", "warn");
    }
    scene.status = "pending";
    ctx.stage("animate", { detail: `${++done}/${ctx.job.scenes.length} scenes written` });
  });
}

// ------------------------------------------------------------------ 6. render + self-repair

async function findMp4(dir: string): Promise<string | null> {
  if (!existsSync(dir)) return null;
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name === "scene.mp4" && !entry.parentPath.includes("partial_movie_files")) {
      return path.join(entry.parentPath, entry.name);
    }
  }
  return null;
}

async function manimRender(ctx: JobContext, scene: SceneState, file: string, extraEnv: Record<string, string> = {}, dir = sceneDir(ctx, scene.index)) {
  const q = QUALITIES.find((x) => x.id === ctx.job.options.quality) ?? QUALITIES[1];
  const media = path.join(dir, "media");
  await fs.rm(media, { recursive: true, force: true });
  await fs.writeFile(
    path.join(dir, "timing.json"),
    JSON.stringify({ duration: scene.audioSec ?? 5, words: scene.words ?? [] }),
  );
  const r = await run(
    config.manim,
    [
      "render", "--disable_caching", "--format", "mp4", "--progress_bar", "none",
      "-r", `${q.width},${q.height}`, "--frame_rate", String(q.fps),
      "--media_dir", media, "-o", "scene", file, "Main",
    ],
    {
      cwd: dir,
      timeoutMs: 12 * 60_000,
      signal: ctx.signal,
      env: {
        LECTURA_KIT: config.kitDir,
        LECTURA_THEME: ctx.job.options.theme,
        LECTURA_TIMING: path.join(dir, "timing.json"),
        PYTHONUNBUFFERED: "1",
        ...extraEnv,
      },
    },
  );
  const mp4 = r.code === 0 ? await findMp4(media) : null;
  if (!mp4) {
    const err = `${r.stderr}\n${r.stdout}`.split("\n").filter((l) => l.trim()).slice(-80).join("\n");
    return { ok: false as const, error: err || `manim exited with code ${r.code}` };
  }
  return { ok: true as const, mp4 };
}

async function renderScene(ctx: JobContext, scene: SceneState, revisionDir?: string) {
  const dir = revisionDir ?? sceneDir(ctx, scene.index);
  const file = path.join(dir, "scene.py");
  const tag = `Scene ${scene.index + 1}`;

  for (let attempt = 0; scene.code && attempt <= config.maxRepairs; attempt++) {
    scene.attempts = attempt + 1;
    scene.status = attempt === 0 ? "rendering" : "repairing";
    void ctx.save();
    await fs.writeFile(file, HEADER + "\n" + scene.code + "\n");
    const r = await manimRender(ctx, scene, file, {}, dir);
    if (r.ok) {
      scene.video = rel(ctx, r.mp4);
      scene.status = "done";
      scene.lastError = undefined;
      ctx.log(`${tag} rendered${attempt ? ` after ${attempt} Codex repair(s)` : ""}`, "render");
      return;
    }
    ctx.checkpoint();
    scene.lastError = r.error.slice(-1500);
    if (attempt === config.maxRepairs) break;
    ctx.log(`${tag} failed to render; asking Codex to repair (${attempt + 1}/${config.maxRepairs})`, "render", "warn");
    try {
      const { text } = await respondText({
        ctx,
        purpose: `repair s${scene.index + 1}`,
        model: "code",
        effort: "medium",
        instructions: await codexInstructions(ctx),
        input: [
          { role: "user", content: manimInput({ storyboard: ctx.job.storyboard!, scene, index: scene.index, audioSec: scene.audioSec ?? 6, words: scene.words }) },
          { role: "user", content: repairInput(scene.code, r.error) },
        ],
      });
      scene.code = extractPython(text);
    } catch (err) {
      ctx.checkpoint();
      ctx.log(`${tag} repair call failed: ${String(err).slice(0, 200)}`, "render", "warn");
      break;
    }
  }

  if (revisionDir) throw new Error(`${tag} revision could not render. ${scene.lastError?.slice(-400) ?? "No generated code."}`);

  // Deterministic fallback so the video always completes.
  ctx.log(`${tag}: using fallback layout`, "render", "warn");
  const spec = path.join(dir, "fallback.json");
  await fs.writeFile(spec, JSON.stringify({ heading: scene.heading, points: scene.keyPoints }));
  const r = await manimRender(ctx, scene, config.fallbackScene, { LECTURA_FALLBACK: spec });
  if (!r.ok) {
    scene.status = "failed";
    throw new Error(`${tag} could not render even the fallback: ${r.error.slice(-400)}`);
  }
  scene.video = rel(ctx, r.mp4);
  scene.status = "fallback";
}

export async function renderAllScenes(ctx: JobContext) {
  const todo = ctx.job.scenes.filter((scene) => needsRender(scene, (p) => existsSync(ctx.p(p))));
  let done = ctx.job.scenes.length - todo.length;
  await pool(todo, config.renderConcurrency, async (scene) => {
    ctx.checkpoint();
    await renderScene(ctx, scene);
    ctx.stage("render", { detail: `${++done}/${ctx.job.scenes.length} scenes rendered` });
  });
  const fb = ctx.job.scenes.filter((s) => s.status === "fallback").length;
  const repaired = ctx.job.scenes.filter((s) => s.attempts > 1 && s.status === "done").length;
  ctx.stage("render", { detail: `${ctx.job.scenes.length} rendered · ${repaired} self-repaired${fb ? ` · ${fb} fallback` : ""}` });
}

// ------------------------------------------------------------------ 7. visual review

const QA_FRAME_PERCENTAGES = [15, 40, 70, 95];
const VisualReviewSchema = z.object({
  pass: z.boolean(),
  issues: z.array(z.object({
    kind: z.enum(VISUAL_ISSUE_KINDS),
    frame: z.number().int().min(1).max(QA_FRAME_PERCENTAGES.length),
    description: z.string(),
  })),
});

async function reviewRender(ctx: JobContext, scene: SceneState, video: string, framesDir: string, isFix = false) {
  const duration = await probeDuration(video);
  const fps = (QUALITIES.find((q) => q.id === ctx.job.options.quality) ?? QUALITIES[1]).fps;
  await fs.mkdir(framesDir, { recursive: true });
  const content: ResponseInputContent[] = [
    { type: "input_text", text: JSON.stringify({ heading: scene.heading, keyPoints: scene.keyPoints }) },
  ];
  for (const [i, percent] of QA_FRAME_PERCENTAGES.entries()) {
    // Seek to the frame displayed at this instant, including when 95% falls within the last frame.
    const frame = Math.floor(duration * (percent / 100) * fps);
    const time = Math.floor((frame / fps) * 1_000_000) / 1_000_000;
    const file = path.join(framesDir, `frame-${percent}.jpg`);
    await ffmpeg(["-ss", String(time), "-i", video, "-frames:v", "1", "-q:v", "2", "-update", "1", file], ctx.signal);
    const image = await fs.readFile(file);
    content.push(
      { type: "input_text", text: `Frame ${i + 1} (${percent}% of the segment)` },
      { type: "input_image", detail: "high", image_url: `data:image/jpeg;base64,${image.toString("base64")}` },
    );
  }
  return respondStructured({
    ctx,
    purpose: `${isFix ? "review layout fix" : "visual review"} s${scene.index + 1}`,
    model: "reasoning",
    effort: "low",
    instructions: VISUAL_REVIEW_INSTRUCTIONS,
    input: [{ role: "user", content }],
    schema: VisualReviewSchema,
    schemaName: "visual_review",
  });
}

function logVisualReview(ctx: JobContext, tag: string, review: VisualReview) {
  const passed = review.pass && review.issues.length === 0;
  const detail = review.issues.map(({ kind, frame, description }) => `frame ${frame} ${kind}: ${description}`).join(" | ");
  ctx.log(`${tag}: ${passed ? "passed" : detail || "review failed without issue details"}`, "visual_qa", passed ? "info" : "warn");
  return passed;
}

async function reviewScene(ctx: JobContext, scene: SceneState) {
  const tag = `Scene ${scene.index + 1}`;
  const dir = sceneDir(ctx, scene.index);
  const qaDir = path.join(dir, "qa");
  const qa: SceneQA = { status: "issues" };
  try {
    qa.review = await reviewRender(ctx, scene, ctx.p(scene.video!), qaDir);
    if (qa.review.pass && qa.review.issues.length === 0) qa.status = "passed";
    scene.qa = qa;
    logVisualReview(ctx, `${tag} review`, qa.review);
    if (qa.status === "passed" || !config.maxQAFixes || !scene.code) return;

    ctx.log(`${tag}: asking Codex for a layout fix`, "visual_qa");
    const { text } = await respondText({
      ctx,
      purpose: `layout fix s${scene.index + 1}`,
      model: "code",
      effort: "medium",
      instructions: await codexInstructions(ctx),
      input: [
        { role: "user", content: manimInput({ storyboard: ctx.job.storyboard!, scene, index: scene.index, audioSec: scene.audioSec ?? 6, words: scene.words }) },
        { role: "user", content: visualFixInput(scene.code, qa.review.issues) },
      ],
    });
    const code = extractPython(text);
    const fixDir = path.join(qaDir, "fix");
    const file = path.join(fixDir, "scene.py");
    await fs.mkdir(fixDir, { recursive: true });
    await fs.writeFile(file, HEADER + "\n" + code + "\n");
    const render = await manimRender(ctx, scene, file, {}, fixDir);
    if (!render.ok) throw new Error(`Layout fix failed to render: ${render.error.slice(-400)}`);

    qa.fixReview = await reviewRender(ctx, scene, render.mp4, fixDir, true);
    if (!logVisualReview(ctx, `${tag} layout fix review`, qa.fixReview)) {
      ctx.log(`${tag}: kept the original render after the layout fix failed review`, "visual_qa", "warn");
      return;
    }
    await fs.rename(file, path.join(dir, "scene.py"));
    scene.code = code;
    scene.video = rel(ctx, render.mp4);
    qa.status = "fixed";
    ctx.log(`${tag}: accepted the layout fix`, "visual_qa");
  } catch (err) {
    ctx.checkpoint();
    qa.error = String(err).slice(0, 500);
    scene.qa = qa;
    ctx.log(`${tag}: kept the original render. ${qa.error}`, "visual_qa", "warn");
  }
}

async function reviewAllScenes(ctx: JobContext) {
  const scenes = ctx.job.scenes.filter((scene) => scene.status === "done");
  const todo = scenes.filter(needsReview);
  let done = scenes.length - todo.length;
  await pool(todo, config.renderConcurrency, async (scene) => {
    ctx.checkpoint();
    await reviewScene(ctx, scene);
    ctx.stage("visual_qa", { detail: `${++done}/${scenes.length} scenes reviewed` });
  });
  const counts = { passed: 0, fixed: 0, issues: 0 };
  for (const scene of scenes) if (scene.qa) counts[scene.qa.status]++;
  ctx.stage("visual_qa", {
    detail: scenes.length ? `${counts.passed} passed · ${counts.fixed} fixed · ${counts.issues} with issues` : "No eligible renders",
  });
}

// ------------------------------------------------------------------ 8. assemble

export async function assemble(ctx: JobContext, revision?: { scenes: SceneState[]; outputDir: string }): Promise<NonNullable<Job["output"]>> {
  const { job } = ctx;
  const scenes = revision?.scenes ?? job.scenes;
  const outputDir = revision?.outputDir ?? ctx.p("output");
  const q = QUALITIES.find((x) => x.id === job.options.quality) ?? QUALITIES[1];
  const segs: string[] = [];
  const offsets: number[] = [];
  let t = 0;

  for (const scene of scenes) {
    const video = ctx.p(scene.video!);
    const audio = ctx.p(scene.audio!);
    const vSec = await probeDuration(video);
    const aSec = scene.audioSec ?? (await probeDuration(audio));
    // Hold at least until the voice ends; trim long silent tails.
    const target = Math.min(Math.max(vSec, aSec + 0.3), aSec + 1.2);
    const seg = revision
      ? path.join(outputDir, `segment-${scene.index + 1}.mp4`)
      : path.join(sceneDir(ctx, scene.index), "segment.mp4");
    await ffmpeg([
      "-i", video, "-i", audio,
      "-filter_complex",
      `[0:v]fps=${q.fps},scale=${q.width}:${q.height}:flags=lanczos,format=yuv420p,tpad=stop_mode=clone:stop_duration=10[v];` +
        `[1:a]aresample=48000,aformat=channel_layouts=stereo,apad[a]`,
      "-map", "[v]", "-map", "[a]", "-t", target.toFixed(3),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-r", String(q.fps),
      "-c:a", "aac", "-b:a", "192k", seg,
    ], ctx.signal);
    offsets.push(t);
    t += await probeDuration(seg);
    segs.push(seg);
    if (!revision) ctx.stage("assemble", { detail: `Muxed ${segs.length}/${scenes.length} segments` });
  }

  const list = path.join(outputDir, "concat.txt");
  await fs.writeFile(list, segs.map((s) => `file '${s.replace(/'/g, "'\\''")}'`).join("\n"));
  const final = path.join(outputDir, "lectura.mp4");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", final], ctx.signal);
  const duration = await probeDuration(final);

  const poster = path.join(outputDir, "poster.jpg");
  // A frame from inside scene 2 usually shows a real diagram rather than a title.
  const posterAt = offsets.length > 2 ? (offsets[1] + offsets[2]) * 0.5 + (offsets[2] - offsets[1]) * 0.3 : duration * 0.5;
  await ffmpeg(["-ss", Math.min(posterAt, duration - 0.1).toFixed(2), "-i", final, "-frames:v", "1", "-q:v", "3", poster]).catch(() => {});

  const output: NonNullable<Job["output"]> = { video: rel(ctx, final), poster: existsSync(poster) ? rel(ctx, poster) : undefined, durationSec: duration };

  if (job.options.captions) {
    const cues = buildCues(scenes, offsets);
    const vtt = "WEBVTT\n\n" + cues.map((c) => `${toTimestamp(c.start, ".")} --> ${toTimestamp(c.end, ".")}\n${c.text}\n`).join("\n");
    const srt = cues.map((c, i) => `${i + 1}\n${toTimestamp(c.start, ",")} --> ${toTimestamp(c.end, ",")}\n${c.text}\n`).join("\n");
    const vttFile = path.join(outputDir, "captions.vtt");
    const srtFile = path.join(outputDir, "captions.srt");
    await fs.writeFile(vttFile, vtt);
    await fs.writeFile(srtFile, srt);
    output.captions = rel(ctx, vttFile);
    output.srt = rel(ctx, srtFile);
  }
  if (revision) await Promise.all([...segs, list].map((file) => fs.unlink(file)));
  else ctx.stage("assemble", { detail: `${duration.toFixed(1)}s · ${q.label}` });
  return output;
}
