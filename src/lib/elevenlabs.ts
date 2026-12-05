import { config } from "./config";
import type { Word } from "./types";

const API = "https://api.elevenlabs.io/v1";

export function hasElevenLabs() {
  return Boolean(config.elevenlabs.apiKey);
}

export interface ElevenVoice {
  id: string;
  name: string;
  description?: string;
}

let voiceCache: { at: number; voices: ElevenVoice[] } | null = null;

export async function listElevenVoices(): Promise<ElevenVoice[]> {
  if (!hasElevenLabs()) return [];
  if (voiceCache && Date.now() - voiceCache.at < 10 * 60_000) return voiceCache.voices;
  const res = await fetch(`${API}/voices`, { headers: { "xi-api-key": config.elevenlabs.apiKey } });
  if (!res.ok) throw new Error(`ElevenLabs voices: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { voices: { voice_id: string; name: string; labels?: Record<string, string> }[] };
  const voices = data.voices.map((v) => ({
    id: v.voice_id,
    name: v.name,
    description: v.labels ? Object.values(v.labels).filter(Boolean).join(" · ") : undefined,
  }));
  voiceCache = { at: Date.now(), voices };
  return voices;
}

/**
 * Text to speech with character-level alignment.
 * Returns mp3 bytes plus word timings derived from the alignment, so ElevenLabs
 * narration needs no separate transcription pass.
 */
export async function elevenSpeak(text: string, voiceId: string, signal?: AbortSignal): Promise<{ audio: Buffer; words: Word[] }> {
  const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": config.elevenlabs.apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: config.elevenlabs.model,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.2, use_speaker_boost: true },
    }),
    signal,
  });
  if (!res.ok) throw new Error(`ElevenLabs TTS: ${res.status} ${(await res.text()).slice(0, 400)}`);
  const data = (await res.json()) as {
    audio_base64: string;
    alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
  };
  return { audio: Buffer.from(data.audio_base64, "base64"), words: data.alignment ? alignmentToWords(data.alignment) : [] };
}

function alignmentToWords(a: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): Word[] {
  const words: Word[] = [];
  let cur = "";
  let start = 0;
  let end = 0;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) words.push({ word: cur, start, end });
      cur = "";
      return;
    }
    if (!cur) start = a.character_start_times_seconds[i];
    cur += ch;
    end = a.character_end_times_seconds[i];
  });
  if (cur) words.push({ word: cur, start, end });
  return words;
}
