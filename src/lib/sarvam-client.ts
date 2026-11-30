import { executeToolCall, normalizeOrderId } from "@/lib/orders-store";
import type {
  DispatchOrder,
  FieldPersona,
  SupportedLanguage,
  ToolExecutionRecord,
  ToolName,
  TraceStep,
} from "@/types/field-ops";

const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
const SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions";
const SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech";
const SARVAM_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = SARVAM_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Sarvam API request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface SarvamToolDefinition {
  type: "function";
  function: {
    name: ToolName;
    description: string;
    parameters: {
      type: "object";
      properties: Record<
        string,
        {
          type: string;
          description: string;
        }
      >;
      required: string[];
    };
  };
}

export const SARVAM_TOOLS: SarvamToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "update_delivery_address",
      description:
        "Update the delivery locality or street address for a kirana/logistics order when a driver or shopkeeper requests a location change.",
      parameters: {
        type: "object",
        properties: {
          order_id: {
            type: "string",
            description: "The order ID, such as '#101' or '101'.",
          },
          new_locality: {
            type: "string",
            description:
              "The updated delivery locality, landmark, or street address.",
          },
          reason: {
            type: "string",
            description: "Optional reason for the address change.",
          },
        },
        required: ["order_id", "new_locality"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "log_damaged_items",
      description:
        "Log damaged boxes or items for an order, optionally recording a refund request.",
      parameters: {
        type: "object",
        properties: {
          order_id: {
            type: "string",
            description: "The order ID, such as '#102' or '102'.",
          },
          damaged_quantity: {
            type: "number",
            description: "Number of damaged boxes or units.",
          },
          damage_note: {
            type: "string",
            description: "Short description of the damage.",
          },
          log_refund: {
            type: "boolean",
            description:
              "Set to true if the driver or shopkeeper requested a refund or credit note.",
          },
        },
        required: ["order_id", "damaged_quantity", "damage_note"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reschedule_delivery_slot",
      description:
        "Reschedule the delivery time slot for an order when the shop is closed or a new time window is requested.",
      parameters: {
        type: "object",
        properties: {
          order_id: {
            type: "string",
            description: "The order ID, such as '#103' or '103'.",
          },
          new_slot: {
            type: "string",
            description:
              "The new delivery time window, e.g., '5:00 PM - 7:00 PM'.",
          },
          reason: {
            type: "string",
            description: "Optional reason for rescheduling.",
          },
        },
        required: ["order_id", "new_slot"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_dispatch_order",
      description:
        "Create a new dispatch order in the live queue when a user or driver adds a new delivery.",
      parameters: {
        type: "object",
        properties: {
          order_id: {
            type: "string",
            description: "Optional order ID like '#105'.",
          },
          customer_name: {
            type: "string",
            description: "Customer or contact person name.",
          },
          shop_name: {
            type: "string",
            description: "Kirana or store name.",
          },
          locality: {
            type: "string",
            description: "Delivery locality or address.",
          },
          items: {
            type: "string",
            description: "Items summary.",
          },
          box_count: {
            type: "number",
            description: "Number of boxes.",
          },
          delivery_slot: {
            type: "string",
            description: "Optional delivery time slot.",
          },
        },
        required: ["customer_name", "locality", "items", "box_count"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_order_status",
      description:
        "Look up the current status, locality, delivery slot, and box count of an order without modifying it.",
      parameters: {
        type: "object",
        properties: {
          order_id: {
            type: "string",
            description: "The order ID, such as '#104' or '104'.",
          },
        },
        required: ["order_id"],
      },
    },
  },
];

export function getSarvamApiKey(overrideKey?: string): string | null {
  const custom = overrideKey?.trim();
  if (custom && custom.length > 0) {
    return custom;
  }
  const key = process.env.SARVAM_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function hasSarvamApiKey(overrideKey?: string): boolean {
  return getSarvamApiKey(overrideKey) !== null;
}

function makeTraceId(stage: TraceStep["stage"]): string {
  return `${stage.toLowerCase()}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

interface SarvamChatToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

interface SarvamChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: SarvamChatToolCall[];
  tool_call_id?: string;
}

interface SarvamChatResponse {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: SarvamChatToolCall[];
    };
  }>;
}

interface SarvamSttResponse {
  transcript?: string;
}

interface SarvamTtsResponse {
  audios?: string[];
}

function isToolName(value: string): value is ToolName {
  return (
    value === "create_dispatch_order" ||
    value === "update_delivery_address" ||
    value === "log_damaged_items" ||
    value === "reschedule_delivery_slot" ||
    value === "get_order_status"
  );
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function getLanguageDisplayName(language: SupportedLanguage): string {
  switch (language) {
    case "ta-IN":
      return "Tamil / Tanglish (ta-IN)";
    case "hi-IN":
      return "Hindi / Hinglish (hi-IN)";
    case "kn-IN":
      return "Kannada / Kanglish (kn-IN)";
    case "en-IN":
      return "Indian English (en-IN)";
  }
}

function buildSystemPrompt(
  language: SupportedLanguage,
  persona: FieldPersona,
  orders: DispatchOrder[]
): string {
  const orderSummary =
    orders.length === 0
      ? "No active orders in queue."
      : orders
          .map(
            (o) =>
              `${o.id} | ${o.shopName} (${o.customerName}) | Locality: ${o.locality} | Boxes: ${o.boxCount} | Slot: ${o.deliverySlot} | Status: ${o.status} | Damage: ${o.damageNotes}`
          )
          .join("\n");

  return [
    "You are Sarvam Field Ops Copilot, an Indian kirana & last-mile logistics dispatch assistant.",
    `Active speaker persona: ${
      persona === "driver" ? "Delivery Driver" : "Kirana Shopkeeper"
    }.`,
    `Preferred reply language: ${getLanguageDisplayName(language)}.`,
    "You understand code-switched Tanglish, Hinglish, Kanglish, and Indian English.",
    "Always call the appropriate tool whenever the user wants to create a new dispatch order (create_dispatch_order), update an address/locality (update_delivery_address), log damaged boxes/refund (log_damaged_items), reschedule a delivery slot (reschedule_delivery_slot), or check order status (get_order_status).",
    "Keep your final reply concise (1-2 sentences), practical for a field worker, and in the requested language.",
    "",
    "Current Dispatch Orders:",
    orderSummary,
  ].join("\n");
}

function getSimulatedAudioTranscript(language: SupportedLanguage): string {
  switch (language) {
    case "ta-IN":
      return "Order #102 la 2 box damage aayiduchu, refund log pannunga";
    case "hi-IN":
      return "Order #103 ka delivery slot 5 PM to 7 PM reschedule kar do";
    case "kn-IN":
      return "Order #101 address Koramangala 4th Block ge update maadi";
    case "en-IN":
      return "Check status for order #104";
  }
}

export async function transcribeAudio(
  audioBlob: Blob,
  fileName: string,
  language: SupportedLanguage,
  overrideKey?: string
): Promise<{
  transcript: string;
  mode: "live" | "simulated";
  latencyMs: number;
  detail: string;
  fallbackReason?: string;
}> {
  const startedAt = performance.now();
  const apiKey = getSarvamApiKey(overrideKey);

  if (!apiKey) {
    const simulatedTranscript = getSimulatedAudioTranscript(language);
    return {
      transcript: simulatedTranscript,
      mode: "simulated",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      detail: `Simulated Saarika v2.5 STT (${language}) — SARVAM_API_KEY not set`,
    };
  }

  try {
    const formData = new FormData();
    formData.append("file", audioBlob, fileName || "field-audio.webm");
    formData.append("model", "saarika:v2.5");
    formData.append("language_code", language);

    const response = await fetchWithTimeout(SARVAM_STT_URL, {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Sarvam STT HTTP ${response.status}: ${errorText}`);
    }

    const data = (await response.json()) as SarvamSttResponse;
    const transcript = data.transcript?.trim() || "";
    if (!transcript) {
      throw new Error("Sarvam STT returned an empty transcript.");
    }

    return {
      transcript,
      mode: "live",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      detail: `Saarika v2.5 transcribed audio (${language})`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown STT error";
    const simulatedTranscript = getSimulatedAudioTranscript(language);
    return {
      transcript: simulatedTranscript,
      mode: "simulated",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      detail: `Fallback simulated STT (${language}) after API error: ${message}`,
      fallbackReason: message,
    };
  }
}

interface ParsedSimulatedIntent {
  toolName: ToolName;
  args: Record<string, unknown>;
}

function extractExplicitOrderId(text: string): string | undefined {
  const explicitMatch = text.match(
    /(?:#|order\s*(?:no\.?|number|#)?\s*)(\d{3,4})/i
  );
  if (explicitMatch) {
    return normalizeOrderId(explicitMatch[1]);
  }

  const standaloneOrderNum = text.match(/\b(10[1-9]|1[1-9]\d)\b/);
  if (standaloneOrderNum) {
    return normalizeOrderId(standaloneOrderNum[1]);
  }

  return undefined;
}

function inferOrderIdFromText(text: string, orders: DispatchOrder[]): string {
  const explicit = extractExplicitOrderId(text);
  if (explicit) {
    return explicit;
  }

  const lower = text.toLowerCase();
  for (const order of orders) {
    const shopTokens = order.shopName.toLowerCase().split(/\s+/);
    const customerTokens = order.customerName.toLowerCase().split(/\s+/);
    if (
      shopTokens.some((token) => token.length > 3 && lower.includes(token)) ||
      customerTokens.some((token) => token.length > 3 && lower.includes(token))
    ) {
      return order.id;
    }
  }

  return orders[0]?.id ?? "#101";
}

function extractDamagedQuantity(text: string, orderId: string): number {
  const orderDigits = orderId.replace(/\D/g, "");
  const qtyMatch = text.match(
    /(\d+)\s*(?:box|boxes|crate|crates|pack|packs|packet|packets|item|items|damaged|damage|toot|udanj|odanj)/i
  );
  if (qtyMatch) {
    return Math.max(1, Number(qtyMatch[1]));
  }

  const allNumbers = text.match(/\b\d+\b/g) ?? [];
  for (const numStr of allNumbers) {
    if (numStr !== orderDigits) {
      const parsed = Number(numStr);
      if (parsed > 0 && parsed <= 50) {
        return parsed;
      }
    }
  }

  return 1;
}

function extractNewSlot(text: string): string {
  const rangeMatch = text.match(
    /(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|to)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm))/i
  );
  if (rangeMatch) {
    const start = rangeMatch[1].replace(/\s+/g, " ").trim().toUpperCase();
    const end = rangeMatch[2].replace(/\s+/g, " ").trim().toUpperCase();
    return `${start} - ${end}`;
  }

  const singleTimeMatch = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (singleTimeMatch) {
    const rawHour = Number(singleTimeMatch[1]);
    const hour = Math.min(12, Math.max(1, rawHour));
    const mins = singleTimeMatch[2] ?? "00";
    const meridiem = singleTimeMatch[3].toUpperCase() as "AM" | "PM";
    const start24 = (hour % 12) + (meridiem === "PM" ? 12 : 0);
    const end24 = (start24 + 2) % 24;
    const format12h = (h24: number) => {
      const period = h24 >= 12 ? "PM" : "AM";
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${h12}:${mins} ${period}`;
    };
    return `${format12h(start24)} - ${format12h(end24)}`;
  }

  const lower = text.toLowerCase();
  if (
    lower.includes("morning") ||
    lower.includes("subah") ||
    lower.includes("kaalai") ||
    lower.includes("beligge")
  ) {
    return "9:00 AM - 11:00 AM";
  }

  if (
    lower.includes("afternoon") ||
    lower.includes("dopahar") ||
    lower.includes("madhyanam")
  ) {
    return "1:00 PM - 3:00 PM";
  }

  return "5:00 PM - 7:00 PM";
}

function extractNewLocality(text: string): string {
  const afterInstead = text.split(/(?:badhila|badila|ke\s*badle|badalu|instead\s*of)/i);
  const searchSlice =
    afterInstead.length > 1 ? afterInstead[afterInstead.length - 1] : text;

  const localityRegex =
    /((?:Koramangala|Indiranagar|HSR\s*Layout|HSR|Jayanagar|Whitefield|BTM\s*Layout|BTM|Marathahalli|Malleshwaram|Electronic\s*City|Yelahanka|JP\s*Nagar)(?:\s+[A-Za-z0-9]+){0,4})/gi;
  const matches = [...searchSlice.matchAll(localityRegex)];
  if (matches.length > 0) {
    const picked = matches[matches.length - 1][1];
    return picked
      .replace(
        /\s+(?:ge|ku|ko|la|me|alli|drop|update|change|shift|maadi|pannunga|pannanum|kar\s*do).*$/i,
        ""
      )
      .trim();
  }

  const prepositionMatch = searchSlice.match(
    /(?:to|at|near|address|locality)\s+([A-Za-z0-9\s,.-]{4,45})/i
  );
  if (prepositionMatch) {
    return prepositionMatch[1]
      .replace(
        /\s+(?:drop|update|change|shift|maadi|pannunga|pannanum|kar\s*do).*$/i,
        ""
      )
      .trim();
  }

  return "Koramangala 4th Block";
}

function parseSimulatedIntent(
  transcript: string,
  orders: DispatchOrder[]
): ParsedSimulatedIntent {
  const lower = transcript.toLowerCase();
  const explicitOrderId = extractExplicitOrderId(transcript);
  const orderId = inferOrderIdFromText(transcript, orders);

  const isCreate = /\b(create|new|add)\s+(?:an?\s+)?(?:dispatch\s+)?order\b/i.test(lower);
  if (isCreate) {
    const forMatch = transcript.match(/for\s+([A-Za-z\s]{2,25}?)(?:\s+at\b|\s*,|$)/i);
    const atMatch = transcript.match(/at\s+([A-Za-z0-9\s]{2,30}?)(?:\s*,|\s+\d+\s*box|$)/i);
    const boxMatch = transcript.match(/(\d+)\s*box(?:es)?(?:\s+of\s+([A-Za-z0-9\s]+))?/i);
    return {
      toolName: "create_dispatch_order",
      args: {
        ...(explicitOrderId ? { order_id: explicitOrderId } : {}),
        customer_name: forMatch?.[1]?.trim() || "Ananya",
        shop_name: `${forMatch?.[1]?.trim() || "Partner"} Kirana`,
        locality: atMatch?.[1]?.trim() || "Indiranagar",
        items: boxMatch?.[2]?.trim() || "Assorted Goods",
        box_count: boxMatch?.[1] ? Number(boxMatch[1]) : 6,
        delivery_slot: "2:00 PM - 4:00 PM",
      },
    };
  }

  const hasStatusQuery =
    /\b(check|status|where|what\s+is|what's|tell\s+me|show|info|details)\b/i.test(
      lower
    );
  const hasExplicitMutationVerb =
    /(?:\b(?:update|log|reschedule|change|shift|move|relocate|mark|report|record|create|add)\b|maadi|pannunga|pannanum|kar\s*do|karo|bhejo)/i.test(
      lower
    );

  if (hasStatusQuery && !hasExplicitMutationVerb) {
    return {
      toolName: "get_order_status",
      args: {
        order_id: orderId,
      },
    };
  }

  const isDamage =
    /(damage|damaged|broken|leak|leaking|spoil|spoiled|udanj|odanj|ketupochu|toot|kharab|nuksan|haalaag|odegid|refund|credit)/i.test(
      lower
    );
  if (isDamage) {
    const damagedQuantity = extractDamagedQuantity(transcript, orderId);
    const logRefund = /(refund|credit|return|paisa|vaapas)/i.test(lower);
    return {
      toolName: "log_damaged_items",
      args: {
        order_id: orderId,
        damaged_quantity: damagedQuantity,
        damage_note: `${damagedQuantity} box(es) damaged in transit`,
        log_refund: logRefund,
      },
    };
  }

  const isReschedule =
    /(reschedule|slot|postpone|time|evening|morning|afternoon|naalaikku|naale|kal|shaam|saayankaala|baje|closed|locked|\bpm\b|\bam\b)/i.test(
      lower
    );
  if (isReschedule) {
    return {
      toolName: "reschedule_delivery_slot",
      args: {
        order_id: orderId,
        new_slot: extractNewSlot(transcript),
        reason: "Requested via field voice/text update",
      },
    };
  }

  const isAddress =
    /(address|locality|location|shift|move|relocate|road|sector|block|layout|nagar|gate|koramangala|indiranagar|hsr|jayanagar|whitefield|btm|marathahalli)/i.test(
      lower
    );
  if (isAddress) {
    return {
      toolName: "update_delivery_address",
      args: {
        order_id: orderId,
        new_locality: extractNewLocality(transcript),
        reason: "Updated by field ops",
      },
    };
  }

  return {
    toolName: "get_order_status",
    args: {
      order_id: orderId,
    },
  };
}

function formatSimulatedReply(
  language: SupportedLanguage,
  record: ToolExecutionRecord
): string {
  const result = record.result;
  if (result.ok === false) {
    const errorMsg =
      typeof result.error === "string" ? result.error : "Order not found.";
    return errorMsg;
  }

  const orderId = String(result.orderId ?? record.arguments.order_id ?? "");

  switch (record.toolName) {
    case "create_dispatch_order": {
      return `Created new dispatch order ${orderId} in the live queue.`;
    }

    case "update_delivery_address": {
      const newLocality = String(result.newLocality ?? "");
      switch (language) {
        case "ta-IN":
          return `Order ${orderId} delivery address "${newLocality}"-ku update aayiduchu.`;
        case "hi-IN":
          return `Order ${orderId} ka delivery address "${newLocality}" par update kar diya gaya hai.`;
        case "kn-IN":
          return `Order ${orderId} delivery address "${newLocality}" ge update aagide.`;
        case "en-IN":
          return `Updated delivery locality for order ${orderId} to ${newLocality}.`;
      }
    }

    case "log_damaged_items": {
      const qty = String(
        result.damagedQuantity ?? record.arguments.damaged_quantity ?? 1
      );
      const refund = String(result.refundStatus ?? "None");
      const remaining = String(
        result.remainingBoxCount ?? result.updatedBoxCount ?? "0"
      );
      switch (language) {
        case "ta-IN":
          return `Order ${orderId} la ${qty} box damage log aayiduchu (remaining ${remaining} boxes, refund: ${refund}).`;
        case "hi-IN":
          return `Order ${orderId} me ${qty} box damage log ho gaya hai (remaining ${remaining} boxes, refund: ${refund}).`;
        case "kn-IN":
          return `Order ${orderId} alli ${qty} box damage log aagide (remaining ${remaining} boxes, refund: ${refund}).`;
        case "en-IN":
          return `Logged ${qty} damaged box(es) for order ${orderId}. Remaining boxes: ${remaining}, refund status: ${refund}.`;
      }
    }

    case "reschedule_delivery_slot": {
      const newSlot = String(result.newSlot ?? "");
      switch (language) {
        case "ta-IN":
          return `Order ${orderId} delivery slot "${newSlot}"-ku reschedule aayiduchu.`;
        case "hi-IN":
          return `Order ${orderId} ka delivery slot "${newSlot}" par reschedule kar diya hai.`;
        case "kn-IN":
          return `Order ${orderId} delivery slot "${newSlot}" ge reschedule aagide.`;
        case "en-IN":
          return `Rescheduled order ${orderId} to delivery slot ${newSlot}.`;
      }
    }

    case "get_order_status": {
      const orderObj = result.order as DispatchOrder | undefined;
      if (!orderObj) {
        return `Checked status for order ${orderId}.`;
      }
      switch (language) {
        case "ta-IN":
          return `Order ${orderObj.id} (${orderObj.shopName}): ${orderObj.status}, ${orderObj.boxCount} boxes, locality ${orderObj.locality}, slot ${orderObj.deliverySlot}.`;
        case "hi-IN":
          return `Order ${orderObj.id} (${orderObj.shopName}) abhi ${orderObj.status} hai — ${orderObj.boxCount} boxes, ${orderObj.locality}, slot ${orderObj.deliverySlot}.`;
        case "kn-IN":
          return `Order ${orderObj.id} (${orderObj.shopName}): ${orderObj.status}, ${orderObj.boxCount} boxes, ${orderObj.locality}, slot ${orderObj.deliverySlot}.`;
        case "en-IN":
          return `Order ${orderObj.id} (${orderObj.shopName}) is ${orderObj.status} with ${orderObj.boxCount} boxes at ${orderObj.locality} (${orderObj.deliverySlot}).`;
      }
    }
  }
}

function runSimulatedAgentLlm(
  transcript: string,
  language: SupportedLanguage,
  orders: DispatchOrder[],
  fallbackNote?: string
): {
  reply: string;
  mode: "simulated";
  toolExecutions: ToolExecutionRecord[];
  llmSteps: TraceStep[];
  toolSteps: TraceStep[];
  fallbackReason?: string;
} {
  const llmStart = performance.now();
  const intent = parseSimulatedIntent(transcript, orders);
  const llmLatency = Math.max(1, Math.round(performance.now() - llmStart));

  const toolStart = performance.now();
  const execution = executeToolCall(intent.toolName, intent.args);
  const toolLatency = Math.max(1, Math.round(performance.now() - toolStart));

  const reply = formatSimulatedReply(language, execution);
  const now = new Date().toISOString();

  const llmSteps: TraceStep[] = [
    {
      id: makeTraceId("LLM"),
      stage: "LLM",
      label: "Simulated Intent & Tool Plan",
      latencyMs: llmLatency,
      detail: fallbackNote
        ? `Fallback simulated NLU (${language}) after live error: ${fallbackNote}`
        : `Simulated Sarvam-105B tool selection (${language}) — SARVAM_API_KEY not set`,
      jsonPayload: {
        tool: intent.toolName,
        arguments: intent.args,
      },
      status: "simulated",
      timestamp: now,
    },
  ];

  const toolSteps: TraceStep[] = [
    {
      id: makeTraceId("TOOL"),
      stage: "TOOL",
      label: `Execute ${execution.toolName}`,
      latencyMs: toolLatency,
      detail: execution.modifiedOrderId
        ? `Mutated ${execution.modifiedOrderId} (${execution.modifiedFields?.join(", ") ?? ""})`
        : `Read-only lookup via ${execution.toolName}`,
      jsonPayload: execution,
      status: "simulated",
      timestamp: now,
    },
  ];

  return {
    reply,
    mode: "simulated",
    toolExecutions: [execution],
    llmSteps,
    toolSteps,
    ...(fallbackNote ? { fallbackReason: fallbackNote } : {}),
  };
}

async function callSarvamChat(
  apiKey: string,
  messages: SarvamChatMessage[]
): Promise<SarvamChatResponse> {
  const response = await fetchWithTimeout(SARVAM_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-subscription-key": apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "sarvam-105b",
      messages,
      tools: SARVAM_TOOLS,
      tool_choice: "auto",
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Sarvam LLM HTTP ${response.status}: ${errorText}`);
  }

  return (await response.json()) as SarvamChatResponse;
}

export async function runAgentLlm(params: {
  transcript: string;
  language: SupportedLanguage;
  persona: FieldPersona;
  orders: DispatchOrder[];
  overrideKey?: string;
}): Promise<{
  reply: string;
  mode: "live" | "simulated";
  toolExecutions: ToolExecutionRecord[];
  llmSteps: TraceStep[];
  toolSteps: TraceStep[];
  fallbackReason?: string;
}> {
  const { transcript, language, persona, orders, overrideKey } = params;
  const apiKey = getSarvamApiKey(overrideKey);

  if (!apiKey) {
    return runSimulatedAgentLlm(transcript, language, orders);
  }

  const llmSteps: TraceStep[] = [];
  const toolSteps: TraceStep[] = [];
  const toolExecutions: ToolExecutionRecord[] = [];

  try {
    const messages: SarvamChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt(language, persona, orders),
      },
      {
        role: "user",
        content: transcript,
      },
    ];

    const firstStart = performance.now();
    const firstResponse = await callSarvamChat(apiKey, messages);
    const firstLatency = Math.max(1, Math.round(performance.now() - firstStart));
    const assistantMessage = firstResponse.choices?.[0]?.message;

    if (!assistantMessage) {
      throw new Error("Sarvam LLM returned no choices.");
    }

    const toolCalls = assistantMessage.tool_calls ?? [];

    llmSteps.push({
      id: makeTraceId("LLM"),
      stage: "LLM",
      label: "Sarvam-105B Reasoning",
      latencyMs: firstLatency,
      detail:
        toolCalls.length > 0
          ? `Planned ${toolCalls.length} tool call(s): ${toolCalls
              .map((tc) => tc.function.name)
              .join(", ")}`
          : "Generated direct response without tool calls",
      jsonPayload: {
        tool_calls: toolCalls,
        content: assistantMessage.content ?? null,
      },
      status: "ok",
      timestamp: new Date().toISOString(),
    });

    if (toolCalls.length === 0) {
      return {
        reply:
          assistantMessage.content?.trim() ||
          "Order status checked. Please let me know if you need any updates.",
        mode: "live",
        toolExecutions,
        llmSteps,
        toolSteps,
      };
    }

    messages.push({
      role: "assistant",
      content: assistantMessage.content ?? null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const toolNameRaw = tc.function.name;
      const parsedArgs = parseJsonObject(tc.function.arguments);
      const toolStart = performance.now();

      if (!isToolName(toolNameRaw)) {
        const unknownRecord: ToolExecutionRecord = {
          toolName: "get_order_status",
          arguments: parsedArgs,
          result: { ok: false, error: `Unknown tool: ${toolNameRaw}` },
        };
        toolExecutions.push(unknownRecord);
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify(unknownRecord.result),
        });
        continue;
      }

      const execution = executeToolCall(toolNameRaw, parsedArgs);
      const toolLatency = Math.max(1, Math.round(performance.now() - toolStart));
      toolExecutions.push(execution);

      toolSteps.push({
        id: makeTraceId("TOOL"),
        stage: "TOOL",
        label: `Execute ${execution.toolName}`,
        latencyMs: toolLatency,
        detail: execution.modifiedOrderId
          ? `Mutated ${execution.modifiedOrderId} (${execution.modifiedFields?.join(", ") ?? ""})`
          : `Read-only lookup via ${execution.toolName}`,
        jsonPayload: execution,
        status: execution.result.ok === false ? "error" : "ok",
        timestamp: new Date().toISOString(),
      });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(execution.result),
      });
    }

    const secondStart = performance.now();
    const secondResponse = await callSarvamChat(apiKey, messages);
    const secondLatency = Math.max(
      1,
      Math.round(performance.now() - secondStart)
    );
    const finalReply =
      secondResponse.choices?.[0]?.message?.content?.trim() ||
      formatSimulatedReply(language, toolExecutions[0]);

    llmSteps.push({
      id: makeTraceId("LLM"),
      stage: "LLM",
      label: "Sarvam-105B Final Reply",
      latencyMs: secondLatency,
      detail: `Generated concise confirmation in ${language}`,
      jsonPayload: { reply: finalReply },
      status: "ok",
      timestamp: new Date().toISOString(),
    });

    return {
      reply: finalReply,
      mode: "live",
      toolExecutions,
      llmSteps,
      toolSteps,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown LLM error";
    return runSimulatedAgentLlm(transcript, language, orders, message);
  }
}

export async function synthesizeSpeech(
  text: string,
  language: SupportedLanguage,
  forceSimulated = false,
  overrideKey?: string
): Promise<{
  audioBase64: string | null;
  audioMimeType: string;
  latencyMs: number;
  status: "ok" | "simulated" | "error";
  detail: string;
}> {
  const startedAt = performance.now();
  const apiKey = getSarvamApiKey(overrideKey);

  if (!apiKey || forceSimulated) {
    return {
      audioBase64: null,
      audioMimeType: "audio/wav",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      status: "simulated",
      detail: !apiKey
        ? "Simulated Bulbul v3 TTS skipped (SARVAM_API_KEY not set)"
        : "TTS skipped in simulated fallback mode",
    };
  }

  try {
    const clippedText = text.slice(0, 500);
    const response = await fetchWithTimeout(SARVAM_TTS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-subscription-key": apiKey,
      },
      body: JSON.stringify({
        text: clippedText,
        target_language_code: language,
        language_code: language,
        model: "bulbul:v3",
        speaker: "shubh",
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Sarvam TTS HTTP ${response.status}: ${errorText}`);
    }

    const data = (await response.json()) as SarvamTtsResponse;
    const audioBase64 = data.audios?.[0] ?? null;

    return {
      audioBase64,
      audioMimeType: "audio/wav",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      status: audioBase64 ? "ok" : "error",
      detail: audioBase64
        ? `Bulbul v3 synthesized WAV (${language}, speaker: shubh)`
        : "Bulbul v3 returned no audio payload",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown TTS error";
    return {
      audioBase64: null,
      audioMimeType: "audio/wav",
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      status: "error",
      detail: `TTS degraded gracefully: ${message}`,
    };
  }
}
