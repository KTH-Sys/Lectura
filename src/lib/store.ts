import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config";
import type { Job, JobSummary, LogLine, StageId, StageState } from "./types";

export const jobDir = (id: string) => path.join(config.dataDir, id);
const jobFile = (id: string) => path.join(jobDir(id), "job.json");

const ID_RE = /^[a-z0-9-]{6,40}$/;
export const isValidId = (id: string) => ID_RE.test(id);

export async function readJob(id: string): Promise<Job | null> {
  if (!isValidId(id)) return null;
  try {
    return JSON.parse(await fs.readFile(jobFile(id), "utf8")) as Job;
  } catch {
    return null;
  }
}

// Serialize writes per job so concurrent scene updates never clobber each other.
const chains = new Map<string, Promise<void>>();

export async function writeJob(job: Job) {
  job.updatedAt = Date.now();
  const snapshot = JSON.stringify(job, null, 2);
  const prev = chains.get(job.id) ?? Promise.resolve();
  const next = prev.then(async () => {
    const tmp = `${jobFile(job.id)}.${process.pid}.tmp`;
    await fs.writeFile(tmp, snapshot);
    await fs.rename(tmp, jobFile(job.id));
  });
  chains.set(job.id, next.catch(() => {}));
  return next;
}

export async function listJobs(): Promise<JobSummary[]> {
  let ids: string[] = [];
  try {
    ids = await fs.readdir(config.dataDir);
  } catch {
    return [];
  }
  const jobs = await Promise.all(ids.filter(isValidId).map(readJob));
  return jobs
    .filter((j): j is Job => Boolean(j))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((j) => ({
      id: j.id,
      createdAt: j.createdAt,
      status: j.status,
      options: j.options,
      title: j.storyboard?.title ?? (j.input.prompt || j.input.files.map((f) => f.name).join(", ") || "Untitled"),
      poster: j.output?.poster,
      durationSec: j.output?.durationSec,
    }));
}

/** Mutable handle the pipeline uses to report progress. */
export class JobContext {
  /** `signal` aborts when the user cancels the job; long-running work checks it. */
  constructor(public job: Job, public signal?: AbortSignal) {}

  /** Throws if the job was cancelled. Call between units of work. */
  checkpoint() {
    this.signal?.throwIfAborted();
  }

  get dir() {
    return jobDir(this.job.id);
  }
  p(...parts: string[]) {
    return path.join(this.dir, ...parts);
  }

  save() {
    return writeJob(this.job);
  }

  log(msg: string, stage?: StageId, level: LogLine["level"] = "info") {
    this.job.logs.push({ t: Date.now(), stage, level, msg });
    if (this.job.logs.length > 400) this.job.logs.splice(0, this.job.logs.length - 400);
    const tag = stage ? `[${this.job.id}:${stage}]` : `[${this.job.id}]`;
    (level === "error" ? console.error : console.log)(tag, msg);
    void this.save();
  }

  stage(id: StageId, patch: Partial<StageState>) {
    const s = this.job.stages[id];
    if (patch.status === "running" && !s.startedAt) patch.startedAt = Date.now();
    if (patch.status && ["done", "failed", "skipped"].includes(patch.status)) patch.endedAt = Date.now();
    Object.assign(s, patch);
    void this.save();
  }
}
