import OpenAI, { APIError } from "openai";
import type { ResponseInput } from "openai/resources/responses/responses";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { config } from "./config";
import type { JobContext } from "./store";

let _client: OpenAI | null = null;
export function openai() {
  if (!_client) {
    if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set. Add it to .env.local.");
    _client = new OpenAI({ maxRetries: 3, timeout: 10 * 60_000 });
  }
  return _client;
}

type Effort = "none" | "minimal" | "low" | "medium" | "high";

interface CallOpts {
  ctx: JobContext;
  purpose: string;
  model: "reasoning" | "code";
  instructions: string;
  input: ResponseInput | string;
  effort?: Effort;
}

/** Models to try, in order. Skips any we've already seen fail with "model not found". */
const unavailable = new Set<string>();
function chain(kind: CallOpts["model"]) {
  const first = kind === "code" ? config.models.code : config.models.reasoning;
  const list = [first, ...(kind === "code" ? [config.models.reasoning] : []), ...config.models.fallback];
  return [...new Set(list)].filter((m) => !unavailable.has(m));
}

function isModelUnavailable(err: unknown) {
  if (!(err instanceof APIError)) return false;
  const msg = `${err.message} ${JSON.stringify(err.error ?? "")}`.toLowerCase();
  return (
    err.status === 404 ||
    (err.status === 400 && (msg.includes("model") && (msg.includes("not exist") || msg.includes("not found") || msg.includes("not supported") || msg.includes("unsupported")))) ||
    (err.status === 403 && msg.includes("model"))
  );
}

function isEffortRejected(err: unknown) {
  return err instanceof APIError && err.status === 400 && /reasoning|effort/i.test(err.message);
}

async function withModels<T>(opts: CallOpts, call: (model: string, effort?: Effort) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (const model of chain(opts.model)) {
    let effort: Effort | undefined = opts.effort ?? "medium";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await call(model, effort);
      } catch (err) {
        lastErr = err;
        if (effort && isEffortRejected(err)) {
          effort = undefined; // model is not a reasoning model; retry without the param
          continue;
        }
        if (isModelUnavailable(err)) {
          unavailable.add(model);
          opts.ctx.log(`Model ${model} unavailable for this key, falling back`, undefined, "warn");
          break;
        }
        throw err;
      }
    }
  }
  throw lastErr ?? new Error("No OpenAI model available");
}

function track(ctx: JobContext, purpose: string, model: string, started: number, usage?: { input_tokens: number; output_tokens: number } | null) {
  ctx.job.usage.push({
    model,
    purpose,
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    ms: Date.now() - started,
  });
}

/** Responses API call with Structured Outputs, validated by a zod schema. */
export async function respondStructured<S extends z.ZodType>(opts: CallOpts & { schema: S; schemaName: string }): Promise<z.infer<S>> {
  return withModels(opts, async (model, effort) => {
    const started = Date.now();
    const res = await openai().responses.parse({
      model,
      instructions: opts.instructions,
      input: opts.input,
      ...(effort ? { reasoning: { effort } } : {}),
      text: { format: zodTextFormat(opts.schema, opts.schemaName) },
    }, { signal: opts.ctx.signal });
    track(opts.ctx, opts.purpose, model, started, res.usage);
    if (!res.output_parsed) throw new Error(`${opts.purpose}: model returned no parsable output`);
    return res.output_parsed as z.infer<S>;
  });
}

/** Plain-text Responses API call. */
export async function respondText(opts: CallOpts): Promise<{ text: string; model: string }> {
  return withModels(opts, async (model, effort) => {
    const started = Date.now();
    const res = await openai().responses.create({
      model,
      instructions: opts.instructions,
      input: opts.input,
      ...(effort ? { reasoning: { effort } } : {}),
    }, { signal: opts.ctx.signal });
    track(opts.ctx, opts.purpose, model, started, res.usage);
    return { text: res.output_text ?? "", model };
  });
}
