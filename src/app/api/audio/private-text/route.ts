import { createHmac } from "node:crypto";

import { type NextRequest } from "next/server";

import { enforceCanonicalAudioSelectionRateLimit } from "@/lib/audio/selection-service";
import { SelectionServiceError } from "@/lib/audio/selection-orchestration";
import {
  MAX_PRIVATE_REQUEST_BYTES,
  parsePrivateTextRequest,
} from "@/lib/audio/private-text";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_PRIVATE_REQUEST_BYTES) {
      return apiError("The request is too large.", 413);
    }
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_PRIVATE_REQUEST_BYTES) {
      return apiError("The request is too large.", 413);
    }
    let value: unknown;
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return apiError("Enter text to listen to.", 400);
    }
    let input;
    try {
      input = parsePrivateTextRequest(value);
    } catch (error) {
      return apiError(error instanceof Error ? error.message : "Invalid text.", 400);
    }

    const supabase = await createClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError && userError.name !== "AuthSessionMissingError") {
      return apiError("Unable to check your session.", 503);
    }
    const actor = user?.id
      ? `user:${user.id}`
      : `anonymous:${request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown"}:${request.headers.get("user-agent") ?? "unknown"}`;
    const rateLimitSecret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!rateLimitSecret) throw new Error("Rate limit secret unavailable");
    const rateLimitKey = createHmac("sha256", rateLimitSecret)
      .update(`private-text:${actor}`)
      .digest("hex");
    await enforceCanonicalAudioSelectionRateLimit(rateLimitKey);

    const endpoint = process.env.ONESCRIPTURE_PRIVATE_TTS_URL;
    const token = process.env.ONESCRIPTURE_PRIVATE_TTS_TOKEN;
    if (!endpoint || !token) return apiError("Paste & Listen is not configured yet.", 503);
    const response = await fetch(new URL("/synthesize", endpoint), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) return apiError("Audio could not be generated. Try again.", 503);
    const bytes = await response.arrayBuffer();
    return new Response(bytes, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "audio/mpeg",
        "Content-Length": String(bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof SelectionServiceError && error.code === "rate_limited") {
      return apiError("Too many requests. Try again in a minute.", 429, { "Retry-After": "60" });
    }
    console.error("Private audio generation failed", error instanceof Error ? error.name : "unknown");
    return apiError("Audio is temporarily unavailable.", 503);
  }
}

function apiError(message: string, status: number, extraHeaders?: HeadersInit): Response {
  return Response.json(
    { error: { message } },
    { status, headers: { "Cache-Control": "private, no-store", ...extraHeaders } },
  );
}
