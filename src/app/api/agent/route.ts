import { NextRequest, NextResponse } from "next/server";
import { getOrders } from "@/lib/orders-store";
import {
  hasSarvamApiKey,
  runAgentLlm,
  synthesizeSpeech,
  transcribeAudio,
} from "@/lib/sarvam-client";
import type {
  AgentTurnResponse,
  DispatchOrder,
  FieldPersona,
  SupportedLanguage,
  TraceStep,
} from "@/types/field-ops";

const SUPPORTED_LANGUAGES: ReadonlySet<SupportedLanguage> = new Set([
  "ta-IN",
  "hi-IN",
  "kn-IN",
  "en-IN",
]);

const SUPPORTED_PERSONAS: ReadonlySet<FieldPersona> = new Set([
  "driver",
  "shopkeeper",
]);

function parseLanguage(raw: unknown): SupportedLanguage {
  if (
    typeof raw === "string" &&
    SUPPORTED_LANGUAGES.has(raw as SupportedLanguage)
  ) {
    return raw as SupportedLanguage;
  }
  return "en-IN";
}

function parsePersona(raw: unknown): FieldPersona {
  if (typeof raw === "string" && SUPPORTED_PERSONAS.has(raw as FieldPersona)) {
    return raw as FieldPersona;
  }
  return "driver";
}

function buildBadRequest(
  message: string,
  language: SupportedLanguage = "en-IN",
  persona: FieldPersona = "driver",
  headerKey?: string
): NextResponse<AgentTurnResponse> {
  const keyPresent = hasSarvamApiKey(headerKey);
  return NextResponse.json(
    {
      ok: false,
      mode: keyPresent ? "live" : "simulated",
      missingApiKey: !keyPresent,
      language,
      persona,
      userTranscript: "",
      agentReply: message,
      audioBase64: null,
      audioMimeType: "audio/wav",
      orders: getOrders(),
      modifiedOrderId: null,
      modifiedFields: [],
      toolExecutions: [],
      trace: [],
      totalLatencyMs: 0,
      error: message,
    },
    { status: 400 }
  );
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<AgentTurnResponse>> {
  const turnStart = performance.now();
  const contentType = request.headers.get("content-type") ?? "";
  const headerKey = request.headers.get("x-sarvam-api-key") ?? undefined;
  const apiKeyPresent = hasSarvamApiKey(headerKey);

  let language: SupportedLanguage = "en-IN";
  let persona: FieldPersona = "driver";
  let userTranscript = "";
  const trace: TraceStep[] = [];
  let sttSimulated = false;
  let sttFallbackReason: string | undefined;

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      language = parseLanguage(formData.get("language"));
      persona = parsePersona(formData.get("persona"));
      const audioEntry = formData.get("audio");
      const textEntry = formData.get("text");

      if (audioEntry && audioEntry instanceof Blob && audioEntry.size > 0) {
        const fileName =
          audioEntry instanceof File ? audioEntry.name : "field-audio.webm";
        const sttResult = await transcribeAudio(
          audioEntry,
          fileName,
          language,
          headerKey
        );
        userTranscript = sttResult.transcript;
        sttSimulated = sttResult.mode === "simulated";
        sttFallbackReason = sttResult.fallbackReason;

        trace.push({
          id: `stt-${Date.now()}`,
          stage: "STT",
          label:
            sttResult.mode === "live"
              ? "Saarika v2.5 STT"
              : "Simulated STT",
          latencyMs: sttResult.latencyMs,
          detail: sttResult.detail,
          jsonPayload: {
            language,
            fileName,
            sizeBytes: audioEntry.size,
            transcript: sttResult.transcript,
          },
          status: sttResult.mode === "live" ? "ok" : "simulated",
          timestamp: new Date().toISOString(),
        });
      } else if (typeof textEntry === "string" && textEntry.trim().length > 0) {
        userTranscript = textEntry.trim();
        trace.push({
          id: `stt-${Date.now()}`,
          stage: "STT",
          label: "Text Input Bypass",
          latencyMs: 1,
          detail: "Received text command directly via form-data",
          jsonPayload: { transcript: userTranscript },
          status: "ok",
          timestamp: new Date().toISOString(),
        });
      } else {
        return buildBadRequest(
          "Provide a non-empty 'audio' file or 'text' field.",
          language,
          persona,
          headerKey
        );
      }
    } else if (contentType.includes("application/json")) {
      const body: unknown = await request.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return buildBadRequest(
          "Invalid JSON request body.",
          language,
          persona,
          headerKey
        );
      }

      const payload = body as Record<string, unknown>;
      language = parseLanguage(payload.language);
      persona = parsePersona(payload.persona);

      if (typeof payload.text !== "string" || payload.text.trim().length === 0) {
        return buildBadRequest(
          "Field 'text' must be a non-empty string.",
          language,
          persona,
          headerKey
        );
      }

      userTranscript = payload.text.trim();
      trace.push({
        id: `stt-${Date.now()}`,
        stage: "STT",
        label: "Text Input",
        latencyMs: 1,
        detail: `Direct text command (${language})`,
        jsonPayload: { transcript: userTranscript },
        status: "ok",
        timestamp: new Date().toISOString(),
      });
    } else {
      return buildBadRequest(
        "Unsupported Content-Type. Use multipart/form-data or application/json.",
        language,
        persona,
        headerKey
      );
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse request payload.";
    return buildBadRequest(message, language, persona, headerKey);
  }

  const initialOrders = getOrders();
  const llmResult = await runAgentLlm({
    transcript: userTranscript,
    language,
    persona,
    orders: initialOrders,
    overrideKey: headerKey,
  });

  trace.push(...llmResult.llmSteps, ...llmResult.toolSteps);

  const stateStart = performance.now();
  const updatedOrders = getOrders();
  const stateLatency = Math.max(1, Math.round(performance.now() - stateStart));

  let modifiedOrderId: string | null = null;
  const modifiedFieldSet = new Set<keyof DispatchOrder>();
  for (const exec of llmResult.toolExecutions) {
    if (exec.modifiedOrderId) {
      modifiedOrderId = exec.modifiedOrderId;
    }
    if (exec.modifiedFields) {
      for (const field of exec.modifiedFields) {
        modifiedFieldSet.add(field);
      }
    }
  }
  const modifiedFields = Array.from(modifiedFieldSet);

  const isSimulatedMode =
    !apiKeyPresent || sttSimulated || llmResult.mode === "simulated";

  trace.push({
    id: `state-${Date.now()}`,
    stage: "STATE",
    label: "Dispatch Store Commit",
    latencyMs: stateLatency,
    detail: modifiedOrderId
      ? `Updated ${modifiedOrderId}: ${modifiedFields.join(", ")}`
      : "No order state mutation required",
    jsonPayload: modifiedOrderId
      ? updatedOrders.find((o) => o.id === modifiedOrderId) ?? null
      : { orderCount: updatedOrders.length },
    status: isSimulatedMode ? "simulated" : "ok",
    timestamp: new Date().toISOString(),
  });

  const ttsResult = await synthesizeSpeech(
    llmResult.reply,
    language,
    isSimulatedMode,
    headerKey
  );

  trace.push({
    id: `tts-${Date.now()}`,
    stage: "TTS",
    label:
      ttsResult.status === "ok"
        ? "Bulbul v3 TTS"
        : ttsResult.status === "simulated"
          ? "Simulated TTS"
          : "TTS Fallback",
    latencyMs: ttsResult.latencyMs,
    detail: ttsResult.detail,
    jsonPayload: {
      hasAudio: Boolean(ttsResult.audioBase64),
      mimeType: ttsResult.audioMimeType,
    },
    status: ttsResult.status,
    timestamp: new Date().toISOString(),
  });

  const totalLatencyMs = Math.max(1, Math.round(performance.now() - turnStart));
  const fallbackReason = sttFallbackReason ?? llmResult.fallbackReason;

  return NextResponse.json({
    ok: true,
    mode: isSimulatedMode ? "simulated" : "live",
    missingApiKey: !apiKeyPresent,
    language,
    persona,
    userTranscript,
    agentReply: llmResult.reply,
    audioBase64: ttsResult.audioBase64,
    audioMimeType: ttsResult.audioMimeType,
    orders: updatedOrders,
    modifiedOrderId,
    modifiedFields,
    toolExecutions: llmResult.toolExecutions,
    trace,
    totalLatencyMs,
    ...(fallbackReason ? { fallbackReason } : {}),
  });
}
