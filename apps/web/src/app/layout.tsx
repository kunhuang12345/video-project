import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Vedio",
  description: "A tiny video site MVP (Phase 0)",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-zinc-950 text-zinc-50 antialiased`}
      >
        <div className="min-h-screen bg-gradient-to-b from-zinc-950 via-zinc-950 to-zinc-900">
          <header className="sticky top-0 z-10 border-b border-white/10 bg-zinc-950/70 backdrop-blur">
            <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
              <Link href="/" className="flex items-center gap-2">
                <div className="grid size-9 place-items-center rounded-xl bg-white text-zinc-950">
                  <span className="text-sm font-black">V</span>
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-semibold tracking-tight">Vedio</div>
                  <div className="text-xs text-zinc-400">Phase 0: it runs</div>
                </div>
              </Link>

              <nav className="flex items-center gap-2 text-sm">
                <Link
                  href="/"
                  className="rounded-lg px-3 py-2 text-zinc-200 hover:bg-white/10"
                >
                  Home
                </Link>
                <Link
                  href="/upload"
                  className="rounded-lg bg-white px-3 py-2 font-medium text-zinc-950 hover:bg-zinc-200"
                >
                  Upload
                </Link>
              </nav>
            </div>
          </header>

          <main className="mx-auto max-w-5xl px-4 py-10">{children}</main>

          <footer className="border-t border-white/10 py-10">
            <div className="mx-auto max-w-5xl px-4 text-xs text-zinc-500">
              Local-only MVP stack: Next.js + Fastify + Postgres + MinIO.
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
