import { NextRequest, NextResponse } from "next/server";
import { getSarvamApiKey } from "@/lib/sarvam-client";

export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  let bodyKey: string | undefined;
  try {
    const body = (await req.json()) as { apiKey?: unknown };
    if (typeof body?.apiKey === "string") {
      bodyKey = body.apiKey;
    }
  } catch {
    // Optional JSON body
  }

  const headerKey = req.headers.get("x-sarvam-api-key") ?? undefined;
  const apiKey = getSarvamApiKey(bodyKey || headerKey);

  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        message: "No Sarvam API key provided.",
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      },
      { status: 400 }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch("https://api.sarvam.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 5,
      }),
      signal: controller.signal,
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        {
          ok: false,
          message: `Sarvam API returned HTTP ${res.status}: ${errText.slice(0, 180)}`,
          latencyMs,
        },
        { status: res.status }
      );
    }

    return NextResponse.json({
      ok: true,
      message: "Sarvam API key verified! Live Saarika, Sarvam-105B, and Bulbul ready.",
      latencyMs,
    });
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? "Connection to api.sarvam.ai timed out after 12s."
        : err instanceof Error
          ? err.message
          : "Network error reaching api.sarvam.ai";
    return NextResponse.json(
      { ok: false, message: msg, latencyMs },
      { status: 502 }
    );
  } finally {
    clearTimeout(timeout);
  }
}
