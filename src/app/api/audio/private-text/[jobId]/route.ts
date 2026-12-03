import { createSignedAudioUrl, removeAudioObject } from "@/lib/audio/storage";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const runtime = "nodejs";

interface Params {
  params: Promise<{ jobId: string }>;
}

/** Status of a Paste & Listen job; a short-lived signed URL once it's ready. */
export async function GET(_request: Request, { params }: Params): Promise<Response> {
  const { jobId } = await params;
  if (!UUID_PATTERN.test(jobId)) return notFound();
  try {
    const { data, error } = await createAdminClient()
      .from("private_text_jobs")
      .select("status, storage_path")
      .eq("id", jobId)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error) throw error;
    if (!data) return notFound();
    if (data.status === "ready" && data.storage_path) {
      const url = await createSignedAudioUrl(data.storage_path, 60);
      return json({ status: "ready", url });
    }
    return json({ status: data.status === "failed" ? "failed" : "preparing" });
  } catch (error) {
    console.error("Private text status failed", error instanceof Error ? error.name : "unknown");
    return json({ error: { message: "Audio status is temporarily unavailable." } }, 503);
  }
}

/** Called once the browser holds the MP3: removes the server copy and the job. */
export async function DELETE(_request: Request, { params }: Params): Promise<Response> {
  const { jobId } = await params;
  if (!UUID_PATTERN.test(jobId)) return notFound();
  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("private_text_jobs")
      .delete()
      .eq("id", jobId)
      .select("storage_path")
      .maybeSingle();
    if (error) throw error;
    if (data?.storage_path) await removeAudioObject(data.storage_path);
    return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    // The worker's hourly expiry sweep removes anything left behind.
    console.error("Private text cleanup failed", error instanceof Error ? error.name : "unknown");
    return new Response(null, { status: 202, headers: { "Cache-Control": "private, no-store" } });
  }
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function notFound(): Response {
  return json({ error: { message: "This audio has expired. Generate it again." } }, 404);
}
