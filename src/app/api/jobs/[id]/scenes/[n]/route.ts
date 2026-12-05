import { z } from "zod";
import { isRunning, startSceneRevision } from "@/lib/pipeline";
import { SCENE_EDIT_LIMIT, type SceneAction } from "@/lib/types";

const text = z.string().trim().min(1).max(SCENE_EDIT_LIMIT);
const sceneAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("regenerate") }),
  z.strictObject({ action: z.literal("instruct"), instruction: text }),
  z.strictObject({ action: z.literal("narration"), narration: text }),
  z.strictObject({ action: z.literal("revert"), version: z.number().int().positive() }),
]) satisfies z.ZodType<SceneAction>;

export async function POST(request: Request, ctx: RouteContext<"/api/jobs/[id]/scenes/[n]">) {
  const { id, n } = await ctx.params;
  if (isRunning(id)) return Response.json({ error: "This job is already running." }, { status: 409 });

  const number = Number(n);
  if (!/^\d+$/.test(n) || !Number.isSafeInteger(number) || number < 1) {
    return Response.json({ error: "Scene not found." }, { status: 404 });
  }
  const parsed = sceneAction.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid scene revision request." }, { status: 400 });

  const result = await startSceneRevision(id, number - 1, parsed.data);
  if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
  if (result.status === 202) return Response.json({ revision: result.revision }, { status: 202 });
  return new Response(null, { status: 204 });
}
