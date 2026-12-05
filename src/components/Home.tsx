"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { STAGES, THEMES, type JobSummary, type StageId } from "@/lib/types";
import { HeroScene } from "./HeroScene";
import { Ribbon } from "./Ribbon";
import { Studio, type SystemInfo } from "./Studio";

function useJSON<T>(url: string, intervalMs?: number) {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(url, { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => alive && setData(d))
        .catch(() => {});
    load();
    const t = intervalMs ? setInterval(load, intervalMs) : undefined;
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
  }, [url, intervalMs]);
  return data;
}

const display = "font-[family-name:var(--font-display)]";
const mono = "font-[family-name:var(--font-code)]";

function modelFor(id: StageId, models?: SystemInfo["models"]) {
  if (!models) return "";
  if (id === "ingest" || id === "storyboard" || id === "visual_qa") return models.reasoning;
  if (id === "animate" || id === "render") return models.code;
  if (id === "narration") return models.tts;
  if (id === "timing") return models.transcribe;
  return "ffmpeg";
}

export function Home() {
  const system = useJSON<SystemInfo>("/api/system");
  const jobs = useJSON<{ jobs: JobSummary[] }>("/api/jobs", 8000);

  return (
    <div className="space-y-24">
      {/* ------------------------------------------------------------ hero */}
      <section className="relative isolate grid items-center gap-12 pt-10 lg:grid-cols-[1fr_1.08fr] lg:pt-16">
        <div className="absolute left-1/2 top-[-140px] -z-10 h-[calc(100%+360px)] w-screen -translate-x-1/2 overflow-hidden">
          <Ribbon id="hero" start={1.24} rise={1.02} className="absolute inset-0 h-full w-full opacity-90" />
        </div>
        <div>
          <div className="eyebrow mb-6 flex items-center gap-3">
            <span className="tc !text-[0.7rem] !text-teal">00:00</span>
            <span className="h-px w-8 bg-line-strong" />
            Prompt or notes in, video out
          </div>
          <h1 className={`${display} text-balance text-[2.9rem] leading-[1.02] tracking-[-0.04em] sm:text-[4rem] lg:text-[3.6rem] xl:text-[4.1rem]`}>
            Your notes, <span className="text-muted">explained</span> on screen, in minutes.
          </h1>
          <p className="mt-7 max-w-xl text-[1.1rem] leading-relaxed text-muted">
            Type a topic or drop in PDFs, slides and photos of handwriting. Lectura writes a storyboard, voices it, then animates every scene as
            real Manim code that moves on the word that names it.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link href="#studio" className="pill pill-light !px-5 !py-3">
              Make a video <span aria-hidden>↓</span>
            </Link>
            <Link href="#how" className="pill pill-dark !px-5 !py-3">
              How it works
            </Link>
          </div>
        </div>
        <HeroScene />
      </section>

      <Studio system={system} />

      {/* ------------------------------------------------------------ how */}
      <section id="how" className="scroll-mt-24 space-y-12">
        <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
          <div>
            <div className="eyebrow mb-4">How it works</div>
            <h2 className={`${display} max-w-xl text-[2.2rem] leading-[1.08] tracking-[-0.03em] sm:text-[2.9rem]`}>
              Eight stages from rough notes to a narrated video
            </h2>
          </div>
          <p className="max-w-lg text-[1.02rem] leading-relaxed text-muted lg:justify-self-end">
            Each stage saves its work as it goes, so a job can be cancelled, resumed after a restart, or revised one scene at a time.
          </p>
        </div>

        <ol className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4 xl:grid-cols-8">
          {STAGES.map((s, i) => (
            <li key={s.id} className="relative border-t border-line-strong pt-6">
              <span className={`absolute -top-[4px] left-0 h-[7px] w-[7px] rounded-[2px] ${s.openai ? "bg-accent" : "bg-ink/60"}`} />
              <div className="tc">{String(i + 1).padStart(2, "0")}</div>
              <div className="mt-3 text-[1rem] leading-snug text-ink">{s.label}</div>
              <div className="mt-1.5 text-[0.8rem] leading-snug text-muted">{s.engine}</div>
              <div className={`${mono} mt-3 truncate text-[0.68rem] text-faint`}>{modelFor(s.id, system?.models) || (s.openai ? "OpenAI" : "local")}</div>
            </li>
          ))}
        </ol>

        <div className="grid gap-4 lg:grid-cols-2">
          <Feature
            index="A"
            title="Every scene is a real program"
            body="A code model writes each scene against Lectura's small Manim kit. If the render throws, the traceback goes back for a fix, and a deterministic layout catches the rare scene that still fails."
            visual={<CodeVisual model={system?.models.code} />}
          />
          <Feature
            index="B"
            title="Narration is the clock"
            body="Each scene is voiced first and every word gets a timestamp. The animation waits on cues, so a diagram moves on the exact word that names it."
            visual={<WaveVisual />}
          />
          <Feature
            index="C"
            title="It looks at its own output"
            body="Four frames from every render go to a vision model that flags overlap, clipped or tiny text, and empty frames. One layout fix is tried and kept only if it passes a second look."
            visual={<QAVisual />}
          />
          <Feature
            index="D"
            title="Change one scene, not the video"
            body="Regenerate a scene, describe an edit in plain words, or rewrite its narration. Every version is kept for one-click revert, and only that scene is rebuilt."
            visual={<VersionsVisual />}
          />
        </div>
      </section>

      {/* ------------------------------------------------------------ library */}
      <section id="library" className="scroll-mt-24 space-y-8">
        <div className="flex items-end justify-between gap-4 border-b border-line pb-5">
          <div>
            <div className="eyebrow mb-3">Library</div>
            <h2 className={`${display} text-[2rem] tracking-[-0.03em]`}>Recent videos</h2>
          </div>
          {jobs && jobs.jobs.length > 0 && <span className="tc">{jobs.jobs.length} total</span>}
        </div>
        {!jobs ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card shimmer aspect-video" />
            ))}
          </div>
        ) : jobs.jobs.length === 0 ? (
          <div className="card paper flex flex-col items-center gap-2 px-8 py-16 text-center">
            <div className={`${display} text-xl`}>Nothing here yet</div>
            <p className="text-muted">Your first video will show up here.</p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {jobs.jobs.map((j) => (
              <Link key={j.id} href={`/v/${j.id}`} className="card group block p-2 transition-colors hover:border-white/20">
                <div className="relative aspect-video overflow-hidden rounded-[24px] bg-well">
                  {j.poster ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/jobs/${j.id}/files/${j.poster}`} alt="" className="h-full w-full object-cover opacity-85 transition duration-300 group-hover:scale-[1.02] group-hover:opacity-100" />
                  ) : (
                    <div className={`paper h-full w-full ${j.status === "running" || j.status === "queued" ? "shimmer" : ""}`} />
                  )}
                  <div className="viewfinder absolute inset-2.5 opacity-0 transition-opacity group-hover:opacity-100" />
                  <span className="tc absolute bottom-2.5 right-2.5 rounded-md bg-black/70 px-1.5 py-0.5 !text-ink/85">
                    {j.status === "done" ? `00:${String(Math.round(j.durationSec ?? 0)).padStart(2, "0")}` : j.status}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-3 pb-2 pt-3">
                  <div className="truncate text-[0.96rem]">{j.title}</div>
                  <span className="flex shrink-0 gap-0.5">
                    {THEMES.find((t) => t.id === j.options.theme)?.swatch.map((c) => (
                      <span key={c} className="h-2.5 w-2.5 rounded-[3px] border border-white/15" style={{ background: c }} />
                    ))}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ features */

function Feature({ index, title, body, visual }: { index: string; title: string; body: string; visual: React.ReactNode }) {
  return (
    <article className="card flex flex-col">
      <div className="paper paper-fade relative h-[260px] overflow-hidden border-b border-line">{visual}</div>
      <div className="flex flex-1 flex-col gap-3 p-7 sm:p-8">
        <div className="flex items-baseline gap-3">
          <span className="tc">{index}</span>
          <h3 className={`${display} text-[1.45rem] leading-tight tracking-[-0.02em]`}>{title}</h3>
        </div>
        <p className="max-w-lg text-[0.98rem] leading-relaxed text-muted">{body}</p>
      </div>
    </article>
  );
}

function CodeVisual({ model }: { model?: string }) {
  const lines: [string, string?][] = [
    ["class Main(LecturaScene):"],
    ["    def construct(self):"],
    ['        self.play(FadeIn(heading("Hash maps")))'],
    ['        self.cue("the hash function")', "00:02.41"],
    ['        f = boxed("h(key)", color=ACCENT)'],
    ["        self.play(GrowFromCenter(f))"],
    ['        self.cue("bucket three")', "00:05.08"],
    ["        self.play(Indicate(buckets[3]))"],
    ["        self.finish()"],
  ];
  return (
    <div className="absolute inset-x-6 top-6 sm:inset-x-10">
      <div className="well overflow-hidden !bg-[#0a0a0a]/95">
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <span className={`${mono} text-[0.7rem] text-muted`}>scene_02.py</span>
          <span className={`${mono} text-[0.66rem] text-faint`}>{model ?? "code model"}</span>
        </div>
        <pre className={`${mono} py-2 text-[0.72rem] leading-[1.7]`}>
          {lines.map(([code, tc], i) => (
            <div key={i} className={`flex items-center gap-3 pr-4 ${tc ? "bg-accent/[0.07] shadow-[inset_2px_0_0_var(--color-accent)]" : ""}`}>
              <span className="w-7 shrink-0 text-right text-faint">{i + 1}</span>
              <span className={`flex-1 whitespace-pre ${tc ? "text-ink" : "text-ink/65"}`}>{code}</span>
              {tc && <span className="text-[0.66rem] text-accent">{tc}</span>}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

function WaveVisual() {
  const bars = Array.from({ length: 72 }, (_, i) => {
    const v = Math.abs(Math.sin(i * 0.55) * 0.6 + Math.sin(i * 1.7 + 1) * 0.3 + Math.sin(i * 0.13) * 0.25);
    const gap = i % 13 === 0 || i % 13 === 1;
    // Rounded so server and client render identical styles.
    return gap ? 4 : Math.round((0.12 + v * 0.85) * 1000) / 10;
  });
  const words = [
    ["the", 12], ["hash", 18], ["function", 26], ["maps", 38], ["each", 44], ["key", 50], ["to", 56], ["bucket", 62], ["three", 72],
  ] as const;
  const cues = [
    { at: 18, label: '"hash function"', tc: "00:02.41", side: "right" },
    { at: 62, label: '"bucket three"', tc: "00:05.08", side: "left" },
  ];
  return (
    <div className="absolute inset-x-6 top-8 sm:inset-x-10">
      <div className="relative h-[118px]">
        {cues.map((c) => (
          <div key={c.at} className="absolute inset-y-0 z-10" style={{ left: `${(c.at / 76) * 100}%` }}>
            <div className="h-full w-px bg-accent" />
            <div className={`${mono} absolute whitespace-nowrap text-[0.68rem] text-accent ${c.side === "left" ? "right-2 top-4 text-right" : "-top-1 left-2"}`}>
              {c.tc} <span className="text-ink/70">{c.label}</span>
            </div>
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 flex h-[86px] items-center gap-[3px]">
          {bars.map((h, i) => (
            <span key={i} className="flex-1 rounded-full bg-ink/35" style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <div className="relative mt-3 h-5 border-t border-line">
        {words.map(([w, at]) => (
          <span key={w} className={`${mono} absolute top-1.5 -translate-x-1/2 text-[0.66rem] text-faint`} style={{ left: `${(at / 76) * 100}%` }}>
            {w}
          </span>
        ))}
      </div>
      <div className={`${mono} mt-5 text-[0.7rem] text-muted`}>
        voice.wav <span className="text-faint">→</span> timing.json <span className="text-faint">· 9 words · 0.01 s resolution</span>
      </div>
    </div>
  );
}

function QAVisual() {
  const frames = [
    { at: "15%", ok: true },
    { at: "40%", ok: true },
    { at: "70%", ok: false },
    { at: "95%", ok: true },
  ];
  return (
    <div className="absolute inset-x-6 top-8 sm:inset-x-10">
      <div className="grid grid-cols-4 gap-4">
        {frames.map((f, i) => (
          <div key={f.at} className="space-y-2">
            <div className={`relative aspect-video overflow-hidden rounded-[8px] border bg-[#0a0a0a] ${f.ok ? "border-line-strong" : "border-warn"}`}>
              <span className="absolute left-[10%] top-[14%] h-[6%] w-[40%] rounded-sm bg-ink/60" />
              <span className="absolute left-[10%] top-[24%] h-[3%] w-[12%] rounded-sm bg-accent" />
              {[0, 1, 2, 3, 4].map((k) => (
                <span key={k} className="absolute top-[48%] h-[18%] w-[11%] rounded-[2px] border border-ink/30" style={{ left: `${18 + k * 13}%`, background: k === i + 1 ? "var(--color-accent)" : "transparent" }} />
              ))}
              {!f.ok && <span className="absolute left-[30%] top-[76%] h-[3%] w-[40%] rounded-sm bg-ink/40" />}
            </div>
            <div className={`${mono} flex justify-between text-[0.64rem] ${f.ok ? "text-faint" : "text-warn"}`}>
              <span>{f.at}</span>
              <span>{f.ok ? "ok" : "too_small"}</span>
            </div>
          </div>
        ))}
      </div>
      <div className={`${mono} mt-6 space-y-1.5 text-[0.7rem]`}>
        <div className="text-warn">frame 3 · too_small · caption under the array is hard to read</div>
        <div className="text-muted">→ layout fix · re-render · second review</div>
        <div className="text-teal">✓ passed, fix accepted</div>
      </div>
    </div>
  );
}

function VersionsVisual() {
  const rows = [
    { v: "v1", what: "original render", tc: "10.0s" },
    { v: "v2", what: "“make the arrows orange”", tc: "10.0s" },
    { v: "v3", what: "new narration · re-voiced · re-timed", tc: "11.4s", current: true },
  ];
  return (
    <div className="absolute inset-x-6 top-8 space-y-2 sm:inset-x-10">
      <div className={`${mono} mb-3 text-[0.7rem] text-muted`}>scenes/s03/</div>
      {rows.map((r) => (
        <div
          key={r.v}
          className={`flex items-center gap-4 rounded-[10px] border px-4 py-3 text-[0.85rem] ${r.current ? "border-line-strong bg-raised" : "border-line bg-[#0a0a0a]/80 text-ink/60"}`}
        >
          <span className={`${mono} text-[0.72rem] ${r.current ? "text-accent" : "text-faint"}`}>{r.v}</span>
          <span className="flex-1 truncate">{r.what}</span>
          <span className="tc">{r.tc}</span>
          {r.current ? <span className="h-1.5 w-1.5 rounded-full bg-teal" /> : <span className={`${mono} text-[0.66rem] text-faint`}>revert</span>}
        </div>
      ))}
    </div>
  );
}
