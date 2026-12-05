import { resumeJob } from "@/lib/pipeline";

/** Continue a failed, interrupted or cancelled job from where it stopped. */
export async function POST(_req: Request, ctx: RouteContext<"/api/jobs/[id]/resume">) {
  const { id } = await ctx.params;
  const result = await resumeJob(id);
  if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ resumed: true }, { status: 202 });
}
