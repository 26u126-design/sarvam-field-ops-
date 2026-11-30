import { NextRequest, NextResponse } from "next/server";
import {
  addOrder,
  clearOrders,
  deleteOrder,
  getOrders,
  loadSampleOrders,
  updateOrderStatus,
} from "@/lib/orders-store";
import { hasSarvamApiKey } from "@/lib/sarvam-client";
import type { OrderStatus, OrdersApiResponse } from "@/types/field-ops";

const VALID_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "Out for Delivery",
  "Pending Dispatch",
  "Rescheduled",
  "Damage Reported",
  "Delivered",
]);

export async function GET(
  req: NextRequest
): Promise<NextResponse<OrdersApiResponse>> {
  const headerKey = req.headers.get("x-sarvam-api-key") ?? undefined;
  return NextResponse.json({
    orders: getOrders(),
    hasApiKey: hasSarvamApiKey(headerKey),
  });
}

export async function POST(
  req: NextRequest
): Promise<NextResponse<OrdersApiResponse>> {
  const headerKey = req.headers.get("x-sarvam-api-key") ?? undefined;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: "Invalid JSON payload.",
      },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: "Request body must be a JSON object.",
      },
      { status: 400 }
    );
  }

  const payload = body as Record<string, unknown>;

  if (payload.action === "clear") {
    clearOrders();
  } else if (payload.action === "loadSample") {
    loadSampleOrders();
  } else if (
    typeof payload.customerName === "string" &&
    payload.customerName.trim().length > 0
  ) {
    addOrder({
      id: typeof payload.id === "string" ? payload.id : undefined,
      customerName: payload.customerName,
      shopName:
        typeof payload.shopName === "string" ? payload.shopName : "Partner Store",
      locality:
        typeof payload.locality === "string" ? payload.locality : "Bengaluru",
      items:
        typeof payload.items === "string" ? payload.items : "Standard Dispatch",
      boxCount:
        typeof payload.boxCount === "number"
          ? payload.boxCount
          : Number(payload.boxCount ?? 1),
      deliverySlot:
        typeof payload.deliverySlot === "string"
          ? payload.deliverySlot
          : undefined,
    });
  } else {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error:
          "Unknown action or missing required 'customerName' field.",
      },
      { status: 400 }
    );
  }

  return NextResponse.json({
    orders: getOrders(),
    hasApiKey: hasSarvamApiKey(headerKey),
  });
}

export async function PATCH(
  req: NextRequest
): Promise<NextResponse<OrdersApiResponse>> {
  const headerKey = req.headers.get("x-sarvam-api-key") ?? undefined;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: "Invalid JSON payload.",
      },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: "Request body must be a JSON object.",
      },
      { status: 400 }
    );
  }

  const payload = body as Record<string, unknown>;
  const id = typeof payload.id === "string" ? payload.id.trim() : "";
  const status = payload.status as OrderStatus;

  if (!id || !VALID_STATUSES.has(status)) {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: "Provide valid 'id' and 'status' fields.",
      },
      { status: 400 }
    );
  }

  const updated = updateOrderStatus(id, status);
  if (!updated) {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: `Order ${id} not found.`,
      },
      { status: 404 }
    );
  }

  return NextResponse.json({
    orders: getOrders(),
    hasApiKey: hasSarvamApiKey(headerKey),
  });
}

export async function DELETE(
  req: NextRequest
): Promise<NextResponse<OrdersApiResponse>> {
  const headerKey = req.headers.get("x-sarvam-api-key") ?? undefined;
  let id = req.nextUrl.searchParams.get("id")?.trim() ?? "";

  if (!id) {
    try {
      const body = (await req.json()) as Record<string, unknown>;
      if (typeof body?.id === "string") {
        id = body.id.trim();
      }
    } catch {
      // No JSON body provided
    }
  }

  if (!id) {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: "Provide an order 'id' via query param or JSON body.",
      },
      { status: 400 }
    );
  }

  const removed = deleteOrder(id);
  if (!removed) {
    return NextResponse.json(
      {
        orders: getOrders(),
        hasApiKey: hasSarvamApiKey(headerKey),
        error: `Order ${id} not found.`,
      },
      { status: 404 }
    );
  }

  return NextResponse.json({
    orders: getOrders(),
    hasApiKey: hasSarvamApiKey(headerKey),
  });
}
