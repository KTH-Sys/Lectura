import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { isValidId, jobDir } from "@/lib/store";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".vtt": "text/vtt; charset=utf-8",
  ".srt": "application/x-subrip; charset=utf-8",
  ".wav": "audio/wav",
  ".py": "text/x-python; charset=utf-8",
  ".json": "application/json",
};

// Streams job artifacts with HTTP Range support so the video player can seek.
export async function GET(request: Request, ctx: RouteContext<"/api/jobs/[id]/files/[...path]">) {
  const { id, path: parts } = await ctx.params;
  if (!isValidId(id)) return new Response("Not found", { status: 404 });
  const root = jobDir(id);
  const file = path.resolve(root, ...parts);
  const allowed = ["output", "scenes"].some((d) => file.startsWith(path.join(root, d) + path.sep));
  if (!allowed) {
    return new Response("Not found", { status: 404 });
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error();
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const type = TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const download = new URL(request.url).searchParams.has("download");
  const headers: Record<string, string> = {
    "content-type": type,
    "accept-ranges": "bytes",
    "cache-control": "no-cache",
    ...(download ? { "content-disposition": `attachment; filename="${path.basename(file)}"` } : {}),
  };

  const range = request.headers.get("range");
  const m = range?.match(/bytes=(\d*)-(\d*)/);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? parseInt(m[1], 10) : stat.size - parseInt(m[2], 10);
    let end = m[1] && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    start = Math.max(0, start);
    end = Math.min(end, stat.size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${stat.size}` } });
    const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${stat.size}`, "content-length": String(end - start + 1) },
    });
  }
  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, "content-length": String(stat.size) } });
}
