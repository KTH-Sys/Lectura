import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config, hasOpenAIKey } from "@/lib/config";
import { hasElevenLabs } from "@/lib/elevenlabs";
import { recoverInterruptedJobs, startJob } from "@/lib/pipeline";
import { jobDir, listJobs, writeJob } from "@/lib/store";
import { DEFAULT_OPTIONS, LENGTHS, LEVELS, QUALITIES, STAGES, THEMES, TONES, type InputFile, type Job, type JobOptions } from "@/lib/types";

export async function GET() {
  await recoverInterruptedJobs();
  return Response.json({ jobs: await listJobs() });
}

const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp|gif|heic|heif)|text\/(plain|markdown))$/;

function sanitizeOptions(raw: unknown): JobOptions {
  const o = { ...DEFAULT_OPTIONS, ...(typeof raw === "object" && raw ? raw : {}) } as JobOptions;
  const pick = <T extends { id: string }>(list: readonly T[], v: string, d: string) => (list.some((x) => x.id === v) ? v : d);
  return {
    lengthSec: LENGTHS.some((l) => l.seconds === Number(o.lengthSec)) ? Number(o.lengthSec) : DEFAULT_OPTIONS.lengthSec,
    level: pick(LEVELS, o.level, DEFAULT_OPTIONS.level) as JobOptions["level"],
    theme: pick(THEMES, o.theme, DEFAULT_OPTIONS.theme) as JobOptions["theme"],
    quality: pick(QUALITIES, o.quality, DEFAULT_OPTIONS.quality) as JobOptions["quality"],
    tone: pick(TONES, o.tone, DEFAULT_OPTIONS.tone) as JobOptions["tone"],
    voiceProvider: o.voiceProvider === "elevenlabs" ? "elevenlabs" : "openai",
    voice: String(o.voice || DEFAULT_OPTIONS.voice).slice(0, 64),
    language: String(o.language || "English").slice(0, 40),
    captions: Boolean(o.captions),
  };
}

export async function POST(request: Request) {
  if (!hasOpenAIKey()) return Response.json({ error: "OPENAI_API_KEY is not set on the server. Add it to .env.local and restart." }, { status: 500 });

  const form = await request.formData();
  const prompt = String(form.get("prompt") ?? "").trim().slice(0, 4000);
  let options: JobOptions;
  try {
    options = sanitizeOptions(JSON.parse(String(form.get("options") ?? "{}")));
  } catch {
    return Response.json({ error: "Invalid options" }, { status: 400 });
  }
  if (options.voiceProvider === "elevenlabs" && !hasElevenLabs()) {
    return Response.json({ error: "ELEVENLABS_API_KEY is not set on the server." }, { status: 400 });
  }

  const uploads = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!prompt && !uploads.length) return Response.json({ error: "Add a prompt or upload notes." }, { status: 400 });
  if (uploads.length > 10) return Response.json({ error: "Up to 10 files." }, { status: 400 });

  const id = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const dir = jobDir(id);
  await fs.mkdir(path.join(dir, "inputs"), { recursive: true });

  const files: InputFile[] = [];
  for (const [i, f] of uploads.entries()) {
    const type = f.type || (/\.heic$/i.test(f.name) ? "image/heic" : /\.md$/i.test(f.name) ? "text/markdown" : "");
    if (!ALLOWED.test(type)) return Response.json({ error: `Unsupported file type: ${f.name}` }, { status: 400 });
    if (f.size > config.maxUploadMB * 1024 * 1024) return Response.json({ error: `${f.name} is over ${config.maxUploadMB} MB` }, { status: 400 });
    const safe = `${i + 1}-${f.name.replace(/[^\w.-]+/g, "_").slice(-80)}`;
    await fs.writeFile(path.join(dir, "inputs", safe), Buffer.from(await f.arrayBuffer()));
    files.push({ name: f.name, type, size: f.size, path: `inputs/${safe}` });
  }

  const now = Date.now();
  const job: Job = {
    id,
    createdAt: now,
    updatedAt: now,
    status: "queued",
    input: { prompt, files },
    options,
    stages: Object.fromEntries(STAGES.map((s) => [s.id, { status: "pending" }])) as Job["stages"],
    scenes: [],
    logs: [],
    usage: [],
  };
  await writeJob(job);
  startJob(id);
  return Response.json({ id }, { status: 201 });
}
