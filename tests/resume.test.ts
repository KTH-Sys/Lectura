import { describe, expect, it } from "vitest";
import {
  clearAfterNarration,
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
} from "../src/lib/resume";
import { DEFAULT_OPTIONS, STAGES, type Job, type SceneState } from "../src/lib/types";

const scene = (patch: Partial<SceneState> = {}): SceneState => ({
  index: 0,
  heading: "Heading",
  narration: "Some narration.",
  visual: "A diagram",
  keyPoints: [],
  attempts: 0,
  status: "pending",
  ...patch,
});

const job = (patch: Partial<Job> = {}): Job => ({
  id: "test-job-1",
  createdAt: 0,
  updatedAt: 0,
  status: "running",
  input: { prompt: "Explain binary search", files: [] },
  options: DEFAULT_OPTIONS,
  stages: Object.fromEntries(STAGES.map((s) => [s.id, { status: "pending" }])) as Job["stages"],
  scenes: [],
  logs: [],
  usage: [],
  ...patch,
});

const onDisk = (...files: string[]) => (p: string) => files.includes(p);

describe("which jobs can resume", () => {
  it("allows failed, interrupted and cancelled jobs only", () => {
    expect(["failed", "interrupted", "cancelled"].every((status) => isResumable({ status } as Job))).toBe(true);
    expect(["queued", "running", "done"].some((status) => isResumable({ status } as Job))).toBe(false);
  });
});

describe("job-level skips", () => {
  it("reads sources only when files were uploaded and nothing was read yet", () => {
    expect(needsDigest(job())).toBe(false);
    const withFile = job({ input: { prompt: "", files: [{ name: "a.pdf", type: "application/pdf", size: 1, path: "inputs/1-a.pdf" }] } });
    expect(needsDigest(withFile)).toBe(true);
    expect(needsDigest({ ...withFile, digest: "notes" })).toBe(false);
  });

  it("re-runs the storyboard only when it is missing", () => {
    expect(needsStoryboard(job())).toBe(true);
    expect(needsStoryboard(job({ storyboard: { title: "T", logline: "L", scenes: [] }, scenes: [scene()] }))).toBe(false);
  });
});

describe("scene-level skips", () => {
  it("re-voices a scene when its audio is missing from disk", () => {
    const voiced = scene({ audio: "scenes/s01/voice.wav", audioSec: 4.2 });
    expect(needsNarration(voiced, onDisk("scenes/s01/voice.wav"))).toBe(false);
    expect(needsNarration(voiced, onDisk())).toBe(true);
    expect(needsNarration(scene(), onDisk())).toBe(true);
  });

  it("times, writes and reviews only what is missing", () => {
    expect(needsTiming(scene())).toBe(true);
    expect(needsTiming(scene({ words: [{ word: "hi", start: 0, end: 0.3 }] }))).toBe(false);
    expect(needsCode(scene())).toBe(true);
    expect(needsCode(scene({ code: "class Main(LecturaScene): pass" }))).toBe(false);
    expect(needsReview(scene({ status: "done" }))).toBe(true);
    expect(needsReview(scene({ status: "done", qa: { status: "passed" } }))).toBe(false);
    expect(needsReview(scene({ status: "fallback" }))).toBe(false);
  });

  it("keeps finished renders, including fallbacks, while their video exists", () => {
    const video = "scenes/s01/media/scene.mp4";
    expect(needsRender(scene({ status: "done", video }), onDisk(video))).toBe(false);
    expect(needsRender(scene({ status: "fallback", video }), onDisk(video))).toBe(false);
    expect(needsRender(scene({ status: "done", video }), onDisk())).toBe(true);
    expect(needsRender(scene({ status: "failed", video }), onDisk(video))).toBe(true);
    expect(needsRender(scene({ status: "rendering" }), onDisk())).toBe(true);
  });

  it("drops everything built on old audio when a scene is re-voiced", () => {
    const s = scene({ words: [{ word: "a", start: 0, end: 1 }], code: "x", video: "v.mp4", qa: { status: "passed" }, status: "done", attempts: 2 });
    clearAfterNarration(s);
    expect(s).toMatchObject({ words: undefined, code: undefined, video: undefined, qa: undefined, status: "pending", attempts: 0 });
  });
});

describe("stopping and resuming", () => {
  it("fails the running stage with the reason", () => {
    const j = job();
    j.stages.storyboard = { status: "done" };
    j.stages.render = { status: "running", detail: "2/4 scenes rendered" };
    j.scenes = [scene({ status: "rendering", code: "a" }), scene({ index: 1, status: "done" })];
    markStopped(j, "cancelled", "Cancelled");
    expect(j.status).toBe("cancelled");
    expect(j.scenes.map((s) => s.status)).toEqual(["pending", "done"]);
    expect(j.scenes[0].code).toBe("a");
    expect(j.stages.render).toMatchObject({ status: "failed", detail: "Cancelled" });
    expect(j.stages.storyboard.status).toBe("done");
  });

  it("resets only unfinished work", () => {
    const j = job({
      status: "interrupted",
      error: "Interrupted",
      scenes: [
        scene({ index: 0, status: "done", code: "a", video: "s01.mp4" }),
        scene({ index: 1, status: "rendering", code: "b" }),
        scene({ index: 2, status: "writing" }),
      ],
    });
    j.stages.narration = { status: "done", detail: "3/3 scenes voiced" };
    j.stages.render = { status: "failed", detail: "Interrupted", endedAt: 5 };

    prepareResume(j);

    expect(j.status).toBe("queued");
    expect(j.error).toBeUndefined();
    expect(j.stages.narration).toEqual({ status: "done", detail: "3/3 scenes voiced" });
    expect(j.stages.render).toMatchObject({ status: "pending", detail: undefined, endedAt: undefined });
    expect(j.scenes.map((s) => s.status)).toEqual(["done", "pending", "pending"]);
    expect(j.scenes[1].code).toBe("b"); // written code is reused, only the render is redone
    expect(needsRender(j.scenes[0], onDisk("s01.mp4"))).toBe(false);
  });
});
