"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { LENGTHS, LEVELS, QUALITIES, SCENE_EDIT_LIMIT, STAGES, THEMES, TONES, type Job, type SceneAction, type SceneRevision, type SceneState, type StageState } from "@/lib/types";

const fileUrl = (id: string, p: string) => `/api/jobs/${id}/files/${p}`;

function fmtSec(ms?: number) {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}

function StageDot({ s }: { s: StageState["status"] }) {
  const cls =
    s === "done"
      ? "bg-teal"
      : s === "running"
        ? "bg-nebula pulse-dot"
        : s === "failed"
          ? "bg-red-400"
          : s === "skipped"
            ? "bg-white/20"
            : "border border-white/25 bg-transparent";
  return <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${cls}`} />;
}

const SCENE_BADGE: Record<SceneState["status"], string> = {
  pending: "text-faint border-line",
  writing: "text-[#9db6ff] border-nebula/40",
  rendering: "text-[#9db6ff] border-nebula/40",
  repairing: "text-amber-200 border-amber-300/40",
  done: "text-teal border-teal/40",
  fallback: "text-amber-200 border-amber-300/40",
  failed: "text-red-300 border-red-400/40",
};

function QABadge({ qa, index }: { qa: NonNullable<SceneState["qa"]>; index: number }) {
  const details = qa.review?.issues.map(({ kind, frame, description }) =>
    `Frame ${frame} · ${kind.replaceAll("_", " ")} · ${description}`,
  ) ?? [];
  if (qa.error) details.push(qa.error);
  const tooltipId = `scene-${index}-qa`;

  return (
    <div className="group">
      <span
        className={`chip !px-1.5 !py-0.5 !text-[0.7rem] ${qa.status === "issues" ? "!border-amber-300/40 !text-amber-200" : "!border-teal/40 !text-teal"}`}
        tabIndex={details.length ? 0 : undefined}
        aria-describedby={details.length ? tooltipId : undefined}
      >
        QA {qa.status}
      </span>
      {details.length > 0 && (
        <div id={tooltipId} role="tooltip" className="absolute right-0 top-full z-10 hidden w-80 max-w-full rounded-xl border border-line bg-[#0e1220] p-3 text-xs text-ink shadow-lg group-hover:block group-focus-within:block">
          <ul className="space-y-1.5">
            {details.map((detail, i) => <li key={i}>{detail}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

const REVISION_STATUS: Record<SceneRevision["status"], string> = {
  queued: "Preparing revision…",
  voicing: "Recording narration…",
  timing: "Timing narration…",
  writing: "Writing scene…",
  rendering: "Rendering scene…",
  restoring: "Restoring version…",
  assembling: "Rebuilding video and captions…",
  failed: "Revision failed",
};

type Revise = (action: SceneAction) => Promise<void>;

function SceneEditor({ scene, revise, disabled }: { scene: SceneState; revise: Revise; disabled: boolean }) {
  const [instruction, setInstruction] = useState("");
  const [narration, setNarration] = useState(scene.narration);
  const [error, setError] = useState<string>();
  const field = "w-full rounded-xl border border-line bg-[#05060a] px-3 py-2 text-sm text-ink placeholder:text-faint focus-visible:outline-2 focus-visible:outline-nebula";
  const button = "pill pill-light !px-4 !py-2 !text-xs disabled:opacity-40";

  async function submit(action: SceneAction) {
    setError(undefined);
    try {
      await revise(action);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={button} onClick={() => void submit({ action: "regenerate" })}>Regenerate</button>
        {scene.versions && scene.versions.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-muted">
            Scene version
            <select
              className="chip bg-[#05060a]"
              value={scene.version}
              onChange={(event) => void submit({ action: "revert", version: Number(event.target.value) })}
            >
              {scene.versions.map((version) => <option value={version} key={version}>Version {version}</option>)}
            </select>
          </label>
        )}
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (instruction.trim()) void submit({ action: "instruct", instruction });
      }}>
        <label className="min-w-48 flex-1 space-y-1 text-xs text-muted">
          <span>Instructions</span>
          <input className={field} value={instruction} onChange={(event) => setInstruction(event.target.value)} maxLength={SCENE_EDIT_LIMIT} placeholder="Make the arrows orange" />
        </label>
        <button className={button} disabled={!instruction.trim()}>Apply instructions</button>
      </form>
      <form className="space-y-2" onSubmit={(event) => {
        event.preventDefault();
        if (narration.trim() && narration.trim() !== scene.narration) void submit({ action: "narration", narration });
      }}>
        <label className="block space-y-1 text-xs text-muted">
          <span>Narration</span>
          <textarea className={field} rows={3} value={narration} onChange={(event) => setNarration(event.target.value)} maxLength={SCENE_EDIT_LIMIT} />
        </label>
        <button className={button} disabled={!narration.trim() || narration.trim() === scene.narration}>Update narration</button>
      </form>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </fieldset>
  );
}

function SceneCard({ job, scene, revise, disabled, onCancel }: { job: Job; scene: SceneState; revise: Revise; disabled: boolean; onCancel: () => void }) {
  const [showCode, setShowCode] = useState(false);
  const revision = job.revision?.sceneIndex === scene.index ? job.revision : undefined;
  return (
    <div className="card !rounded-[24px]">
      <div className="grid md:grid-cols-[260px_1fr]">
        <div className="paper relative m-3 aspect-video self-start overflow-hidden rounded-[18px] border border-line md:mr-0">
          {scene.video ? (
            <video src={fileUrl(job.id, scene.video)} className="absolute inset-0 h-full w-full object-cover" muted loop playsInline autoPlay preload="metadata" />
          ) : (
            <div className={`absolute inset-0 ${["writing", "rendering", "repairing"].includes(scene.status) ? "shimmer" : ""}`} />
          )}
          <span className="tc absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 !text-ink/80">S{String(scene.index + 1).padStart(2, "0")}</span>
        </div>
        <div className="space-y-2.5 p-5">
          <div className="relative flex flex-wrap items-center gap-2">
            <h4 className="mr-auto text-[1.05rem] text-ink">{scene.heading}</h4>
            {scene.audioSec ? <span className="text-xs text-faint">{scene.audioSec.toFixed(1)}s</span> : null}
            {scene.attempts > 1 && <span className="rounded-md border border-amber-300/30 px-1.5 py-0.5 text-[0.7rem] text-amber-200">{scene.attempts - 1}× repaired</span>}
            <span className={`rounded-md border px-1.5 py-0.5 text-[0.7rem] ${SCENE_BADGE[scene.status]}`}>{scene.status}</span>
            {scene.qa && <QABadge qa={scene.qa} index={scene.index} />}
          </div>
          {revision && (
            <p role="status" className={`text-sm ${revision.error ? "text-red-300" : "text-[#9db6ff]"}`}>
              {REVISION_STATUS[revision.status]}{revision.error && ` · ${revision.error}`}
              {revision.status !== "failed" && (
                <button type="button" className="ml-3 text-xs text-muted underline-offset-2 hover:text-ink hover:underline" onClick={onCancel}>
                  Cancel
                </button>
              )}
            </p>
          )}
          {job.status !== "done" && <p className="text-[0.93rem] leading-relaxed text-ink/80">{scene.narration}</p>}
          <p className="text-[0.82rem] leading-relaxed text-faint">
            <span className="text-muted">Visual: </span>
            {scene.visual}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {scene.code && (
              <button className="chip !py-1 !text-[0.78rem]" data-active={showCode} onClick={() => setShowCode(!showCode)}>
                {showCode ? "Hide" : "View"} Codex-written Manim
              </button>
            )}
            {scene.audio && (
              <audio controls src={fileUrl(job.id, scene.audio)} className="h-8 max-w-[260px] opacity-80" preload="none" />
            )}
          </div>
          {showCode && scene.code && (
            <pre className="max-h-[420px] overflow-auto rounded-2xl border border-line bg-[#05060a] p-4 font-[family-name:var(--font-code)] text-[0.76rem] leading-relaxed text-ink/85">
              {scene.code}
            </pre>
          )}
          {scene.lastError && scene.status !== "done" && (
            <details className="text-xs text-faint">
              <summary className="cursor-pointer text-amber-200/80">Last render error</summary>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-line p-3 font-[family-name:var(--font-code)]">{scene.lastError}</pre>
            </details>
          )}
          {job.status === "done" && <SceneEditor scene={scene} revise={revise} disabled={disabled} />}
        </div>
      </div>
    </div>
  );
}

export function JobView() {
  const { id } = useParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [missing, setMissing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const res = await fetch(`/api/jobs/${id}`, { cache: "no-store" });
        if (res.status === 404) return alive && setMissing(true);
        const j = (await res.json()) as Job;
        if (!alive) return;
        setJob(j);
        const busy = j.status === "running" || j.status === "queued" || (j.revision && j.revision.status !== "failed");
        timer = setTimeout(load, busy ? 1000 : 5000);
      } catch {
        if (alive) timer = setTimeout(load, 3000);
      }
    };
    load();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [id, refresh]);

  async function revise(index: number, action: SceneAction) {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/jobs/${id}/scenes/${index + 1}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      if (res.status === 204) return;
      const result = (await res.json()) as { revision?: SceneRevision; error?: string };
      if (!res.ok) throw new Error(result.error ?? "Could not start the scene revision.");
      if (result.revision) setJob((current) => current && { ...current, revision: result.revision });
    } finally {
      setSubmitting(false);
      setRefresh((count) => count + 1);
    }
  }

  const [controlError, setControlError] = useState<string>();
  async function control(action: "cancel" | "resume") {
    setSubmitting(true);
    setControlError(undefined);
    try {
      const res = await fetch(`/api/jobs/${id}/${action}`, { method: "POST" });
      if (!res.ok) setControlError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Could not ${action} this job.`);
    } finally {
      setSubmitting(false);
      setRefresh((count) => count + 1);
    }
  }

  const usage = useMemo(() => {
    const by = new Map<string, { calls: number; input: number; output: number; ms: number }>();
    for (const u of job?.usage ?? []) {
      const e = by.get(u.model) ?? { calls: 0, input: 0, output: 0, ms: 0 };
      e.calls++;
      e.input += u.inputTokens;
      e.output += u.outputTokens;
      e.ms += u.ms;
      by.set(u.model, e);
    }
    return [...by.entries()];
  }, [job?.usage]);

  if (missing) {
    return (
      <div className="card p-14 text-center">
        <p className="text-muted">This video doesn&apos;t exist.</p>
        <Link href="/" className="pill pill-light mt-6">
          Back to studio
        </Link>
      </div>
    );
  }
  if (!job) return <div className="card shimmer aspect-[16/7]" />;

  const title = job.storyboard?.title ?? (job.input.prompt || job.input.files.map((f) => f.name).join(", "));
  const stages = STAGES.filter((s) => job.stages[s.id]);
  const active = stages.find((s) => job.stages[s.id].status === "running");
  const revising = Boolean(job.revision && job.revision.status !== "failed");
  const doneCount = stages.filter((s) => ["done", "skipped"].includes(job.stages[s.id].status)).length;
  const stopped = job.status === "failed" || job.status === "interrupted" || job.status === "cancelled";
  const elapsed = (job.status === "done" || stopped ? job.updatedAt : now) - job.createdAt;
  const chips = [
    LENGTHS.find((l) => l.seconds === job.options.lengthSec)?.label,
    LEVELS.find((l) => l.id === job.options.level)?.label,
    THEMES.find((t) => t.id === job.options.theme)?.label,
    QUALITIES.find((q) => q.id === job.options.quality)?.label,
    `${job.options.voiceProvider === "elevenlabs" ? "ElevenLabs" : "OpenAI"} · ${TONES.find((t) => t.id === job.options.tone)?.label}`,
    job.options.language,
  ].filter(Boolean);

  return (
    <div className="space-y-8">
      {/* header */}
      <div className="space-y-4 px-2 pt-6">
        <Link href="/" className="text-sm text-muted hover:text-ink">
          ← Studio
        </Link>
        <h1 className="font-[family-name:var(--font-display)] text-[2.2rem] leading-tight tracking-[-0.025em] sm:text-[3rem]">{title}</h1>
        {job.storyboard?.logline && <p className="max-w-3xl text-[1.08rem] text-muted">{job.storyboard.logline}</p>}
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => (
            <span key={c} className="chip">
              {c}
            </span>
          ))}
        </div>
      </div>

      {/* player + pipeline */}
      <section className="card grid lg:grid-cols-[1.6fr_1fr]">
        <div className="relative p-4 sm:p-6">
          <div className="relative aspect-video overflow-hidden rounded-[22px] border border-line bg-[#05060a]">
            {job.status === "done" && job.output ? (
              <video
                key={job.output.video}
                controls
                playsInline
                className="h-full w-full"
                poster={job.output.poster ? fileUrl(job.id, job.output.poster) : undefined}
                src={fileUrl(job.id, job.output.video)}
                crossOrigin="anonymous"
              >
                {job.output.captions && <track kind="captions" src={fileUrl(job.id, job.output.captions)} srcLang="en" label="Captions" default />}
              </video>
            ) : (
              <>
                <div className="paper paper-fade absolute inset-0" />
                <div className="viewfinder absolute inset-4" />
                {!stopped && (
                  <svg viewBox="0 0 640 360" className="absolute inset-0 h-full w-full opacity-60" aria-hidden preserveAspectRatio="xMidYMid slice">
                    <path d="M40 300 C 180 300, 220 90, 330 150 S 520 260, 600 70" fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} className="draw-loop" />
                  </svg>
                )}
                <div className="relative flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  {stopped ? (
                    <>
                      <div className="eyebrow">
                        {doneCount} of {stages.length} stages finished
                      </div>
                      <div className="font-[family-name:var(--font-display)] text-2xl">
                        {job.status === "cancelled" ? "Cancelled" : job.status === "interrupted" ? "Interrupted" : "Something went wrong"}
                      </div>
                      <p className={`max-w-md text-sm ${job.status === "failed" ? "text-red-200/90" : "text-muted"}`}>
                        {job.status === "cancelled" ? "You stopped this video." : job.error} Resume picks up where it stopped and reuses every finished scene.
                      </p>
                      <button type="button" className="pill pill-light mt-2 text-sm disabled:opacity-40" disabled={submitting} onClick={() => void control("resume")}>
                        Resume
                      </button>
                      {controlError && <p role="alert" className="text-xs text-red-300">{controlError}</p>}
                    </>
                  ) : (
                    <>
                      <div className="eyebrow">
                        Step {Math.min(doneCount + 1, stages.length)} of {stages.length}
                      </div>
                      <div className="font-[family-name:var(--font-display)] text-[2rem] tracking-tight">{active?.label ?? "Queued"}</div>
                      <div className="text-sm text-muted">{active ? job.stages[active.id].detail ?? active.engine : "Starting…"}</div>
                      <div className="mt-3 h-1 w-64 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-gradient-to-r from-nebula to-teal transition-all duration-700" style={{ width: `${(doneCount / stages.length) * 100}%` }} />
                      </div>
                      {job.status === "running" && (
                        <button type="button" className="pill pill-dark mt-3 !px-4 !py-1.5 text-xs disabled:opacity-40" disabled={submitting} onClick={() => void control("cancel")}>
                          Cancel
                        </button>
                      )}
                      {controlError && <p role="alert" className="text-xs text-red-300">{controlError}</p>}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          {job.status === "done" && job.output && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a className="pill pill-light text-sm" href={`${fileUrl(job.id, job.output.video)}?download`}>
                Download MP4
              </a>
              {job.output.srt && (
                <a className="pill pill-dark text-sm" href={`${fileUrl(job.id, job.output.srt)}?download`}>
                  Captions (.srt)
                </a>
              )}
              <span className="ml-auto text-sm text-faint">
                {job.output.durationSec.toFixed(1)}s video · made in {fmtSec(elapsed)}
              </span>
            </div>
          )}
        </div>

        <div className="border-t border-line p-6 sm:p-8 lg:border-l lg:border-t-0">
          <div className="mb-5 flex items-center justify-between">
            <div className="eyebrow">Pipeline</div>
            <div className="font-[family-name:var(--font-code)] text-xs text-faint">{fmtSec(elapsed)}</div>
          </div>
          <ol className="space-y-4">
            {stages.map((s) => {
              const st = job.stages[s.id];
              const dur = st.startedAt ? (st.endedAt ?? now) - st.startedAt : 0;
              return (
                <li key={s.id} className="flex gap-3">
                  <StageDot s={st.status} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={st.status === "pending" ? "text-ink/45" : "text-ink"}>{s.label}</span>
                      <span className="font-[family-name:var(--font-code)] text-[0.7rem] text-faint">{dur > 500 ? fmtSec(dur) : ""}</span>
                    </div>
                    <div className="truncate text-[0.8rem] text-faint">{st.detail ?? s.engine}</div>
                  </div>
                </li>
              );
            })}
          </ol>

          {usage.length > 0 && (
            <div className="mt-8 border-t border-line pt-5">
              <div className="eyebrow mb-3">OpenAI usage</div>
              <table className="w-full text-left text-[0.78rem]">
                <thead className="text-faint">
                  <tr>
                    <th className="pb-2 font-normal">Model</th>
                    <th className="pb-2 text-right font-normal">Calls</th>
                    <th className="pb-2 text-right font-normal">Tokens in/out</th>
                  </tr>
                </thead>
                <tbody className="font-[family-name:var(--font-code)] text-ink/80">
                  {usage.map(([model, u]) => (
                    <tr key={model} className="border-t border-line/60">
                      <td className="py-1.5 pr-2">{model}</td>
                      <td className="py-1.5 text-right">{u.calls}</td>
                      <td className="py-1.5 text-right">{u.input || u.output ? `${(u.input / 1000).toFixed(1)}k / ${(u.output / 1000).toFixed(1)}k` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* digest */}
      {job.digest && (
        <details className="card px-6 py-5 sm:px-8">
          <summary className="cursor-pointer text-ink">
            What Lectura read from your notes <span className="ml-2 text-sm text-faint">({job.input.files.length} file(s), GPT vision)</span>
          </summary>
          <pre className="mt-4 max-h-[420px] overflow-auto whitespace-pre-wrap font-[family-name:var(--font-body)] text-[0.92rem] leading-relaxed text-ink/80">{job.digest}</pre>
        </details>
      )}

      {/* scenes */}
      {job.scenes.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-end justify-between px-2">
            <h2 className="font-[family-name:var(--font-display)] text-[1.7rem] tracking-[-0.02em]">Storyboard</h2>
            <span className="text-sm text-faint">{job.scenes.length} scenes</span>
          </div>
          {job.scenes.map((s) => (
            <SceneCard key={`${s.index}-${s.version ?? 1}`} job={job} scene={s} revise={(action) => revise(s.index, action)} disabled={submitting || revising} onCancel={() => void control("cancel")} />
          ))}
        </section>
      )}

      {/* logs */}
      <details className="card px-6 py-5 sm:px-8">
        <summary className="cursor-pointer text-ink">Run log</summary>
        <div className="mt-4 max-h-[360px] space-y-1 overflow-auto font-[family-name:var(--font-code)] text-[0.75rem]">
          {job.logs.map((l, i) => (
            <div key={i} className={l.level === "error" ? "text-red-300" : l.level === "warn" ? "text-amber-200/90" : "text-ink/65"}>
              <span className="text-faint">{new Date(l.t).toLocaleTimeString()}</span> {l.stage ? <span className="text-faint">[{l.stage}]</span> : null} {l.msg}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
