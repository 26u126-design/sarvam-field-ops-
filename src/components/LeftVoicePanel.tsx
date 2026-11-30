"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  AudioLines,
  Bot,
  ChevronRight,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Store,
  Truck,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AudioWaveform } from "@/components/AudioWaveform";
import type {
  FieldPersona,
  SupportedLanguage,
  TraceStep,
} from "@/types/field-ops";

export interface TranscriptTurn {
  id: string;
  language: SupportedLanguage;
  persona: FieldPersona;
  userTranscript: string;
  agentReply: string;
  audioBase64: string | null;
  audioMimeType: string;
  mode: "live" | "simulated";
  totalLatencyMs: number;
  trace: TraceStep[];
  timestamp: string;
}

interface LeftVoicePanelProps {
  language: SupportedLanguage;
  persona: FieldPersona;
  isProcessing: boolean;
  ordersCount: number;
  turns: TranscriptTurn[];
  latestTrace: TraceStep[];
  onLanguageChange: (lang: SupportedLanguage) => void;
  onPersonaChange: (persona: FieldPersona) => void;
  onSendText: (text: string, overrideLanguage?: SupportedLanguage) => Promise<void>;
  onSendAudio: (blob: Blob, fileName: string) => Promise<void>;
}

const LANGUAGES: Array<{
  code: SupportedLanguage;
  label: string;
  short: string;
}> = [
  { code: "ta-IN", label: "தமிழ் · Tanglish", short: "TA" },
  { code: "hi-IN", label: "हिन्दी · Hinglish", short: "HI" },
  { code: "kn-IN", label: "ಕನ್ನಡ · Kanglish", short: "KN" },
  { code: "en-IN", label: "English (IN)", short: "EN" },
];

const QUICK_PROMPTS: Array<{
  id: string;
  label: string;
  language: SupportedLanguage;
  text: string;
}> = [
  {
    id: "create",
    label: "+ Voice Create #101",
    language: "en-IN",
    text: "Create order #101 for Ananya at Indiranagar, 8 boxes of Fresh Milk",
  },
  {
    id: "ta",
    label: "Tanglish Redirect",
    language: "ta-IN",
    text: "Anna, Order #101 Indiranagar-ku badhila Koramangala 4th Block drop pannanum.",
  },
  {
    id: "hi",
    label: "Hinglish Damage",
    language: "hi-IN",
    text: "Bhaiya, Order #101 mein 2 boxes damaged hain, quantity update kar do aur refund log karo.",
  },
  {
    id: "kn",
    label: "Kanglish Slot",
    language: "kn-IN",
    text: "Sir, Order #101 delivery slot evening 6 PM-ge reschedule maadi.",
  },
];

function getSupportedMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

type StageBadgeKind = "LIVE" | "SIM" | "BYPASS" | "ERR" | "RUN" | "IDLE";

function resolveStageBadge(
  step: TraceStep | undefined,
  isProcessing: boolean
): StageBadgeKind {
  if (isProcessing) return "RUN";
  if (!step) return "IDLE";
  if (step.status === "error") return "ERR";
  if (step.stage === "STT" && step.label.toLowerCase().includes("text")) {
    return "BYPASS";
  }
  if (step.status === "simulated") return "SIM";
  return "LIVE";
}

const STAGE_BADGE_CLASS: Record<StageBadgeKind, string> = {
  LIVE: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  SIM: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  BYPASS: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  ERR: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  RUN: "bg-orange-500/20 text-orange-300 border-orange-500/40 animate-pulse",
  IDLE: "bg-white/5 text-slate-500 border-white/10",
};

export function LeftVoicePanel({
  language,
  persona,
  isProcessing,
  ordersCount,
  turns,
  latestTrace,
  onLanguageChange,
  onPersonaChange,
  onSendText,
  onSendAudio,
}: LeftVoicePanelProps) {
  const [textInput, setTextInput] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordStartedAtRef = useRef<number>(0);
  const silenceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const lastAutoPlayedIdRef = useRef<string | null>(null);

  const cleanupAudioGraph = useCallback(() => {
    if (silenceTimerRef.current) {
      clearInterval(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setAnalyser(null);
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
    setIsRecording(false);
    setContinuousMode(false);
  }, []);

  const startRecording = useCallback(
    async (continuous: boolean) => {
      if (isRecording || isProcessing) return;
      setMicError(null);

      // Echo guard: pause any active Bulbul TTS playback before opening mic
      if (audioElRef.current) {
        audioElRef.current.pause();
        setPlayingTurnId(null);
      }

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setMicError(
          "Microphone access unavailable here. Use the command bar or quick prompts below."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;

        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const audioCtx = new AudioContextCtor();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const node = audioCtx.createAnalyser();
        node.fftSize = 256;
        source.connect(node);
        setAnalyser(node);

        const mimeType = getSupportedMimeType();
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        chunksRef.current = [];
        mediaRecorderRef.current = recorder;
        recordStartedAtRef.current = performance.now();

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          const durationMs = performance.now() - recordStartedAtRef.current;
          const finalMime = recorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunksRef.current, { type: finalMime });
          chunksRef.current = [];
          cleanupAudioGraph();

          if (durationMs < 250 || blob.size < 1000) {
            setMicError(
              "Recording was too short. Hold Push-to-Talk or speak a full command."
            );
            return;
          }

          const ext = finalMime.includes("mp4")
            ? "mp4"
            : finalMime.includes("ogg")
              ? "ogg"
              : "webm";
          void onSendAudio(blob, `field-voice.${ext}`);
        };

        recorder.start(200);
        setIsRecording(true);

        if (continuous) {
          const buf = new Uint8Array(node.fftSize);
          let hasSpoken = false;
          let silentTicks = 0;

          silenceTimerRef.current = setInterval(() => {
            node.getByteTimeDomainData(buf);
            let sumSquares = 0;
            for (let i = 0; i < buf.length; i++) {
              const norm = (buf[i] - 128) / 128;
              sumSquares += norm * norm;
            }
            const rms = Math.sqrt(sumSquares / buf.length);
            if (rms > 0.03) {
              hasSpoken = true;
              silentTicks = 0;
            } else if (hasSpoken) {
              silentTicks += 1;
              if (silentTicks >= 15) {
                stopRecording();
              }
            }
          }, 100);
        }
      } catch (err) {
        cleanupAudioGraph();
        setIsRecording(false);
        setContinuousMode(false);
        setMicError(
          err instanceof Error
            ? `Mic denied: ${err.message}`
            : "Could not access microphone."
        );
      }
    },
    [cleanupAudioGraph, isProcessing, isRecording, onSendAudio, stopRecording]
  );

  useEffect(() => {
    return () => {
      cleanupAudioGraph();
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
    };
  }, [cleanupAudioGraph]);

  const playTurnAudio = useCallback(
    (turn: TranscriptTurn) => {
      if (!turn.audioBase64) return;
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      if (playingTurnId === turn.id) {
        setPlayingTurnId(null);
        return;
      }

      const audio = new Audio(
        `data:${turn.audioMimeType || "audio/wav"};base64,${turn.audioBase64}`
      );
      audioElRef.current = audio;
      setPlayingTurnId(turn.id);
      audio.onended = () => setPlayingTurnId(null);
      audio.onerror = () => setPlayingTurnId(null);
      void audio.play().catch(() => setPlayingTurnId(null));
    },
    [playingTurnId]
  );

  useEffect(() => {
    const latest = turns[0];
    if (
      latest &&
      latest.audioBase64 &&
      lastAutoPlayedIdRef.current !== latest.id
    ) {
      lastAutoPlayedIdRef.current = latest.id;
      const timer = setTimeout(() => {
        playTurnAudio(latest);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [turns, playTurnAudio]);

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || isProcessing) return;
    setTextInput("");
    await onSendText(trimmed);
  };

  const sttStep = latestTrace.find((s) => s.stage === "STT");
  const llmStep = latestTrace.find((s) => s.stage === "LLM");
  const toolStep = latestTrace.find((s) => s.stage === "TOOL");
  const ttsStep = latestTrace.find((s) => s.stage === "TTS");

  const pipelineStages = [
    {
      title: "1. Saarika STT",
      step: sttStep,
      fallbackSub: "Audio → Text",
    },
    {
      title: "2. Sarvam-105B",
      step: llmStep,
      fallbackSub: "Intent Plan",
    },
    {
      title: "3. Tool Call",
      step: toolStep,
      fallbackSub: "Queue Mutate",
    },
    {
      title: "4. Bulbul TTS",
      step: ttsStep,
      fallbackSub: "Voice Reply",
    },
  ];

  return (
    <section className="glass-panel flex h-full flex-col gap-4 rounded-2xl p-5">
      {/* Language + Persona Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {LANGUAGES.map((lang) => {
            const active = language === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => onLanguageChange(lang.code)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-gradient-to-r from-orange-500/25 to-amber-500/20 text-orange-200 ring-1 ring-orange-400/50"
                    : "bg-white/[0.04] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200"
                }`}
              >
                {lang.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center rounded-lg border border-white/10 bg-black/40 p-0.5">
          <button
            type="button"
            onClick={() => onPersonaChange("driver")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              persona === "driver"
                ? "bg-emerald-500/20 text-emerald-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Truck className="h-3 w-3" />
            Driver
          </button>
          <button
            type="button"
            onClick={() => onPersonaChange("shopkeeper")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
              persona === "shopkeeper"
                ? "bg-sky-500/20 text-sky-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Store className="h-3 w-3" />
            Shopkeeper
          </button>
        </div>
      </div>

      {/* Audio Capture + Waveform */}
      <div className="glass-subpanel space-y-3 rounded-xl p-3.5">
        <AudioWaveform
          analyser={analyser}
          isRecording={isRecording}
          isContinuous={continuousMode}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (isRecording) {
                stopRecording();
              } else {
                setContinuousMode(false);
                void startRecording(false);
              }
            }}
            disabled={isProcessing || (isRecording && continuousMode)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
              isRecording && !continuousMode
                ? "bg-rose-500 text-white shadow-lg shadow-rose-500/30"
                : "bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500 text-white shadow-lg shadow-orange-500/20 hover:brightness-110"
            }`}
          >
            {isProcessing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processing...
              </>
            ) : isRecording && !continuousMode ? (
              <>
                <MicOff className="h-4 w-4" />
                Stop &amp; Transcribe
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                Push to Talk
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (isRecording && continuousMode) {
                stopRecording();
              } else {
                setContinuousMode(true);
                void startRecording(true);
              }
            }}
            disabled={isProcessing || (isRecording && !continuousMode)}
            className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium transition disabled:opacity-50 ${
              isRecording && continuousMode
                ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            {isRecording && continuousMode ? "Auto-Stop On" : "Hands-Free"}
          </button>
        </div>

        <form onSubmit={handleTextSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Or type a vernacular command (Tanglish, Hinglish, Kanglish, English)..."
            disabled={isProcessing}
            className="w-full rounded-xl border border-white/10 bg-black/50 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-orange-400/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isProcessing || !textInput.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/20 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            Run
          </button>
        </form>

        {micError && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
            {micError}
          </p>
        )}

        {/* Compact Quick Prompts */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-500">
            <Sparkles className="h-3 w-3 text-amber-400" />
            Try:
          </span>
          {QUICK_PROMPTS.map((preset) => {
            const highlightCreate = ordersCount === 0 && preset.id === "create";
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isProcessing}
                onClick={() => void onSendText(preset.text, preset.language)}
                className={`rounded-full border px-2.5 py-1 text-[11px] transition disabled:opacity-40 ${
                  highlightCreate
                    ? "border-emerald-400/60 bg-emerald-500/15 font-medium text-emerald-200 shadow-sm shadow-emerald-500/20 hover:bg-emerald-500/25"
                    : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-orange-400/40 hover:bg-orange-500/10 hover:text-orange-200"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live 4-Stage Transcription & Dispatch Pipeline */}
      <div className="glass-subpanel rounded-xl p-3">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            <AudioLines className="h-3.5 w-3.5 text-orange-400" />
            Live Transcription Pipeline
          </span>
          {isProcessing ? (
            <span className="flex items-center gap-1 font-mono text-[10px] text-orange-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              Running turn...
            </span>
          ) : (
            turns[0] && (
              <span className="font-mono text-[10px] text-emerald-300">
                Last turn: {turns[0].totalLatencyMs} ms
              </span>
            )
          )}
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] sm:items-center">
          {pipelineStages.map((stage, index) => {
            const badge = resolveStageBadge(stage.step, isProcessing);
            const active = !isProcessing && Boolean(stage.step);
            return (
              <div key={stage.title} className="contents">
                <div
                  className={`rounded-lg border px-2 py-1.5 transition ${
                    isProcessing
                      ? "border-orange-500/35 bg-orange-500/10 text-orange-100"
                      : active
                        ? "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-100"
                        : "border-white/[0.06] bg-white/[0.02] text-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="truncate text-[10px] font-semibold">
                      {stage.title}
                    </p>
                    <span
                      className={`shrink-0 rounded border px-1 py-0.2 font-mono text-[8px] font-bold ${STAGE_BADGE_CLASS[badge]}`}
                    >
                      {badge}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] opacity-80">
                    {isProcessing
                      ? "Active..."
                      : stage.step
                        ? `${stage.step.latencyMs}ms`
                        : stage.fallbackSub}
                  </p>
                </div>
                {index < pipelineStages.length - 1 && (
                  <ChevronRight
                    className="hidden h-3.5 w-3.5 shrink-0 text-slate-600 sm:block"
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Transcript & Bulbul Voice Feed */}
      <div className="flex min-h-[200px] flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
        {turns.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/20 p-5 text-center">
            <ArrowRight className="mb-2 h-5 w-5 text-orange-400/70" />
            <p className="text-xs font-medium text-slate-300">
              Speak or run a command to watch live transcription
            </p>
            <p className="mt-1 max-w-xs text-[11px] text-slate-500">
              Audio is transcribed by Saarika v2.5, routed to Sarvam-105B
              function tools, and spoken back via Bulbul v3.
            </p>
          </div>
        ) : (
          turns.map((turn) => {
            const isPlaying = playingTurnId === turn.id;
            return (
              <div
                key={turn.id}
                className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3"
              >
                <div className="flex items-start gap-2">
                  <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400">
                      <span className="uppercase tracking-wider">
                        {turn.persona} · {turn.language}
                      </span>
                      <div className="flex items-center gap-1.5 font-mono">
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[9px] font-bold ${
                            turn.mode === "live"
                              ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                              : "border-amber-500/35 bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {turn.mode === "live" ? "LIVE" : "SIM"}
                        </span>
                        <span>{turn.timestamp}</span>
                        <span className="text-slate-500">·</span>
                        <span>{turn.totalLatencyMs}ms</span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-white">
                      {turn.userTranscript}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2 border-t border-white/[0.06] pt-2">
                  <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-emerald-200">{turn.agentReply}</p>
                    {turn.audioBase64 && (
                      <button
                        type="button"
                        onClick={() => playTurnAudio(turn)}
                        className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                      >
                        {isPlaying ? (
                          <>
                            <VolumeX className="h-3 w-3" /> Stop Bulbul Audio
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3 w-3" /> Play Bulbul Audio
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
