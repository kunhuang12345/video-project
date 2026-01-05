"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { getStoredAuthToken } from "@/lib/uploadAuth";

export default function AuthNav() {
  const pathname = usePathname();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      setToken(getStoredAuthToken());
    });
  }, [pathname]);

  const active =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/profile" ||
    pathname?.startsWith("/profile/");

  return (
    <Link
      href={token ? "/profile" : "/login"}
      className={[
        "rounded-lg px-3 py-2 text-sm font-medium transition",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-surface-2 text-foreground shadow-sm"
          : "text-muted-foreground hover:bg-surface hover:text-foreground",
      ].join(" ")}
    >
      {token ? "Account" : "Log in"}
    </Link>
  );
}
