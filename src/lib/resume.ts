// Resume rules: what work a job still needs, judged from its saved state and files on disk.
// Pure functions (the file check is injected), unit-tested in tests/resume.test.ts.
import type { Job, JobStatus, SceneState } from "./types";

/** Does a path (relative to the job dir) exist? */
export type Exists = (rel: string) => boolean;

export const RESUMABLE: readonly JobStatus[] = ["failed", "interrupted", "cancelled"];
export const isResumable = (job: Pick<Job, "status">) => RESUMABLE.includes(job.status);
export const isActive = (job: Pick<Job, "status">) => job.status === "queued" || job.status === "running";

export const needsDigest = (job: Pick<Job, "input" | "digest">) => job.input.files.length > 0 && !job.digest?.trim();
export const needsStoryboard = (job: Pick<Job, "storyboard" | "scenes">) => !job.storyboard || job.scenes.length === 0;

export const needsNarration = (scene: SceneState, exists: Exists) =>
  !(scene.audio && scene.audioSec && exists(scene.audio));

export const needsTiming = (scene: SceneState) => !scene.words?.length;

export const needsCode = (scene: SceneState) => !scene.code;

export const needsRender = (scene: SceneState, exists: Exists) =>
  !((scene.status === "done" || scene.status === "fallback") && scene.video && exists(scene.video));

export const needsReview = (scene: SceneState) => scene.status === "done" && !scene.qa;

/** Re-voicing a scene invalidates everything built on its old audio. */
export function clearAfterNarration(scene: SceneState) {
  scene.words = undefined;
  scene.code = undefined;
  scene.video = undefined;
  scene.qa = undefined;
  scene.lastError = undefined;
  scene.attempts = 0;
  scene.status = "pending";
}

const TRANSIENT: SceneState["status"][] = ["writing", "rendering", "repairing"];

/** Mark where a stopped job left off: the stage that was running fails with `why`. */
export function markStopped(job: Job, status: "interrupted" | "cancelled" | "failed", why: string) {
  job.status = status;
  job.error = why;
  for (const s of Object.values(job.stages)) {
    if (s.status === "running") Object.assign(s, { status: "failed", detail: why.slice(0, 300) });
  }
  // Nothing is in progress any more; keep code and audio so a resume can reuse them.
  for (const scene of job.scenes) {
    if (TRANSIENT.includes(scene.status)) scene.status = "pending";
  }
}

/** Reset a stopped job so the pipeline can pick it up again. Finished work is kept. */
export function prepareResume(job: Job) {
  job.status = "queued";
  job.error = undefined;
  job.revision = undefined;
  job.output = undefined;
  for (const s of Object.values(job.stages)) {
    if (s.status === "failed" || s.status === "running") Object.assign(s, { status: "pending", detail: undefined, endedAt: undefined });
  }
  for (const scene of job.scenes) {
    if (TRANSIENT.includes(scene.status)) scene.status = "pending";
  }
}
