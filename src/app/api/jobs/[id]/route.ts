import { isRunning, markIfInterrupted, recoverInterruptedJobs } from "@/lib/pipeline";
import { readJob } from "@/lib/store";

export async function GET(_req: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  const { id } = await ctx.params;
  await recoverInterruptedJobs();
  const job = await readJob(id);
  if (!job) return Response.json({ error: "Not found" }, { status: 404 });

  // A job saved as running that this process isn't running was cut off by a restart.
  await markIfInterrupted(job);
  if (job.revision && job.revision.status !== "failed" && !isRunning(id) && Date.now() - job.updatedAt > 30_000) {
    job.revision = { ...job.revision, status: "failed", error: "The server restarted during this scene revision." };
  }
  return Response.json(job, { headers: { "cache-control": "no-store" } });
}
