<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Lectura project notes

- Pipeline stages live in `src/lib/pipeline.ts`; the stage list/IDs shown in the UI are `STAGES` in `src/lib/types.ts`. Add a stage in both places.
- All OpenAI calls go through `respondStructured` / `respondText` in `src/lib/openai.ts` (Responses API, model fallback, usage tracking). Don't instantiate new clients elsewhere, except `openai()` for audio endpoints.
- Job state is a JSON file per job (`src/lib/store.ts`). Mutate `ctx.job` and call `ctx.save()` / `ctx.stage()` / `ctx.log()`; the UI polls `GET /api/jobs/[id]`.
- Manim is Manim **Community** 0.22 (Cairo), not ManimGL. Generated scenes subclass `LecturaScene` from `python/lectura_kit`. Never name an attribute `duration` on a Scene (Manim uses it internally); use `narration_length`.
- Renders: `manim render ... -o scene scene.py Main` with env `LECTURA_KIT`, `LECTURA_THEME`, `LECTURA_TIMING`. See `manimRender()`.
- UI style (`src/app/globals.css`): black canvas, `.card` (32px radius, hairline border), `.chip` and `.seg` (active = indigo ring), `.tab`, `.pill-light`/`.pill-dark`, `.field`, `.switch`, `.eyebrow`, `.tc` (mono timecode). Colors: `accent` blue for active, `teal` for done, `warn`/`bad` for problems. Motifs: `.paper` graph-paper backdrop, `.viewfinder` corners, `<Ribbon>` voice-waveform background, `<HeroScene>` live cue demo. Fonts: `--font-display` (Inter Tight), body Inter, `--font-code` JetBrains Mono. Keep generated numbers in SSR'd markup rounded, so server and client render the same styles.
- Cancellation: `JobContext.signal` aborts on cancel. Pass it to OpenAI calls (`{ signal: ctx.signal }`), `run()`/`ffmpeg()`, and call `ctx.checkpoint()` between units of work and at the top of any `catch` that would otherwise swallow an abort.
- Resume: stages must stay idempotent. Before redoing per-scene work, check the `needs*` predicates in `src/lib/resume.ts`; add a predicate (and a test in `tests/resume.test.ts`) for any new stage.
- Keep pure helpers in `src/lib/scene-utils.ts` / `src/lib/resume.ts` so they stay testable without OpenAI or Manim.
- Verify with `npx tsc --noEmit && npm run lint && npm run build && npm test` (`npm test` needs `.venv/bin/pip install -r python/requirements-dev.txt` once).
