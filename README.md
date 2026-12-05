# Lectura

**A prompt or your lecture notes in, a narrated, animated explainer video out.**

Type "Explain HashMaps in 30 seconds", or upload PDFs, slides or photos of handwritten notes. Lectura reads them, writes a storyboard, voices every scene, then animates each one as real [Manim](https://www.manim.community/) code timed to the narration, and renders a 16:9 MP4 with captions.

Next.js 16 · Tailwind CSS 4 · OpenAI Responses API · Manim Community 0.22 · ffmpeg

## Demo

[![Lectura demo video](https://img.youtube.com/vi/EVgYYYgtMMQ/maxresdefault.jpg)](https://www.youtube.com/watch?v=EVgYYYgtMMQ)

▶ [Watch the demo on YouTube](https://www.youtube.com/watch?v=EVgYYYgtMMQ)

---

## Running it

### Requirements

- Node.js 20+
- Python 3.12
- ffmpeg, Cairo and Pango (for Manim)
- An OpenAI API key
- Optional: an ElevenLabs API key (alternative voices), LaTeX (lets scenes use `MathTex`)

### Install

```sh
# System libraries
brew install cairo pango pkgconf ffmpeg                          # macOS
# sudo apt install libcairo2-dev libpango1.0-dev pkg-config ffmpeg  # Debian / Ubuntu

# App
npm install

# Render environment (Manim lives in .venv; the app finds it automatically)
python3.12 -m venv .venv
.venv/bin/pip install -r python/requirements.txt
```

### Configure

```sh
cp .env.example .env.local
```

Set `OPENAI_API_KEY` in `.env.local`. Everything else is optional:

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | (required) | All OpenAI calls |
| `ELEVENLABS_API_KEY` | (none) | Enables ElevenLabs voices |
| `ELEVENLABS_MODEL` | `eleven_multilingual_v2` | ElevenLabs TTS model |
| `LECTURA_MODEL` | `gpt-5.5` | Reading notes, storyboard, visual review |
| `LECTURA_CODE_MODEL` | `gpt-5.1-codex-max` | Writing, repairing and editing Manim scenes |
| `LECTURA_FALLBACK_MODELS` | `gpt-5.1,gpt-5` | Tried in order if a model isn't available to your key |
| `LECTURA_TTS_MODEL` | `gpt-4o-mini-tts` | OpenAI narration voice |
| `LECTURA_RENDER_CONCURRENCY` | `2` | Parallel Manim renders |
| `LECTURA_CODEGEN_CONCURRENCY` | `4` | Parallel scene-writing calls |
| `LECTURA_MAX_REPAIRS` | `2` | Repair attempts per failing scene |
| `LECTURA_VISUAL_QA` | `true` | `false` skips the visual review stage |
| `LECTURA_MAX_QA_FIXES` | `1` | `0` reviews only; `1` allows one layout fix per scene |
| `LECTURA_DATA_DIR` | `data/jobs` | Where jobs and renders are stored |

### Run

```sh
npm run dev                    # http://localhost:3000
# or
npm run build && npm start
```

The studio checks for the API key, Manim and ffmpeg on load, and shows a warning if one is missing. Use **Draft 480p** while iterating: on an M-series Mac a 60-second HD video takes about 2–4 minutes, mostly code generation and rendering.

Jobs run inside the Next.js server process, so host it on a machine that can run Manim (not a serverless platform).

### Tests

```sh
.venv/bin/pip install -r python/requirements-dev.txt   # once, adds pytest
npm test                                               # both suites
npm run test:ts                                        # Vitest: tests/
npm run test:py                                        # pytest: python/tests/
```

Full check: `npx tsc --noEmit && npm run lint && npm run build && npm test`.

---

## System architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  Studio (prompt / uploads / options)     Job page (polls 1 s)   │
└───────────────┬──────────────────────────────────▲──────────────┘
                │ POST /api/jobs                   │ GET /api/jobs/:id
┌───────────────▼──────────────────────────────────┴──────────────┐
│  Next.js route handlers                                         │
│    jobs · cancel · resume · scenes/:n (revise) · files · system │
└───────────────┬─────────────────────────────────────────────────┘
                │ startJob / resumeJob / cancelJob / startSceneRevision
┌───────────────▼─────────────────────────────────────────────────┐
│  Job runner (in-process)                    JobContext          │
│    8 idempotent stages  ──────────────────▶ job.json (state)    │
│    AbortController per job                  scenes/, output/    │
└──┬──────────────┬───────────────────┬──────────────────┬────────┘
   │              │                   │                  │
   ▼              ▼                   ▼                  ▼
 OpenAI        ElevenLabs        Manim CE (Python)     ffmpeg
 Responses,    TTS with          subprocess per        mux, concat,
 TTS, Whisper  timestamps        scene + lectura_kit   frames, poster
```

### The pipeline

| # | Stage | What happens | Engine |
| --- | --- | --- | --- |
| 1 | Read sources | PDFs go in as files, photos as images (HEIC converted to JPEG). The model transcribes and organizes the notes. Skipped for text prompts. | Responses API, vision + PDF input |
| 2 | Storyboard | Structured Outputs (zod schema) return a title, logline and scenes: heading, narration, visual brief, key points. | Responses API |
| 3 | Narration | Each scene is voiced separately with the chosen voice, tone and language. | `gpt-4o-mini-tts` or ElevenLabs |
| 4 | Word timing | Every word gets a start and end time, saved as `timing.json`. Falls back to even pacing if timing fails. | `whisper-1` word timestamps, or ElevenLabs alignment |
| 5 | Write Manim | The code model writes one `Main(LecturaScene)` per scene, in parallel, from the brief and the word timings. | Code model via Responses API |
| 6 | Render + repair | Manim renders each scene. A traceback goes back to the code model for a fix (up to `LECTURA_MAX_REPAIRS`). If it still fails, a deterministic layout renders instead, so every job finishes. | Manim CE subprocess |
| 7 | Visual review | Four frames (15/40/70/95 %) go to a vision model that flags overlap, clipping, tiny text, empty frames or off-topic visuals. One layout fix is tried and kept only if it passes a second review. | Responses API, vision |
| 8 | Assemble | Per-scene audio/video mux, concat, poster frame, WebVTT and SRT captions built from the word timings. | ffmpeg |

### Design decisions

**Narration is the clock.** Scenes are voiced *before* they're animated. `python/lectura_kit` gives generated code a narration-aware scene: `self.cue("bucket three")` waits until that phrase is spoken, `hold_to(t)` waits to an absolute time, and `finish()` holds until the voice ends. Animation lands on the word that names it, and every clip matches its audio length.

**A small, fixed render kit.** Generated scenes import `lectura_kit`: theme palettes (`midnight`, `ember`, `chalk`), bundled fonts (Inter, JetBrains Mono), a safe frame area, and layout helpers (`heading`, `body`, `boxed`, `bullets`, `code_panel`, `connect`, …). A narrow API keeps generated code on-brand and rarely broken.

**Every job completes.** Failures degrade instead of aborting: repair loop → fallback layout for rendering, even pacing for timing, keep-the-original for visual review. Model calls drop down a fallback chain if a model isn't available to the key.

**Stages are idempotent.** Each stage checks saved state and files before doing work (`src/lib/resume.ts`). That powers:
- **Resume**: failed, cancelled or interrupted jobs pick up where they stopped and reuse finished scenes.
- **Restart recovery**: on the first request after a server restart, jobs left mid-run are marked *interrupted*.
- **Cancel**: one `AbortController` per job aborts in-flight API calls and kills Manim and ffmpeg.

**Revise one scene.** On a finished video, a scene can be regenerated, edited from a plain-language instruction, or re-narrated (re-voiced, re-timed, cues rewritten). Each revision is built in its own `vN/` folder and assembled into a fresh output. The job switches over only when everything succeeds, and earlier versions can be restored.

### On disk

```
data/jobs/<id>/
  job.json                   state: options, stages, scenes, logs, usage
  inputs/                    uploaded files
  scenes/s01/
    voice.wav  timing.json   narration and word timings
    scene.py   media/        generated code and its render
    qa/                      review frames (and qa/fix/ for a layout fix)
    v1/ v2/ …                saved versions after a revision
    segment.mp4              muxed scene
  output/
    lectura.mp4  poster.jpg  captions.vtt  captions.srt
```

### HTTP API

| Method | Path | |
| --- | --- | --- |
| `GET` | `/api/system` | Capabilities: key present, Manim/ffmpeg/LaTeX found, models, ElevenLabs voices |
| `GET` | `/api/jobs` | Library listing |
| `POST` | `/api/jobs` | Start a job (multipart: `prompt`, `files[]`, `options` JSON) |
| `GET` | `/api/jobs/:id` | Full job state (polled by the job page) |
| `POST` | `/api/jobs/:id/cancel` | Stop a running job or revision |
| `POST` | `/api/jobs/:id/resume` | Continue a failed, cancelled or interrupted job |
| `POST` | `/api/jobs/:id/scenes/:n` | Revise a scene: `regenerate`, `instruct`, `narration` or `revert` |
| `GET` | `/api/jobs/:id/files/*` | Serve a job's media (add `?download` to download) |

### Project layout

```
src/
  app/                    pages (/, /v/[id]) and API route handlers
  components/             Home, Studio, JobView, HeroScene, Ribbon, Nav
  lib/
    pipeline.ts           job runner, stages, render/repair, review, revisions, assembly
    prompts.ts            reader, director, TTS, Manim, repair, review and edit prompts
    openai.ts             Responses API wrappers, model fallback, usage tracking
    elevenlabs.ts         voices and TTS with alignment
    store.ts              file-backed job store and JobContext
    resume.ts             what a stopped job still needs (pure)
    scene-utils.ts        code extraction, even timing, caption cues (pure)
    proc.ts               child processes (cancellable), ffmpeg/ffprobe, concurrency pool
    config.ts, types.ts   settings, shared types and option catalogs
python/
  lectura_kit/            LecturaScene, themes, fonts, layout helpers
  fallback_scene.py       deterministic layout used when a scene can't be repaired
  tests/                  pytest suite
tests/                    Vitest suite
```
