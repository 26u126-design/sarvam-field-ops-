# Sarvam Field Ops — Vernacular Dispatch & Voice Assistant

A full-stack, voice-first Indian logistics & kirana dispatch assistant built with **Next.js (App Router, TypeScript, Tailwind CSS v4)** and **Sarvam AI** (`Saarika v2.5` STT, `Sarvam-105B` function calling, and `Bulbul v3` TTS).

## Features

- **Code-Switched Vernacular Voice & Text:** Optimized for Tanglish (`ta-IN`), Hinglish (`hi-IN`), Kanglish (`kn-IN`), and Indian English (`en-IN`), with **Driver** and **Shopkeeper** personas.
- **Live 4-Stage Transcription & Agent Pipeline:** Real-time `MediaRecorder` + Web Audio `AnalyserNode` waveform capture → `Saarika v2.5` STT → `Sarvam-105B` tool calling (`create_dispatch_order`, `update_delivery_address`, `log_damaged_items`, `reschedule_delivery_slot`, `get_order_status`) → `Bulbul v3` TTS audio playback.
- **BYOK Sarvam API Key & Google OAuth:** Connect a Google account via Google Identity Services (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`) or local operator profile, and paste + test your `SARVAM_API_KEY` directly in the UI (`POST /api/verify-key`). Includes a deterministic Simulated Fallback Mode when no API key is set.
- **Live Dispatch Queue & Telemetry:** Fleet KPI summary strip, search & status filters, `+ Add Order` / voice order creation, emerald mutation highlights, and expandable JSON execution traces.

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **Styling:** Tailwind CSS v4, Lucide Icons
- **AI / Speech:** Sarvam AI REST APIs (`saarika:v2.5`, `sarvam-105b`, `bulbul:v3`)
- **Storage:** File-backed JSON persistence (`data/orders.json`, with in-memory fallback on read-only serverless environments)

## Getting Started

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Environment Variables (`.env.example`)

- `SARVAM_API_KEY` *(optional)* — Server-side Sarvam AI key; users can also supply their own key in the UI.
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID` *(optional)* — Google OAuth 2.0 Web Client ID for Google Sign-In.

## Android APK

An Android WebView wrapper project is included in `android-app/` with microphone (`RECORD_AUDIO`) and internet permissions configured for the live deployed URL.

## License

MIT — see [LICENSE](./LICENSE).
