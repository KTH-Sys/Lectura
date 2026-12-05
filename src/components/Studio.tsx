"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Ribbon } from "./Ribbon";
import {
  DEFAULT_OPTIONS,
  LANGUAGES,
  LENGTHS,
  LEVELS,
  OPENAI_VOICES,
  QUALITIES,
  THEMES,
  TONES,
  type JobOptions,
} from "@/lib/types";

export interface SystemInfo {
  openai: boolean;
  models: { reasoning: string; code: string; tts: string; transcribe: string };
  elevenlabs: { enabled: boolean; voices: { id: string; name: string; description?: string }[]; error?: string };
  manim: string | null;
  ffmpeg: boolean;
  latex: boolean;
}

const EXAMPLES = [
  "Explain HashMaps in 30 seconds",
  "Why does binary search run in O(log n)?",
  "How does TCP's three-way handshake work?",
  "Dijkstra's algorithm on a small city map",
  "What is a Fourier transform, intuitively?",
];

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 border-b border-line py-5 last:border-b-0 sm:grid-cols-[108px_1fr] sm:items-start">
      <div className="pt-2">
        <div className="eyebrow">{label}</div>
        {hint && <div className="mt-1 text-[0.75rem] text-faint">{hint}</div>}
      </div>
      <div className="min-w-0 space-y-2.5">{children}</div>
    </div>
  );
}

export function Studio({ system }: { system: SystemInfo | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<"prompt" | "notes">("prompt");
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [opts, setOpts] = useState<JobOptions>(DEFAULT_OPTIONS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const set = <K extends keyof JobOptions>(k: K, v: JobOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  const elevenVoices = system?.elevenlabs.voices ?? [];
  const switchProvider = (p: JobOptions["voiceProvider"]) =>
    setOpts((o) => ({ ...o, voiceProvider: p, voice: p === "elevenlabs" ? (elevenVoices[0]?.id ?? "") : "marin" }));

  function addFiles(list: FileList | File[]) {
    const next = [...files, ...Array.from(list)].slice(0, 10);
    setFiles(next);
    if (next.length) setMode("notes");
  }

  async function submit() {
    setError(null);
    if (mode === "prompt" && !prompt.trim()) return setError("Describe what to explain.");
    if (mode === "notes" && !files.length) return setError("Upload at least one PDF or photo of your notes.");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("prompt", prompt.trim());
      fd.set("options", JSON.stringify(opts));
      if (mode === "notes") files.forEach((f) => fd.append("files", f));
      const res = await fetch("/api/jobs", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not start");
      router.push(`/v/${data.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const ready = system ? system.openai && Boolean(system.manim) && system.ffmpeg : true;

  return (
    <section id="studio" className="card grid scroll-mt-24 lg:grid-cols-[1.1fr_1fr]">
      {/* ---------------------------------------------------------- input */}
      <div className="relative flex flex-col gap-7 p-7 sm:p-11">
        <div>
          <div className="eyebrow mb-4">Studio</div>
          <h2 className="font-[family-name:var(--font-display)] text-[2.1rem] leading-[1.05] tracking-[-0.03em] sm:text-[2.6rem]">
            What should we teach?
          </h2>
          <p className="mt-3 max-w-md text-[1.02rem] leading-relaxed text-muted">
            Type a topic, or hand over your lecture notes: PDFs, slides, or photos of handwriting.
          </p>
        </div>

        <div className="flex gap-6 border-b border-line" role="tablist">
          {(["prompt", "notes"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} className="tab" data-active={mode === m} onClick={() => setMode(m)}>
              {m === "prompt" ? "Text prompt" : "Lecture notes"}
              {m === "notes" && files.length > 0 && <span className="tc ml-2">{files.length}</span>}
            </button>
          ))}
        </div>

        {mode === "prompt" ? (
          <div className="space-y-4">
            <textarea
              className="field min-h-[160px] resize-none text-[1.05rem] leading-relaxed"
              placeholder="Explain HashMaps in 30 seconds"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
              }}
            />
            <div>
              <div className="tc mb-2.5">Try one</div>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((ex) => (
                  <button key={ex} className="chip !text-[0.8rem]" data-active={prompt === ex} onClick={() => setPrompt(ex)}>
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                addFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInput.current?.click()}
              className={`paper relative flex cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-[14px] border px-6 py-11 text-center transition-colors ${
                dragging ? "border-accent/70" : "border-line-strong hover:border-white/30"
              }`}
            >
              <div className="viewfinder absolute inset-3" />
              <svg viewBox="0 0 24 24" className={`h-7 w-7 ${dragging ? "text-accent" : "text-muted"}`} fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="text-ink/90">Drop PDFs or photos of notes</div>
              <div className="tc">PDF · PNG · JPG · HEIC · up to 10 files, 25 MB each</div>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept="application/pdf,image/*,.heic,.md,.txt"
                className="hidden"
                onChange={(e) => e.target.files && addFiles(e.target.files)}
              />
            </div>
            {files.length > 0 && (
              <ul className="well divide-y divide-line">
                {files.map((f, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="tc">{String(i + 1).padStart(2, "0")}</span>
                      <span className="truncate text-ink/85">{f.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3 text-faint">
                      <span className="tc">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                      <button className="hover:text-ink" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
                        ✕
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <input
              className="field text-sm"
              placeholder="Optional focus, e.g. “only the part about eigenvectors”"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-4 pt-2">
          <button className="pill pill-light !px-6 !py-3 text-base" disabled={busy || !ready} onClick={submit}>
            {busy ? "Starting…" : "Generate video"}
            {!busy && <span className="kbd">⌘↵</span>}
          </button>
          <span className="tc">
            ≈ {Math.round(opts.lengthSec / 12)} scenes · {LENGTHS.find((l) => l.seconds === opts.lengthSec)?.label}
          </span>
        </div>
        {error && <p className="rounded-xl border border-bad/30 bg-bad/5 px-4 py-3 text-sm text-bad">{error}</p>}
        {system && !ready && (
          <p className="rounded-xl border border-warn/25 bg-warn/5 px-4 py-3 text-sm text-warn">
            {!system.openai && "Set OPENAI_API_KEY in .env.local. "}
            {!system.manim && "Manim is not installed (.venv). "}
            {!system.ffmpeg && "ffmpeg not found. "}
            See README.
          </p>
        )}
      </div>

      {/* ---------------------------------------------------------- options */}
      <div className="relative isolate overflow-hidden border-t border-line px-7 py-3 sm:px-10 lg:border-l lg:border-t-0">
        <Ribbon id="studio" strands={11} rise={0.35} className="absolute inset-x-0 -bottom-24 -z-10 h-[420px] w-full opacity-45" />
        <Row label="Length">
          <div className="seg">
            {LENGTHS.map((l) => (
              <button key={l.seconds} data-active={opts.lengthSec === l.seconds} onClick={() => set("lengthSec", l.seconds)}>
                {l.label}
              </button>
            ))}
          </div>
        </Row>

        <Row label="Audience" hint={LEVELS.find((l) => l.id === opts.level)?.hint}>
          <div className="seg">
            {LEVELS.map((l) => (
              <button key={l.id} data-active={opts.level === l.id} onClick={() => set("level", l.id)} title={l.hint}>
                {l.label}
              </button>
            ))}
          </div>
        </Row>

        <Row label="Voice">
          <div className="seg">
            <button data-active={opts.voiceProvider === "openai"} onClick={() => switchProvider("openai")}>
              OpenAI TTS
            </button>
            <button
              data-active={opts.voiceProvider === "elevenlabs"}
              onClick={() => switchProvider("elevenlabs")}
              disabled={!system?.elevenlabs.enabled || !elevenVoices.length}
              title={system && !system.elevenlabs.enabled ? "Set ELEVENLABS_API_KEY to enable" : undefined}
            >
              ElevenLabs
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <select className="field text-sm" value={opts.voice} onChange={(e) => set("voice", e.target.value)} aria-label="Voice">
              {opts.voiceProvider === "openai"
                ? OPENAI_VOICES.map((v) => (
                    <option key={v} value={v}>
                      {v[0].toUpperCase() + v.slice(1)}
                    </option>
                  ))
                : elevenVoices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
            </select>
            <select className="field text-sm" value={opts.tone} onChange={(e) => set("tone", e.target.value as JobOptions["tone"])} aria-label="Tone">
              {TONES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <select className="field text-sm" value={opts.language} onChange={(e) => set("language", e.target.value)} aria-label="Language">
            {LANGUAGES.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Row>

        <Row label="Look">
          <div className="seg">
            {THEMES.map((t) => (
              <button key={t.id} data-active={opts.theme === t.id} onClick={() => set("theme", t.id)}>
                <span className="flex gap-0.5">
                  {t.swatch.map((c) => (
                    <span key={c} className="h-2.5 w-2.5 rounded-[3px] border border-white/15" style={{ background: c }} />
                  ))}
                </span>
                {t.label}
              </button>
            ))}
          </div>
        </Row>

        <Row label="Quality">
          <div className="seg">
            {QUALITIES.map((q) => (
              <button key={q.id} data-active={opts.quality === q.id} onClick={() => set("quality", q.id)}>
                {q.label}
              </button>
            ))}
          </div>
        </Row>

        <Row label="Captions">
          <label className="flex cursor-pointer items-center justify-between gap-4 pt-1.5 text-sm">
            <span className="text-muted">Word-timed WebVTT and SRT files</span>
            <input type="checkbox" className="switch" checked={opts.captions} onChange={(e) => set("captions", e.target.checked)} />
          </label>
        </Row>
      </div>
    </section>
  );
}
