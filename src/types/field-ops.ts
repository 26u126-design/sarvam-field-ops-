export type SupportedLanguage = "ta-IN" | "hi-IN" | "kn-IN" | "en-IN";

export type FieldPersona = "driver" | "shopkeeper";

export type OrderStatus =
  | "Out for Delivery"
  | "Pending Dispatch"
  | "Rescheduled"
  | "Damage Reported"
  | "Delivered";

export interface DispatchOrder {
  id: string; // e.g., "#101"
  customerName: string;
  shopName: string;
  locality: string;
  items: string;
  boxCount: number;
  status: OrderStatus;
  deliverySlot: string;
  damageNotes: string;
  refundStatus?: "None" | "Pending" | "Logged";
  updatedAt: string;
}

export type ToolName =
  | "create_dispatch_order"
  | "update_delivery_address"
  | "log_damaged_items"
  | "reschedule_delivery_slot"
  | "get_order_status";

export interface CreateDispatchOrderArgs {
  order_id?: string;
  customer_name: string;
  shop_name: string;
  locality: string;
  items: string;
  box_count: number;
  delivery_slot?: string;
}

export interface UpdateDeliveryAddressArgs {
  order_id: string;
  new_locality: string;
  reason?: string;
}

export interface LogDamagedItemsArgs {
  order_id: string;
  damaged_quantity: number;
  damage_note: string;
  log_refund?: boolean;
}

export interface RescheduleDeliverySlotArgs {
  order_id: string;
  new_slot: string;
  reason?: string;
}

export interface GetOrderStatusArgs {
  order_id: string;
}

export type ToolArguments =
  | CreateDispatchOrderArgs
  | UpdateDeliveryAddressArgs
  | LogDamagedItemsArgs
  | RescheduleDeliverySlotArgs
  | GetOrderStatusArgs;

export interface ToolExecutionRecord {
  toolName: ToolName;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  modifiedOrderId?: string;
  modifiedFields?: Array<keyof DispatchOrder>;
}

export interface TraceStep {
  id: string;
  stage: "STT" | "LLM" | "TOOL" | "STATE" | "TTS";
  label: string;
  latencyMs: number;
  detail: string;
  jsonPayload?: unknown;
  status: "ok" | "simulated" | "error";
  timestamp: string;
}

export interface AgentTurnResponse {
  ok: boolean;
  mode: "live" | "simulated";
  missingApiKey: boolean;
  language: SupportedLanguage;
  persona: FieldPersona;
  userTranscript: string;
  agentReply: string;
  audioBase64: string | null;
  audioMimeType: string;
  orders: DispatchOrder[];
  modifiedOrderId: string | null;
  modifiedFields: Array<keyof DispatchOrder>;
  toolExecutions: ToolExecutionRecord[];
  trace: TraceStep[];
  totalLatencyMs: number;
  fallbackReason?: string;
  error?: string;
}

export interface OrdersApiResponse {
  orders: DispatchOrder[];
  hasApiKey: boolean;
  error?: string;
}

export interface UserProfile {
  name: string;
  email: string;
  avatarUrl?: string;
  provider: "google" | "local";
}
