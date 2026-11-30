"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  KeyRound,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { AuthKeyModal } from "@/components/AuthKeyModal";
import { LeftVoicePanel, type TranscriptTurn } from "@/components/LeftVoicePanel";
import { RightOpsDashboard } from "@/components/RightOpsDashboard";
import type { NewOrderInput } from "@/lib/orders-store";
import type {
  AgentTurnResponse,
  DispatchOrder,
  FieldPersona,
  OrdersApiResponse,
  SupportedLanguage,
  TraceStep,
  UserProfile,
} from "@/types/field-ops";

const STORAGE_USER_KEY = "sarvam_ops_user";
const STORAGE_API_KEY = "sarvam_ops_api_key";

export default function Home() {
  const [orders, setOrders] = useState<DispatchOrder[]>([]);
  const [serverHasApiKey, setServerHasApiKey] = useState(false);
  const [userApiKey, setUserApiKey] = useState("");
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [language, setLanguage] = useState<SupportedLanguage>("ta-IN");
  const [persona, setPersona] = useState<FieldPersona>("driver");
  const [isProcessing, setIsProcessing] = useState(false);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [latestTrace, setLatestTrace] = useState<TraceStep[]>([]);
  const [totalLatencyMs, setTotalLatencyMs] = useState<number | null>(null);
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(
    null
  );
  const [highlightedFields, setHighlightedFields] = useState<
    Array<keyof DispatchOrder>
  >([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [liveKeyWarning, setLiveKeyWarning] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const buildHeaders = useCallback(
    (keyOverride?: string, includeJson = false): HeadersInit | undefined => {
      const activeKey = (keyOverride ?? userApiKey).trim();
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers["Content-Type"] = "application/json";
      }
      if (activeKey) {
        headers["x-sarvam-api-key"] = activeKey;
      }
      return Object.keys(headers).length > 0 ? headers : undefined;
    },
    [userApiKey]
  );

  const fetchOrders = useCallback(
    async (keyOverride?: string) => {
      try {
        const res = await fetch("/api/orders", {
          cache: "no-store",
          headers: buildHeaders(keyOverride),
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => null)) as
            | OrdersApiResponse
            | null;
          setErrorBanner(
            errData?.error ?? `Failed to load dispatch queue (HTTP ${res.status}).`
          );
          return;
        }
        const data = (await res.json()) as OrdersApiResponse;
        setOrders(data.orders);
        setServerHasApiKey(data.hasApiKey);
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? `Network error loading orders: ${err.message}`
            : "Network error loading orders."
        );
      }
    },
    [buildHeaders]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      let savedKey = "";
      try {
        savedKey = localStorage.getItem(STORAGE_API_KEY) ?? "";
        if (savedKey) setUserApiKey(savedKey);
        const savedUser = localStorage.getItem(STORAGE_USER_KEY);
        if (savedUser) {
          setUserProfile(JSON.parse(savedUser) as UserProfile);
        }
      } catch {
        // Ignore storage errors
      }
      void fetchOrders(savedKey);
    }, 0);

    return () => {
      clearTimeout(timer);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (clearConfirmTimerRef.current) clearTimeout(clearConfirmTimerRef.current);
    };
    // Run exactly once on mount; key updates call fetchOrders explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveUser = (user: UserProfile | null) => {
    setUserProfile(user);
    try {
      if (user) {
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_USER_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleSaveApiKey = (key: string) => {
    setUserApiKey(key);
    setLiveKeyWarning(null);
    setErrorBanner(null);
    try {
      if (key) {
        localStorage.setItem(STORAGE_API_KEY, key);
      } else {
        localStorage.removeItem(STORAGE_API_KEY);
      }
    } catch {
      // Ignore storage errors
    }
    void fetchOrders(key);
  };

  const applyAgentResponse = useCallback((data: AgentTurnResponse) => {
    setOrders(data.orders);
    setLatestTrace(data.trace);
    setTotalLatencyMs(data.totalLatencyMs);

    if (data.fallbackReason) {
      setLiveKeyWarning(
        `Live Sarvam API failed (${data.fallbackReason}). Running in Simulated fallback mode.`
      );
    } else if (data.mode === "live") {
      setLiveKeyWarning(null);
    }

    const newTurn: TranscriptTurn = {
      id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      language: data.language,
      persona: data.persona,
      userTranscript: data.userTranscript,
      agentReply: data.agentReply,
      audioBase64: data.audioBase64,
      audioMimeType: data.audioMimeType,
      mode: data.mode,
      totalLatencyMs: data.totalLatencyMs,
      trace: data.trace,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    };
    setTurns((prev) => [newTurn, ...prev]);

    if (data.modifiedOrderId) {
      setHighlightedOrderId(data.modifiedOrderId);
      setHighlightedFields(data.modifiedFields);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedOrderId(null);
        setHighlightedFields([]);
      }, 3000);
    }
  }, []);

  const handleSendText = useCallback(
    async (text: string, overrideLanguage?: SupportedLanguage) => {
      const targetLang = overrideLanguage ?? language;
      if (overrideLanguage && overrideLanguage !== language) {
        setLanguage(overrideLanguage);
      }
      setIsProcessing(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: buildHeaders(undefined, true),
          body: JSON.stringify({
            text,
            language: targetLang,
            persona,
          }),
        });
        const data = (await res.json()) as AgentTurnResponse;
        if (res.ok && data.ok) {
          applyAgentResponse(data);
        } else {
          setErrorBanner(
            data.error ?? `Agent command failed (HTTP ${res.status}).`
          );
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? `Failed to reach agent API: ${err.message}`
            : "Failed to reach agent API."
        );
      } finally {
        setIsProcessing(false);
      }
    },
    [applyAgentResponse, buildHeaders, language, persona]
  );

  const handleSendAudio = useCallback(
    async (blob: Blob, fileName: string) => {
      setIsProcessing(true);
      setErrorBanner(null);
      try {
        const formData = new FormData();
        formData.append("audio", blob, fileName);
        formData.append("language", language);
        formData.append("persona", persona);

        const res = await fetch("/api/agent", {
          method: "POST",
          headers: buildHeaders(),
          body: formData,
        });
        const data = (await res.json()) as AgentTurnResponse;
        if (res.ok && data.ok) {
          applyAgentResponse(data);
        } else {
          setErrorBanner(
            data.error ?? `Voice turn failed (HTTP ${res.status}).`
          );
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? `Failed to upload voice audio: ${err.message}`
            : "Failed to upload voice audio."
        );
      } finally {
        setIsProcessing(false);
      }
    },
    [applyAgentResponse, buildHeaders, language, persona]
  );

  const handleAddOrder = useCallback(
    async (orderInput: NewOrderInput) => {
      setErrorBanner(null);
      try {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: buildHeaders(undefined, true),
          body: JSON.stringify(orderInput),
        });
        const data = (await res.json()) as OrdersApiResponse;
        if (res.ok) {
          setOrders(data.orders);
        } else {
          setErrorBanner(data.error ?? "Failed to create order.");
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Network error creating order."
        );
      }
    },
    [buildHeaders]
  );

  const handleLoadSample = useCallback(async () => {
    setErrorBanner(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: buildHeaders(undefined, true),
        body: JSON.stringify({ action: "loadSample" }),
      });
      const data = (await res.json()) as OrdersApiResponse;
      if (res.ok) {
        setOrders(data.orders);
      } else {
        setErrorBanner(data.error ?? "Failed to load sample fleet.");
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Network error loading sample fleet."
      );
    }
  }, [buildHeaders]);

  const handleMarkDelivered = useCallback(
    async (id: string) => {
      setErrorBanner(null);
      try {
        const res = await fetch("/api/orders", {
          method: "PATCH",
          headers: buildHeaders(undefined, true),
          body: JSON.stringify({ id, status: "Delivered" }),
        });
        const data = (await res.json()) as OrdersApiResponse;
        if (res.ok) {
          setOrders(data.orders);
        } else {
          setErrorBanner(data.error ?? `Failed to update order ${id}.`);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Network error updating order."
        );
      }
    },
    [buildHeaders]
  );

  const handleDeleteOrder = useCallback(
    async (id: string) => {
      setErrorBanner(null);
      try {
        const res = await fetch(
          `/api/orders?id=${encodeURIComponent(id)}`,
          {
            method: "DELETE",
            headers: buildHeaders(),
          }
        );
        const data = (await res.json()) as OrdersApiResponse;
        if (res.ok) {
          setOrders(data.orders);
        } else {
          setErrorBanner(data.error ?? `Failed to delete order ${id}.`);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Network error deleting order."
        );
      }
    },
    [buildHeaders]
  );

  const handleClearQueue = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      if (clearConfirmTimerRef.current) {
        clearTimeout(clearConfirmTimerRef.current);
      }
      clearConfirmTimerRef.current = setTimeout(() => {
        setConfirmClear(false);
      }, 3500);
      return;
    }

    setConfirmClear(false);
    setErrorBanner(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: buildHeaders(undefined, true),
        body: JSON.stringify({ action: "clear" }),
      });
      const data = (await res.json()) as OrdersApiResponse;
      if (res.ok) {
        setOrders(data.orders);
        setTurns([]);
        setLatestTrace([]);
        setTotalLatencyMs(null);
      } else {
        setErrorBanner(data.error ?? "Failed to clear queue.");
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Network error clearing queue."
      );
    }
  };

  const hasKeyConfigured = Boolean(userApiKey.trim()) || serverHasApiKey;
  const isLiveHealthy = hasKeyConfigured && !liveKeyWarning;

  return (
    <div className="bg-vivid-mesh flex min-h-screen flex-col text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Sleek Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#06080f]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-md shadow-black/30">
              <Image
                src="/sarvam-logo.webp"
                alt="Sarvam AI logo"
                width={36}
                height={36}
                className="h-full w-full object-contain"
                priority
              />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-white sm:text-base">
                Sarvam Field Ops
              </h1>
              <p className="text-[11px] text-slate-400">
                Saarika STT · Sarvam-105B · Bulbul TTS
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Unified Account & API Key Control */}
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] py-1 pl-2.5 pr-3 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/[0.08]"
            >
              <span
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  liveKeyWarning
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                    : isLiveHealthy
                      ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-200"
                      : "border-amber-500/35 bg-amber-500/15 text-amber-200"
                }`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                {liveKeyWarning
                  ? "Key Fallback"
                  : isLiveHealthy
                    ? "Live API"
                    : "Sandbox"}
              </span>

              {userProfile ? (
                <span className="flex items-center gap-1.5">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-gradient-to-br from-orange-400 to-rose-500 text-[10px] font-bold text-white">
                    {userProfile.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="max-w-[120px] truncate">
                    {userProfile.name}
                  </span>
                </span>
              ) : (
                <span className="flex items-center gap-1 text-slate-300">
                  <KeyRound className="h-3.5 w-3.5 text-orange-400" />
                  <span>Account &amp; Key</span>
                </span>
              )}
            </button>

            {orders.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleClearQueue()}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    confirmClear
                      ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                      : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {confirmClear ? "Confirm Clear?" : "Clear"}
                </button>
                {confirmClear && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-full border border-white/10 bg-white/5 p-1.5 text-slate-400 hover:text-white"
                    aria-label="Cancel clear queue"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Error / Fallback Warning Banner */}
      {(errorBanner || liveKeyWarning) && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6">
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-100"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorBanner ?? liveKeyWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setErrorBanner(null);
                setLiveKeyWarning(null);
              }}
              className="rounded-md p-1 text-rose-200/80 hover:bg-white/10 hover:text-white"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Split-Screen Workspace */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:min-h-0 lg:grid-cols-12 lg:overflow-hidden">
        <div className="lg:col-span-5 lg:min-h-0">
          <LeftVoicePanel
            language={language}
            persona={persona}
            isProcessing={isProcessing}
            ordersCount={orders.length}
            turns={turns}
            latestTrace={latestTrace}
            onLanguageChange={setLanguage}
            onPersonaChange={setPersona}
            onSendText={handleSendText}
            onSendAudio={handleSendAudio}
          />
        </div>

        <div className="lg:col-span-7 lg:min-h-0">
          <RightOpsDashboard
            orders={orders}
            highlightedOrderId={highlightedOrderId}
            highlightedFields={highlightedFields}
            trace={latestTrace}
            totalLatencyMs={totalLatencyMs}
            onAddOrder={handleAddOrder}
            onLoadSample={handleLoadSample}
            onMarkDelivered={handleMarkDelivered}
            onDeleteOrder={handleDeleteOrder}
          />
        </div>
      </main>

      <AuthKeyModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={userProfile}
        apiKey={userApiKey}
        onSaveUser={handleSaveUser}
        onSaveApiKey={handleSaveApiKey}
      />
    </div>
  );
}
