import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sarvam Vernacular Field Ops & Dispatch Assistant",
  description:
    "Full-stack voice-first Indian logistics & kirana dispatch assistant powered by Sarvam AI (Saarika STT, Sarvam-105B Tool Calling, Bulbul TTS).",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans selection:bg-orange-500/30 selection:text-orange-100">
        {children}
      </body>
    </html>
  );
}
