import { cancelJob } from "@/lib/pipeline";
import { isValidId } from "@/lib/store";

/** Stop a running job (or scene revision). Work that already finished is kept for a resume. */
export async function POST(_req: Request, ctx: RouteContext<"/api/jobs/[id]/cancel">) {
  const { id } = await ctx.params;
  if (!isValidId(id)) return Response.json({ error: "Job not found." }, { status: 404 });
  if (!cancelJob(id)) return Response.json({ error: "This job isn't running." }, { status: 409 });
  return Response.json({ cancelled: true }, { status: 202 });
}
