import { config, hasOpenAIKey } from "@/lib/config";
import { hasElevenLabs, listElevenVoices } from "@/lib/elevenlabs";
import { run } from "@/lib/proc";

// Health + capabilities for the studio UI.
export async function GET() {
  const [manim, ffmpeg, latex] = await Promise.all([
    run(config.manim, ["--version"], { timeoutMs: 20_000 }),
    run(config.ffmpeg, ["-version"], { timeoutMs: 10_000 }),
    run("latex", ["--version"], { timeoutMs: 10_000 }),
  ]);
  let voices: { id: string; name: string; description?: string }[] = [];
  let elevenError: string | undefined;
  if (hasElevenLabs()) {
    try {
      voices = await listElevenVoices();
    } catch (e) {
      elevenError = String(e).slice(0, 200);
    }
  }
  return Response.json(
    {
      openai: hasOpenAIKey(),
      models: { reasoning: config.models.reasoning, code: config.models.code, tts: config.models.tts, transcribe: config.models.transcribe },
      elevenlabs: { enabled: hasElevenLabs(), voices, error: elevenError },
      manim: manim.code === 0 ? manim.stdout.trim().split("\n")[0] : null,
      ffmpeg: ffmpeg.code === 0,
      latex: latex.code === 0,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
