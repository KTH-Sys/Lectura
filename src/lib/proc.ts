import { spawn } from "node:child_process";
import { config } from "./config";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    if (opts.signal?.aborted) return resolve({ code: -1, stdout: "", stderr: "[lectura] cancelled" });
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const cap = (s: string, chunk: Buffer) => (s + chunk.toString()).slice(-200_000);
    child.stdout.on("data", (c) => (stdout = cap(stdout, c)));
    child.stderr.on("data", (c) => (stderr = cap(stderr, c)));
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          stderr += `\n[lectura] killed after ${opts.timeoutMs}ms timeout`;
          child.kill("SIGKILL");
        }, opts.timeoutMs)
      : null;
    // Cancel: SIGTERM first so manim/ffmpeg can clean up, SIGKILL if it lingers.
    const onAbort = () => {
      stderr += "\n[lectura] cancelled";
      child.kill("SIGTERM");
      setTimeout(() => child.exitCode === null && child.kill("SIGKILL"), 3000).unref();
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const done = () => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    };
    child.on("error", (err) => {
      done();
      resolve({ code: -1, stdout, stderr: stderr + String(err) });
    });
    child.on("close", (code) => {
      done();
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export async function ffmpeg(args: string[], signal?: AbortSignal) {
  const r = await run(config.ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], { signal });
  signal?.throwIfAborted();
  if (r.code !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-1500)}`);
}

export async function probeDuration(file: string): Promise<number> {
  const r = await run(config.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const d = parseFloat(r.stdout.trim());
  if (!Number.isFinite(d)) throw new Error(`ffprobe could not read duration of ${file}`);
  return d;
}

/** Run async tasks with a concurrency limit, preserving result order. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
