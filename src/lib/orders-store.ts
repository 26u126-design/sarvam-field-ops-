import fs from "node:fs";
import path from "node:path";
import type {
  DispatchOrder,
  OrderStatus,
  ToolExecutionRecord,
  ToolName,
} from "@/types/field-ops";

declare global {
  var __sarvamFieldOpsOrders: DispatchOrder[] | undefined;
}

const DATA_DIR = path.join(process.cwd(), "data");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");

function loadFromDisk(): DispatchOrder[] {
  try {
    if (fs.existsSync(ORDERS_FILE)) {
      const raw = fs.readFileSync(ORDERS_FILE, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as DispatchOrder[];
      }
    }
  } catch {
    // Fall back to empty queue if file is unreadable
  }
  return [];
}

function persistStore(store: DispatchOrder[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ORDERS_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Ignore disk write errors in read-only environments
  }
}

function getStore(): DispatchOrder[] {
  if (!globalThis.__sarvamFieldOpsOrders) {
    globalThis.__sarvamFieldOpsOrders = loadFromDisk();
  }
  return globalThis.__sarvamFieldOpsOrders;
}

export function getOrders(): DispatchOrder[] {
  return getStore().map((order) => ({ ...order }));
}

export function clearOrders(): DispatchOrder[] {
  globalThis.__sarvamFieldOpsOrders = [];
  persistStore(globalThis.__sarvamFieldOpsOrders);
  return getOrders();
}

export function normalizeOrderId(id: string): string {
  const digits = id.replace(/[^0-9]/g, "");
  if (digits.length > 0) {
    return `#${digits}`;
  }
  const trimmed = id.trim();
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

export interface NewOrderInput {
  id?: string;
  customerName: string;
  shopName: string;
  locality: string;
  items: string;
  boxCount: number;
  deliverySlot?: string;
}

export function addOrder(
  input: NewOrderInput,
  options?: { allowOverwrite?: boolean }
): DispatchOrder {
  const store = getStore();
  const nextNum =
    store.reduce((max, o) => {
      const n = Number.parseInt(o.id.replace(/[^0-9]/g, ""), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 100) + 1;

  const requestedId = input.id?.trim() ? normalizeOrderId(input.id) : "";
  const existingIdx = requestedId
    ? store.findIndex((o) => o.id === requestedId)
    : -1;

  const orderId =
    requestedId && (existingIdx === -1 || options?.allowOverwrite)
      ? requestedId
      : `#${nextNum}`;

  const created: DispatchOrder = {
    id: orderId,
    customerName: input.customerName.trim() || "Walk-in Customer",
    shopName: input.shopName.trim() || "Partner Kirana",
    locality: input.locality.trim() || "Bengaluru",
    items: input.items.trim() || "Assorted Goods",
    boxCount: Math.max(1, Math.round(input.boxCount || 1)),
    status: "Pending Dispatch",
    deliverySlot: input.deliverySlot?.trim() || "2:00 PM - 4:00 PM",
    damageNotes: "None",
    refundStatus: "None",
    updatedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0 && options?.allowOverwrite) {
    store[existingIdx] = created;
  } else {
    store.unshift(created);
  }
  persistStore(store);
  return { ...created };
}

export function updateOrderStatus(
  rawOrderId: string,
  status: OrderStatus
): DispatchOrder | null {
  const store = getStore();
  const idx = findOrderIndex(store, rawOrderId);
  if (idx === -1) return null;
  store[idx].status = status;
  store[idx].updatedAt = new Date().toISOString();
  persistStore(store);
  return { ...store[idx] };
}

export function deleteOrder(rawOrderId: string): boolean {
  const store = getStore();
  const idx = findOrderIndex(store, rawOrderId);
  if (idx === -1) return false;
  store.splice(idx, 1);
  persistStore(store);
  return true;
}

export function loadSampleOrders(): DispatchOrder[] {
  const now = new Date().toISOString();
  const samples: DispatchOrder[] = [
    {
      id: "#101",
      customerName: "Ananya Rao",
      shopName: "Nandini Fresh Mart",
      locality: "Indiranagar 100ft Rd",
      items: "8x Fresh Milk Crates",
      boxCount: 8,
      status: "Pending Dispatch",
      deliverySlot: "2:00 PM - 4:00 PM",
      damageNotes: "None",
      refundStatus: "None",
      updatedAt: now,
    },
    {
      id: "#102",
      customerName: "Karthik Nair",
      shopName: "Sri Balaji Kirana",
      locality: "HSR Layout Sector 2",
      items: "12x Cooking Oil & Atta",
      boxCount: 12,
      status: "Out for Delivery",
      deliverySlot: "3:00 PM - 5:00 PM",
      damageNotes: "None",
      refundStatus: "None",
      updatedAt: now,
    },
    {
      id: "#103",
      customerName: "Ramesh Sharma",
      shopName: "Sharma Provision Store",
      locality: "Whitefield Main Rd",
      items: "6x Beverage Cartons",
      boxCount: 6,
      status: "Pending Dispatch",
      deliverySlot: "4:00 PM - 6:00 PM",
      damageNotes: "None",
      refundStatus: "None",
      updatedAt: now,
    },
    {
      id: "#104",
      customerName: "Lakshmi Devi",
      shopName: "Lakshmi Super Bazaar",
      locality: "Jayanagar 4th Block",
      items: "10x Rice & Pulses Sacks",
      boxCount: 10,
      status: "Out for Delivery",
      deliverySlot: "1:00 PM - 3:00 PM",
      damageNotes: "None",
      refundStatus: "None",
      updatedAt: now,
    },
  ];
  const store = getStore();
  for (let i = samples.length - 1; i >= 0; i--) {
    const sample = samples[i];
    if (!store.some((existing) => existing.id === sample.id)) {
      store.unshift(sample);
    }
  }
  persistStore(store);
  return getOrders();
}

function findOrderIndex(orders: DispatchOrder[], rawOrderId: string): number {
  const normalized = normalizeOrderId(rawOrderId);
  return orders.findIndex((order) => order.id === normalized);
}

export function executeToolCall(
  name: ToolName,
  args: Record<string, unknown>
): ToolExecutionRecord {
  const store = getStore();

  if (name === "create_dispatch_order") {
    const created = addOrder({
      id: typeof args.order_id === "string" ? args.order_id : undefined,
      customerName: String(args.customer_name ?? "Customer"),
      shopName: String(args.shop_name ?? "Kirana Store"),
      locality: String(args.locality ?? "Bengaluru"),
      items: String(args.items ?? "Standard Dispatch"),
      boxCount: Number(args.box_count ?? 1),
      deliverySlot:
        typeof args.delivery_slot === "string" ? args.delivery_slot : undefined,
    });
    return {
      toolName: name,
      arguments: args,
      result: {
        ok: true,
        orderId: created.id,
        status: created.status,
      },
      modifiedOrderId: created.id,
      modifiedFields: [
        "id",
        "customerName",
        "shopName",
        "locality",
        "items",
        "boxCount",
        "status",
        "deliverySlot",
        "updatedAt",
      ],
    };
  }

  const rawId = typeof args.order_id === "string" ? args.order_id : "";
  const idx = findOrderIndex(store, rawId);

  if (idx === -1) {
    return {
      toolName: name,
      arguments: args,
      result: {
        ok: false,
        error: `Order ${normalizeOrderId(rawId || "unknown")} not found in active dispatch queue. Add an order first or create one by voice.`,
      },
    };
  }

  const target = store[idx];
  const now = new Date().toISOString();

  switch (name) {
    case "update_delivery_address": {
      const newLocality =
        typeof args.new_locality === "string" && args.new_locality.trim()
          ? args.new_locality.trim()
          : target.locality;
      const previousLocality = target.locality;
      const modifiedFields: Array<keyof DispatchOrder> = [
        "locality",
        "updatedAt",
      ];

      target.locality = newLocality;
      if (target.status === "Pending Dispatch") {
        target.status = "Out for Delivery";
        modifiedFields.push("status");
      }
      target.updatedAt = now;
      persistStore(store);

      return {
        toolName: name,
        arguments: args,
        result: {
          ok: true,
          orderId: target.id,
          previousLocality,
          newLocality,
          status: target.status,
        },
        modifiedOrderId: target.id,
        modifiedFields,
      };
    }

    case "log_damaged_items": {
      const rawQty =
        typeof args.damaged_quantity === "number"
          ? args.damaged_quantity
          : Number(args.damaged_quantity ?? 0);
      const validQty =
        Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 0;
      const damageNote =
        typeof args.damage_note === "string" && args.damage_note.trim()
          ? args.damage_note.trim()
          : `${validQty > 0 ? validQty : 1} box(es) reported damaged`;
      const logRefund = Boolean(args.log_refund);

      const previousBoxCount = target.boxCount;
      if (validQty > 0) {
        target.boxCount = Math.max(0, target.boxCount - validQty);
      }
      target.damageNotes = damageNote;
      target.status = "Damage Reported";
      if (logRefund) {
        target.refundStatus = "Logged";
      }
      target.updatedAt = now;
      persistStore(store);

      const modifiedFields: Array<keyof DispatchOrder> = [
        "damageNotes",
        "status",
        "refundStatus",
        "updatedAt",
      ];
      if (validQty > 0 && target.boxCount !== previousBoxCount) {
        modifiedFields.push("boxCount");
      }

      return {
        toolName: name,
        arguments: args,
        result: {
          ok: true,
          orderId: target.id,
          damagedQuantity: validQty > 0 ? validQty : 1,
          previousBoxCount,
          updatedBoxCount: target.boxCount,
          remainingBoxCount: target.boxCount,
          damageNotes: target.damageNotes,
          status: target.status,
          refundStatus: target.refundStatus,
        },
        modifiedOrderId: target.id,
        modifiedFields,
      };
    }

    case "reschedule_delivery_slot": {
      const newSlot =
        typeof args.new_slot === "string" && args.new_slot.trim()
          ? args.new_slot.trim()
          : target.deliverySlot;
      const previousSlot = target.deliverySlot;

      target.deliverySlot = newSlot;
      target.status = "Rescheduled";
      target.updatedAt = now;
      persistStore(store);

      return {
        toolName: name,
        arguments: args,
        result: {
          ok: true,
          orderId: target.id,
          previousSlot,
          newSlot: target.deliverySlot,
          status: target.status,
        },
        modifiedOrderId: target.id,
        modifiedFields: ["deliverySlot", "status", "updatedAt"],
      };
    }

    case "get_order_status": {
      return {
        toolName: name,
        arguments: args,
        result: {
          ok: true,
          order: { ...target },
        },
      };
    }
  }
}
