// Shared types and option catalogs for Lectura (used by server and client).

export const LENGTHS = [
  { seconds: 30, label: "30s" },
  { seconds: 60, label: "1 min" },
  { seconds: 90, label: "90s" },
  { seconds: 120, label: "2 min" },
  { seconds: 180, label: "3 min" },
] as const;

export const LEVELS = [
  { id: "intro", label: "Intro", hint: "No prior knowledge" },
  { id: "student", label: "Student", hint: "Undergrad level" },
  { id: "expert", label: "Expert", hint: "Dense, precise" },
] as const;

export const THEMES = [
  { id: "midnight", label: "Midnight", swatch: ["#05060A", "#5B8CFF", "#7FE0D4"] },
  { id: "ember", label: "Ember", swatch: ["#070504", "#FF7A3D", "#FFC26B"] },
  { id: "chalk", label: "Chalk", swatch: ["#F4F1EA", "#2F5BEA", "#E0662B"] },
] as const;

export const QUALITIES = [
  { id: "draft", label: "Draft 480p", width: 854, height: 480, fps: 15 },
  { id: "hd", label: "HD 720p", width: 1280, height: 720, fps: 30 },
  { id: "fhd", label: "Full HD 1080p", width: 1920, height: 1080, fps: 30 },
] as const;

export const TONES = [
  { id: "teacher", label: "Calm teacher", instructions: "Warm, clear and unhurried, like a favourite lecturer. Slight emphasis on key terms." },
  { id: "energetic", label: "Energetic", instructions: "Upbeat and curious with lively pacing, but never shouty. Sound excited about the idea." },
  { id: "storyteller", label: "Storyteller", instructions: "Intimate documentary narrator. Measured pace, thoughtful pauses before reveals." },
] as const;

export const OPENAI_VOICES = [
  "marin", "cedar", "coral", "sage", "ash", "ballad", "alloy", "verse", "nova", "onyx", "echo", "shimmer", "fable",
] as const;

export const LANGUAGES = ["English", "Spanish", "French", "German", "Hindi", "Japanese", "Korean", "Portuguese", "Chinese", "Burmese"] as const;

export type VoiceProvider = "openai" | "elevenlabs";

export interface JobOptions {
  lengthSec: number;
  level: (typeof LEVELS)[number]["id"];
  theme: (typeof THEMES)[number]["id"];
  quality: (typeof QUALITIES)[number]["id"];
  tone: (typeof TONES)[number]["id"];
  voiceProvider: VoiceProvider;
  voice: string; // OpenAI voice name or ElevenLabs voice_id
  language: string;
  captions: boolean;
}

export const DEFAULT_OPTIONS: JobOptions = {
  lengthSec: 60,
  level: "student",
  theme: "midnight",
  quality: "hd",
  tone: "teacher",
  voiceProvider: "openai",
  voice: "marin",
  language: "English",
  captions: true,
};

export type StageId = "ingest" | "storyboard" | "narration" | "timing" | "animate" | "render" | "visual_qa" | "assemble";

export const STAGES: { id: StageId; label: string; engine: string; openai: boolean }[] = [
  { id: "ingest", label: "Read sources", engine: "Responses API · vision + PDF input", openai: true },
  { id: "storyboard", label: "Storyboard", engine: "Responses API · Structured Outputs", openai: true },
  { id: "narration", label: "Narration", engine: "gpt-4o-mini-tts / ElevenLabs", openai: true },
  { id: "timing", label: "Word timing", engine: "Whisper word timestamps", openai: true },
  { id: "animate", label: "Write Manim", engine: "Codex model via Responses API", openai: true },
  { id: "render", label: "Render + self-repair", engine: "Manim CE ⟲ Codex fixes tracebacks", openai: true },
  { id: "visual_qa", label: "Visual review", engine: "Vision review · Codex layout fixes", openai: true },
  { id: "assemble", label: "Assemble", engine: "ffmpeg · captions · poster", openai: false },
];

export type StageStatus = "pending" | "running" | "done" | "skipped" | "failed";

export interface StageState {
  status: StageStatus;
  startedAt?: number;
  endedAt?: number;
  detail?: string;
}

export interface Word {
  word: string;
  start: number;
  end: number;
}

export interface StoryScene {
  heading: string;
  narration: string;
  visual: string;
  keyPoints: string[];
}

export interface Storyboard {
  title: string;
  logline: string;
  scenes: StoryScene[];
}

export const VISUAL_ISSUE_KINDS = ["overlap", "offscreen", "too_small", "empty_frame", "off_topic"] as const;

export interface VisualReview {
  pass: boolean;
  issues: { kind: (typeof VISUAL_ISSUE_KINDS)[number]; frame: number; description: string }[];
}

export interface SceneQA {
  status: "passed" | "fixed" | "issues";
  review?: VisualReview;
  fixReview?: VisualReview;
  error?: string;
}

export type SceneAction =
  | { action: "regenerate" }
  | { action: "instruct"; instruction: string }
  | { action: "narration"; narration: string }
  | { action: "revert"; version: number };

export const SCENE_EDIT_LIMIT = 4000;

export interface SceneRevision {
  sceneIndex: number;
  status: "queued" | "voicing" | "timing" | "writing" | "rendering" | "restoring" | "assembling" | "failed";
  error?: string;
}

export interface SceneState extends StoryScene {
  index: number;
  audio?: string; // relative path inside job dir
  audioSec?: number;
  words?: Word[];
  code?: string;
  attempts: number;
  status: "pending" | "writing" | "rendering" | "repairing" | "done" | "fallback" | "failed";
  lastError?: string;
  video?: string;
  qa?: SceneQA;
  version?: number;
  versions?: number[];
}

export interface LogLine {
  t: number;
  stage?: StageId;
  level: "info" | "warn" | "error";
  msg: string;
}

export interface UsageEntry {
  model: string;
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export interface InputFile {
  name: string;
  type: string;
  size: number;
  path: string; // relative to job dir
}

/** interrupted = the server stopped mid-run; cancelled = stopped by the user. Both can be resumed, as can failed. */
export type JobStatus = "queued" | "running" | "done" | "failed" | "interrupted" | "cancelled";

export interface Job {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: JobStatus;
  input: { prompt: string; files: InputFile[] };
  options: JobOptions;
  stages: Record<StageId, StageState>;
  digest?: string;
  storyboard?: Storyboard;
  scenes: SceneState[];
  logs: LogLine[];
  usage: UsageEntry[];
  output?: { video: string; poster?: string; captions?: string; srt?: string; durationSec: number };
  revision?: SceneRevision;
  error?: string;
}

export type JobSummary = Pick<Job, "id" | "createdAt" | "status" | "options"> & {
  title: string;
  poster?: string;
  durationSec?: number;
};
