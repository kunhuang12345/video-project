import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import TopNav from "./_components/TopNav";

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
  description: "A tiny video site MVP (P0–P7)",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-background text-foreground antialiased`}
      >
        <div className="min-h-screen bg-gradient-to-b from-background via-background to-surface-2">
          <header className="sticky top-0 z-10 border-b border-border bg-surface/80 backdrop-blur">
            <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
              <Link href="/" className="flex items-center gap-2">
                <div className="grid size-9 place-items-center rounded-xl bg-accent text-accent-foreground shadow-sm">
                  <span className="text-sm font-black">V</span>
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-semibold tracking-tight">Vedio</div>
                  <div className="text-xs text-muted-foreground">P0–P7: one-shot</div>
                </div>
              </Link>

              <TopNav />
            </div>
          </header>

          <main className="mx-auto max-w-5xl px-4 py-10">{children}</main>

          <footer className="border-t border-border py-10">
            <div className="mx-auto max-w-5xl px-4 text-xs text-muted-foreground">
              Local-only MVP stack: Next.js + Fastify + Postgres + MinIO.
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
