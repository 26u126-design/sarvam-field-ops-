"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Database,
  MapPin,
  Package,
  PackagePlus,
  Search,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { DispatchOrder, OrderStatus, TraceStep } from "@/types/field-ops";
import type { NewOrderInput } from "@/lib/orders-store";

interface RightOpsDashboardProps {
  orders: DispatchOrder[];
  highlightedOrderId: string | null;
  highlightedFields: Array<keyof DispatchOrder>;
  trace: TraceStep[];
  totalLatencyMs: number | null;
  onAddOrder: (order: NewOrderInput) => Promise<void>;
  onLoadSample: () => Promise<void>;
  onMarkDelivered: (id: string) => Promise<void>;
  onDeleteOrder: (id: string) => Promise<void>;
}

const STATUS_STYLE: Record<OrderStatus, string> = {
  "Out for Delivery": "border-sky-500/30 bg-sky-500/15 text-sky-300",
  "Pending Dispatch": "border-amber-500/30 bg-amber-500/15 text-amber-300",
  Rescheduled: "border-violet-500/30 bg-violet-500/15 text-violet-300",
  "Damage Reported": "border-rose-500/30 bg-rose-500/15 text-rose-300",
  Delivered: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
};

const STAGE_BADGE: Record<TraceStep["stage"], string> = {
  STT: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  LLM: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  TOOL: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  STATE: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  TTS: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
};

const TRACE_STATUS_BADGE: Record<TraceStep["status"], string> = {
  ok: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  simulated: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  error: "border-rose-500/30 bg-rose-500/15 text-rose-300",
};

const FILTER_OPTIONS: Array<"All" | OrderStatus> = [
  "All",
  "Pending Dispatch",
  "Out for Delivery",
  "Damage Reported",
  "Rescheduled",
  "Delivered",
];

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Just now";
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function RightOpsDashboard({
  orders,
  highlightedOrderId,
  highlightedFields,
  trace,
  totalLatencyMs,
  onAddOrder,
  onLoadSample,
  onMarkDelivered,
  onDeleteOrder,
}: RightOpsDashboardProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"All" | OrderStatus>("All");
  const [expandedTraceIds, setExpandedTraceIds] = useState<
    Record<string, boolean>
  >({});
  const [copiedTraceId, setCopiedTraceId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const [formState, setFormState] = useState({
    id: "",
    customerName: "",
    shopName: "",
    locality: "",
    items: "",
    boxCount: "6",
    deliverySlot: "2:00 PM - 4:00 PM",
  });

  const kpis = useMemo(() => {
    const totalBoxes = orders.reduce((acc, o) => acc + o.boxCount, 0);
    const damageAlerts = orders.filter(
      (o) => o.status === "Damage Reported" || o.damageNotes !== "None"
    ).length;
    const rescheduledOrDelivered = orders.filter(
      (o) => o.status === "Rescheduled" || o.status === "Delivered"
    ).length;
    return {
      activeOrders: orders.length,
      totalBoxes,
      damageAlerts,
      rescheduledOrDelivered,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== "All" && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.shopName.toLowerCase().includes(q) ||
        order.locality.toLowerCase().includes(q) ||
        order.items.toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, statusFilter]);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.customerName.trim() || !formState.locality.trim()) return;
    await onAddOrder({
      id: formState.id.trim() || undefined,
      customerName: formState.customerName,
      shopName: formState.shopName || "Partner Kirana",
      locality: formState.locality,
      items: formState.items || "Assorted Goods",
      boxCount: Number(formState.boxCount) || 1,
      deliverySlot: formState.deliverySlot || "2:00 PM - 4:00 PM",
    });
    setFormState({
      id: "",
      customerName: "",
      shopName: "",
      locality: "",
      items: "",
      boxCount: "6",
      deliverySlot: "2:00 PM - 4:00 PM",
    });
    setShowAddForm(false);
  };

  const handleCopyJson = async (stepId: string, payload: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedTraceId(stepId);
      setTimeout(() => {
        setCopiedTraceId((curr) => (curr === stepId ? null : curr));
      }, 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const isFieldFlashing = (orderId: string, field: keyof DispatchOrder) =>
    highlightedOrderId === orderId && highlightedFields.includes(field);

  return (
    <section className="flex h-full flex-col gap-4">
      {/* Fleet KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="glass-panel rounded-xl px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Active Orders</span>
            <Package className="h-3.5 w-3.5 text-orange-400" />
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-white">
            {kpis.activeOrders}
          </p>
        </div>
        <div className="glass-panel rounded-xl px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Total Boxes</span>
            <Boxes className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-white">
            {kpis.totalBoxes}
          </p>
        </div>
        <div className="glass-panel rounded-xl px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Damage Alerts</span>
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <p
            className={`mt-1 font-mono text-lg font-bold ${
              kpis.damageAlerts > 0 ? "text-rose-300" : "text-white"
            }`}
          >
            {kpis.damageAlerts}
          </p>
        </div>
        <div className="glass-panel rounded-xl px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Resched / Done</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-emerald-300">
            {kpis.rescheduledOrDelivered}
          </p>
        </div>
      </div>

      {/* Live Dispatch Queue */}
      <div className="glass-panel flex min-h-0 flex-1 flex-col rounded-2xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Live Dispatch Queue
            </h2>
            <p className="text-[11px] text-slate-400">
              {filteredOrders.length} of {orders.length}{" "}
              {orders.length === 1 ? "order" : "orders"} shown · Mutated in real
              time by Sarvam-105B tool calls
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
          >
            {showAddForm ? (
              <>
                <X className="h-3.5 w-3.5" /> Cancel
              </>
            ) : (
              <>
                <PackagePlus className="h-3.5 w-3.5" /> Add Order
              </>
            )}
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateOrder}
            className="mb-4 grid grid-cols-1 gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5 sm:grid-cols-3"
          >
            <input
              type="text"
              value={formState.id}
              onChange={(e) => setFormState({ ...formState, id: e.target.value })}
              placeholder="Order # (optional, e.g. #101)"
              className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <input
              type="text"
              required
              value={formState.customerName}
              onChange={(e) =>
                setFormState({ ...formState, customerName: e.target.value })
              }
              placeholder="Customer name *"
              className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <input
              type="text"
              value={formState.shopName}
              onChange={(e) =>
                setFormState({ ...formState, shopName: e.target.value })
              }
              placeholder="Shop / Kirana name"
              className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <input
              type="text"
              required
              value={formState.locality}
              onChange={(e) =>
                setFormState({ ...formState, locality: e.target.value })
              }
              placeholder="Delivery locality *"
              className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <input
              type="text"
              value={formState.items}
              onChange={(e) =>
                setFormState({ ...formState, items: e.target.value })
              }
              placeholder="Items (e.g. 12x Milk Crates)"
              className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <input
              type="text"
              value={formState.deliverySlot}
              onChange={(e) =>
                setFormState({ ...formState, deliverySlot: e.target.value })
              }
              placeholder="Slot (e.g. 2:00 PM - 4:00 PM)"
              className="rounded-lg border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <div className="flex gap-2 sm:col-span-3">
              <input
                type="number"
                min={1}
                value={formState.boxCount}
                onChange={(e) =>
                  setFormState({ ...formState, boxCount: e.target.value })
                }
                placeholder="Boxes"
                className="w-24 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
              <button
                type="submit"
                className="flex-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Create Dispatch Order
              </button>
            </div>
          </form>
        )}

        {/* Search & Status Filters */}
        {orders.length > 0 && (
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-[230px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search #ID, shop, locality..."
                className="w-full rounded-lg border border-white/10 bg-black/40 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-orange-400/60 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {FILTER_OPTIONS.map((filter) => {
                const active = statusFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setStatusFilter(filter)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                      active
                        ? "border-orange-400/50 bg-orange-500/20 text-orange-200"
                        : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.07] hover:text-slate-200"
                    }`}
                  >
                    {filter}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="min-h-[160px] flex-1 overflow-y-auto pr-1">
          {orders.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/25 px-6 py-8 text-center">
              <Package className="mb-2.5 h-7 w-7 text-slate-500" />
              <p className="text-sm font-medium text-slate-200">
                No active dispatch orders yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-400">
                Click <span className="text-emerald-300">+ Add Order</span>, load
                a sample fleet, or say{" "}
                <span className="text-orange-300">
                  &ldquo;Create order #101 for Ananya at Indiranagar...&rdquo;
                </span>
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void onLoadSample()}
                  className="flex items-center gap-1.5 rounded-xl border border-orange-400/40 bg-orange-500/15 px-3.5 py-1.5 text-xs font-semibold text-orange-200 transition hover:bg-orange-500/25"
                >
                  <Database className="h-3.5 w-3.5" />
                  Load Sample Fleet
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.1]"
                >
                  <PackagePlus className="h-3.5 w-3.5 text-emerald-400" />
                  Add Custom Order
                </button>
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/20 p-6 text-center">
              <p className="text-xs font-medium text-slate-300">
                No orders match &ldquo;{searchQuery || statusFilter}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("All");
                }}
                className="mt-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-slate-300 hover:bg-white/10"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredOrders.map((order) => {
                const isCardHighlighted = highlightedOrderId === order.id;
                const isBusy = busyOrderId === order.id;
                return (
                  <article
                    key={order.id}
                    className={`flex flex-col justify-between rounded-xl border p-3.5 transition-all duration-500 ${
                      isCardHighlighted
                        ? "border-emerald-400/60 bg-emerald-500/10 ring-1 ring-emerald-400/40"
                        : "border-white/[0.08] bg-white/[0.03]"
                    }`}
                  >
                    <div>
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-orange-300">
                              {order.id}
                            </span>
                            <span className="truncate text-xs font-semibold text-white">
                              {order.shopName}
                            </span>
                          </div>
                          <p className="truncate text-[11px] text-slate-400">
                            {order.customerName}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            STATUS_STYLE[order.status]
                          } ${
                            isFieldFlashing(order.id, "status")
                              ? "animate-pulse"
                              : ""
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div
                          className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 ${
                            isFieldFlashing(order.id, "locality")
                              ? "bg-emerald-500/20 text-emerald-200"
                              : "text-slate-300"
                          }`}
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                          <span className="truncate">{order.locality}</span>
                        </div>

                        <div
                          className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 ${
                            isFieldFlashing(order.id, "deliverySlot")
                              ? "bg-emerald-500/20 text-emerald-200"
                              : "text-slate-300"
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                          <span className="truncate">{order.deliverySlot}</span>
                        </div>

                        <div
                          className={`flex items-center justify-between rounded-md px-1.5 py-0.5 ${
                            isFieldFlashing(order.id, "boxCount")
                              ? "bg-emerald-500/20 text-emerald-200"
                              : "text-slate-400"
                          }`}
                        >
                          <span className="truncate">{order.items}</span>
                          <span className="ml-2 shrink-0 font-mono text-[11px] font-semibold text-white">
                            {order.boxCount} boxes
                          </span>
                        </div>

                        {(order.damageNotes !== "None" ||
                          (order.refundStatus &&
                            order.refundStatus !== "None")) && (
                          <div
                            className={`flex items-center justify-between gap-2 rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 ${
                              isFieldFlashing(order.id, "damageNotes")
                                ? "animate-pulse"
                                : ""
                            }`}
                          >
                            <span className="flex items-center gap-1 truncate">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              {order.damageNotes}
                            </span>
                            {order.refundStatus &&
                              order.refundStatus !== "None" && (
                                <span className="shrink-0 font-mono text-[10px] text-amber-300">
                                  Refund: {order.refundStatus}
                                </span>
                              )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Footer: updatedAt + Quick Actions */}
                    <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2 text-[10px] text-slate-500">
                      <span className="font-mono">
                        Updated {formatUpdatedAt(order.updatedAt)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {order.status !== "Delivered" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyOrderId(order.id);
                              try {
                                await onMarkDelivered(order.id);
                              } finally {
                                setBusyOrderId(null);
                              }
                            }}
                            className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-40"
                            title="Mark Delivered"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Delivered
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyOrderId(order.id);
                            try {
                              await onDeleteOrder(order.id);
                            } finally {
                              setBusyOrderId(null);
                            }
                          }}
                          className="rounded-md border border-white/10 bg-white/[0.04] p-1 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                          aria-label={`Delete order ${order.id}`}
                          title={`Delete ${order.id}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Agent Execution Trace & Telemetry */}
      <div className="glass-panel flex flex-col rounded-2xl p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Agent Execution Trace
            </h2>
          </div>
          {totalLatencyMs !== null && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300">
              Total: {totalLatencyMs} ms
            </span>
          )}
        </div>

        <div className="max-h-[220px] space-y-2 overflow-y-auto font-mono text-xs pr-1">
          {trace.length === 0 ? (
            <p className="rounded-xl border border-white/[0.06] bg-black/30 p-4 text-center text-[11px] text-slate-500">
              Waiting for first voice or text turn...
            </p>
          ) : (
            trace.map((step) => {
              const expanded = Boolean(expandedTraceIds[step.id]);
              const hasPayload = step.jsonPayload !== undefined;
              const isCopied = copiedTraceId === step.id;
              return (
                <div
                  key={step.id}
                  className="rounded-xl border border-white/[0.07] bg-black/40 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                          STAGE_BADGE[step.stage]
                        }`}
                      >
                        {step.stage}
                      </span>
                      <span className="truncate font-semibold text-slate-200">
                        {step.label}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${
                          TRACE_STATUS_BADGE[step.status]
                        }`}
                      >
                        {step.status}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] text-slate-400">
                        {step.latencyMs} ms
                      </span>
                      {hasPayload && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyJson(step.id, step.jsonPayload)
                            }
                            className="rounded p-0.5 text-slate-400 transition hover:text-white"
                            aria-label="Copy trace JSON"
                            title="Copy JSON"
                          >
                            {isCopied ? (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraceIds((prev) => ({
                                ...prev,
                                [step.id]: !prev[step.id],
                              }))
                            }
                            className="text-slate-400 hover:text-white"
                            aria-label="Toggle trace JSON"
                          >
                            {expanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {step.detail}
                  </p>
                  {expanded && hasPayload && (
                    <pre className="mt-2 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/60 p-2 text-[10px] text-emerald-300">
                      {JSON.stringify(step.jsonPayload, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
