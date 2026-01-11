import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import AppShell from "./_components/AppShell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ReelNook",
  description: "ReelNook — a tiny video site MVP (P0–P7)",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico" },
    ],
  },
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
        <Script id="vedio-preferences-init" strategy="beforeInteractive">
          {`
            (function () {
              try {
                var t = localStorage.getItem("vedio-theme");
                if (t === "light" || t === "dark") {
                  document.documentElement.dataset.theme = t;
                } else {
                  document.documentElement.removeAttribute("data-theme");
                }
              } catch (e) {}

              try {
                var rm = localStorage.getItem("vedio.reducedMotion.v1");
                if (rm === "1") {
                  document.documentElement.dataset.reducedMotion = "1";
                } else {
                  document.documentElement.removeAttribute("data-reduced-motion");
                }
              } catch (e) {}
            })();
          `}
        </Script>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
