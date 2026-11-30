"use client";

import { useEffect, useRef } from "react";

interface AudioWaveformProps {
  analyser: AnalyserNode | null;
  isRecording: boolean;
  isContinuous?: boolean;
}

export function AudioWaveform({
  analyser,
  isRecording,
  isContinuous = false,
}: AudioWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId = 0;
    const barCount = 40;
    const dataArray = analyser
      ? new Uint8Array(analyser.frequencyBinCount)
      : null;

    const drawFrame = (time: number) => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;

      if (width === 0 || height === 0) return;

      if (
        canvas.width !== Math.floor(width * dpr) ||
        canvas.height !== Math.floor(height * dpr)
      ) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      if (analyser && dataArray && isRecording) {
        analyser.getByteFrequencyData(dataArray);
      }

      const gap = 3;
      const totalGap = gap * (barCount - 1);
      const barWidth = Math.max(2, (width - totalGap) / barCount);
      const centerY = height / 2;

      for (let i = 0; i < barCount; i++) {
        let amplitude = 0.08;

        if (isRecording && dataArray && dataArray.length > 0) {
          const binIdx = Math.min(
            dataArray.length - 1,
            Math.floor((i / barCount) * (dataArray.length * 0.65))
          );
          const raw = dataArray[binIdx] / 255;
          amplitude = Math.max(0.1, raw);
        } else if (isRecording) {
          amplitude = 0.25 + 0.35 * Math.abs(Math.sin(time * 0.006 + i * 0.4));
        } else {
          amplitude =
            0.09 + 0.06 * Math.sin(i * 0.45) ** 2;
        }

        const barHeight = Math.max(4, amplitude * (height - 8));
        const x = i * (barWidth + gap);
        const y = centerY - barHeight / 2;

        if (isRecording) {
          const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
          if (isContinuous) {
            grad.addColorStop(0, "#38bdf8");
            grad.addColorStop(1, "#10b981");
          } else {
            grad.addColorStop(0, "#fb923c");
            grad.addColorStop(1, "#f43f5e");
          }
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = "rgba(148, 163, 184, 0.2)";
        }

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 999);
        ctx.fill();
      }

      ctx.restore();
    };

    if (!isRecording) {
      // Draw a single clean static frame when idle; zero 60fps CPU overhead.
      drawFrame(0);
      return;
    }

    const renderLoop = (time: number) => {
      drawFrame(time);
      animationId = requestAnimationFrame(renderLoop);
    };

    animationId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animationId);
  }, [analyser, isRecording, isContinuous]);

  return (
    <div className="relative flex h-12 w-full items-center overflow-hidden rounded-xl border border-white/[0.08] bg-black/45 px-3">
      <canvas
        ref={canvasRef}
        className="h-full w-full"
        aria-label={isRecording ? "Live audio waveform" : "Idle waveform"}
      />
      <span
        className={`pointer-events-none absolute right-2.5 top-1.5 flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
          isRecording
            ? isContinuous
              ? "bg-sky-500/20 text-sky-300"
              : "bg-orange-500/20 text-orange-300"
            : "bg-white/5 text-slate-400"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isRecording
              ? isContinuous
                ? "animate-pulse bg-sky-400"
                : "animate-pulse bg-orange-400"
              : "bg-slate-500"
          }`}
        />
        {isRecording ? (isContinuous ? "LISTENING" : "CAPTURING") : "READY"}
      </span>
    </div>
  );
}
