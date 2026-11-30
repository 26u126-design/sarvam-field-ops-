"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  X,
} from "lucide-react";
import type { UserProfile } from "@/types/field-ops";

interface AuthKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  apiKey: string;
  onSaveUser: (user: UserProfile | null) => void;
  onSaveApiKey: (key: string) => void;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: Record<string, unknown>
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const STORAGE_GSI_CLIENT_ID = "sarvam_ops_google_client_id";

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join("")
    );
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function AuthKeyModal({
  isOpen,
  onClose,
  user,
  apiKey,
  onSaveUser,
  onSaveApiKey,
}: AuthKeyModalProps) {
  const [nameInput, setNameInput] = useState(user?.name ?? "");
  const [emailInput, setEmailInput] = useState(user?.email ?? "");
  const [keyInput, setKeyInput] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [clientIdInput, setClientIdInput] = useState(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ""
  );
  const [showClientIdField, setShowClientIdField] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gsiButtonRef = useRef<HTMLDivElement | null>(null);

  const showTimedBanner = useCallback(
    (type: "ok" | "error", text: string) => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      setBanner({ type, text });
      bannerTimerRef.current = setTimeout(() => {
        setBanner(null);
      }, 3500);
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      setNameInput(user?.name ?? "");
      setEmailInput(user?.email ?? "");
      setKeyInput(apiKey);
      try {
        const storedCid = localStorage.getItem(STORAGE_GSI_CLIENT_ID);
        if (storedCid) {
          setClientIdInput(storedCid);
        }
      } catch {
        // Ignore storage errors
      }
      setBanner(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen, user, apiKey]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Load Google Identity Services when a Google Client ID is present and user is signed out
  useEffect(() => {
    const activeClientId = clientIdInput.trim();
    if (!isOpen || user || !activeClientId || !gsiButtonRef.current) return;

    const initGsi = () => {
      const gsi = window.google?.accounts?.id;
      if (!gsi || !gsiButtonRef.current) return;
      gsiButtonRef.current.innerHTML = "";
      gsi.initialize({
        client_id: activeClientId,
        callback: (response) => {
          if (!response.credential) return;
          const payload = decodeJwtPayload(response.credential);
          if (!payload) return;
          const email = typeof payload.email === "string" ? payload.email : "";
          const name =
            typeof payload.name === "string"
              ? payload.name
              : email.split("@")[0] || "Google User";
          const avatarUrl =
            typeof payload.picture === "string" ? payload.picture : undefined;
          if (!email) return;

          onSaveUser({
            name,
            email,
            avatarUrl,
            provider: "google",
          });
          showTimedBanner("ok", `Signed in via Google as ${email}`);
        },
      });
      gsi.renderButton(gsiButtonRef.current, {
        theme: "filled_black",
        size: "large",
        shape: "pill",
        width: 320,
      });
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      existingScript.addEventListener("load", initGsi);
      return () => existingScript.removeEventListener("load", initGsi);
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    document.head.appendChild(script);
  }, [isOpen, user, clientIdInput, onSaveUser, showTimedBanner]);

  if (!isOpen) return null;

  const handleLocalProfileSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    const cleanName =
      nameInput.trim() || cleanEmail.split("@")[0] || "Field Ops Lead";
    if (!cleanEmail || !cleanEmail.includes("@")) return;

    onSaveUser({
      name: cleanName,
      email: cleanEmail,
      provider: "google",
    });
    showTimedBanner("ok", "Operator profile saved locally.");
  };

  const handleSaveClientId = () => {
    const clean = clientIdInput.trim();
    try {
      if (clean) {
        localStorage.setItem(STORAGE_GSI_CLIENT_ID, clean);
      } else {
        localStorage.removeItem(STORAGE_GSI_CLIENT_ID);
      }
    } catch {
      // Ignore storage errors
    }
    showTimedBanner(
      "ok",
      clean ? "Google OAuth Client ID applied." : "Google OAuth Client ID cleared."
    );
  };

  const handleSignOut = () => {
    onSaveUser(null);
    setNameInput("");
    setEmailInput("");
    showTimedBanner("ok", "Signed out.");
  };

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    onSaveApiKey(trimmed);
    showTimedBanner(
      "ok",
      trimmed
        ? "Sarvam API Key saved for this browser session."
        : "API Key cleared (Simulated Fallback Mode active)."
    );
  };

  const handleTestKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) {
      showTimedBanner("error", "Paste your Sarvam API key first to test it.");
      return;
    }
    setIsTestingKey(true);
    try {
      const res = await fetch("/api/verify-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: trimmed }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        latencyMs?: number;
      };
      if (res.ok && data.ok) {
        onSaveApiKey(trimmed);
        showTimedBanner(
          "ok",
          `${data.message} (${data.latencyMs ?? 0}ms)`
        );
      } else {
        showTimedBanner("error", data.message || "API key verification failed.");
      }
    } catch {
      showTimedBanner("error", "Network error testing Sarvam API key.");
    } finally {
      setIsTestingKey(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Operator Profile and Sarvam API Key Vault"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel relative w-full max-w-lg rounded-2xl p-6 text-slate-100">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
          aria-label="Close settings"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5">
          <h2 className="text-lg font-semibold tracking-tight text-white">
            Google Account &amp; Sarvam API Key
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Sign in with Google OAuth (or use a quick local operator profile)
            and connect your Sarvam AI key for live STT, LLM, and TTS.
          </p>
        </div>

        {banner && (
          <div
            className={`mb-4 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
              banner.type === "ok"
                ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/15 text-rose-200"
            }`}
          >
            {banner.type === "ok" ? (
              <Check className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {/* Google Account / Operator Profile Section */}
        <div className="mb-5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-900">
                G
              </span>
              <span className="text-sm font-medium text-white">
                {clientIdInput.trim() ? "Google OAuth" : "Operator Profile"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!user && (
                <button
                  type="button"
                  onClick={() => setShowClientIdField((prev) => !prev)}
                  className="text-[11px] text-sky-300 hover:underline"
                >
                  {showClientIdField ? "Hide OAuth ID" : "Configure Google OAuth"}
                </button>
              )}
              {user && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-white/10"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              )}
            </div>
          </div>

          {showClientIdField && !user && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-2">
              <input
                type="text"
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                placeholder="Google OAuth Client ID (xxx.apps.googleusercontent.com)"
                className="flex-1 rounded-md border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveClientId}
                className="rounded-md bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/30"
              >
                Apply
              </button>
            </div>
          )}

          {user ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5">
              {user.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className="h-9 w-9 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-orange-400 to-rose-500 text-sm font-semibold text-white">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white">
                  {user.name}
                </p>
                <p className="truncate text-xs text-slate-300">{user.email}</p>
              </div>
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            </div>
          ) : clientIdInput.trim() ? (
            <div className="flex flex-col items-center gap-2 py-1">
              <div ref={gsiButtonRef} className="min-h-[40px]" />
              <p className="text-[11px] text-slate-400">
                Real Google Identity Services OAuth active
              </p>
            </div>
          ) : (
            <form onSubmit={handleLocalProfileSave} className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Operator name"
                  className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
                />
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="you@gmail.com"
                  className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-900 transition hover:bg-slate-200"
              >
                <span className="font-bold text-orange-600">G</span>
                Save Local Operator Profile
              </button>
            </form>
          )}
        </div>

        {/* Sarvam API Key Section */}
        <form
          onSubmit={handleSaveKey}
          className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4"
        >
          <div className="mb-2 flex items-center justify-between">
            <label
              htmlFor="sarvam-api-key-input"
              className="flex items-center gap-2 text-sm font-medium text-white"
            >
              <KeyRound className="h-4 w-4 text-orange-400" />
              Sarvam AI Subscription Key
            </label>
            <a
              href="https://dashboard.sarvam.ai/"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-orange-300 underline-offset-2 hover:underline"
            >
              Get key at dashboard.sarvam.ai
            </a>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <div className="relative flex-1">
              <input
                id="sarvam-api-key-input"
                type={showKey ? "text" : "password"}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Paste your SARVAM_API_KEY..."
                className="w-full rounded-lg border border-white/10 bg-black/50 py-2 pl-3 pr-9 font-mono text-xs text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white"
                aria-label={showKey ? "Hide API key" : "Show API key"}
              >
                {showKey ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleTestKey()}
              disabled={isTestingKey}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.12] disabled:opacity-50"
            >
              {isTestingKey ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
              Test Key
            </button>
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-orange-500/20 transition hover:brightness-110"
            >
              Save Key
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Stored in your browser and sent via{" "}
            <code className="text-slate-300">x-sarvam-api-key</code>. Click{" "}
            <strong className="text-slate-300">Test Key</strong> to verify live
            connectivity to <code className="text-slate-300">api.sarvam.ai</code>.
          </p>
        </form>
      </div>
    </div>
  );
}
