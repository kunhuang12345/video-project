"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useMemo, useState } from "react";

import { cx, ui } from "@/app/_components/ui/uiClasses";
import { useToast } from "@/app/_components/ui/toast";
import { apiPath } from "@/lib/apiBasePath";
import { storeAuthToken } from "@/lib/uploadAuth";

function safeNextPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "/profile";
  if (!trimmed.startsWith("/")) return "/profile";
  if (trimmed.startsWith("//")) return "/profile";
  return trimmed;
}

type RegisterResponse = {
  user: { userId: string; email: string };
  token: string;
  expiresAt: string;
};

export default function RegisterClient({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const safeNext = useMemo(() => safeNextPath(nextPath), [nextPath]);

  const [inviteCode, setInviteCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);

  const [busy, setBusy] = useState(false);

  const onSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (busy) return;

      const normalizedInviteCode = inviteCode.trim();
      const normalizedEmail = email.trim();
      const normalizedPassword = password;

      setBusy(true);
      try {
        if (!normalizedInviteCode || !normalizedEmail || !normalizedPassword) {
          toast({ variant: "error", title: "Enter your invite code, email, and password." });
          return;
        }

        const res = await fetch(apiPath("/v1/auth/register"), {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            inviteCode: normalizedInviteCode,
            email: normalizedEmail,
            password: normalizedPassword,
          }),
        });

        if (!res.ok) {
          if (res.status >= 400 && res.status < 500) {
            toast({
              variant: "error",
              title: "Registration failed.",
              description: "Check your invite code and try again.",
            });
            return;
          }
          toast({ variant: "error", title: "Registration failed.", description: `Status: ${res.status}` });
          return;
        }

        const data = (await res.json()) as RegisterResponse;
        if (!data?.token?.trim()) {
          toast({ variant: "error", title: "Registration failed. Please try again." });
          return;
        }

        storeAuthToken(data.token, remember);
        toast({ variant: "success", title: "Account created." });
        router.replace(safeNext);
        router.refresh();
      } catch (e) {
        toast({ variant: "error", title: (e as Error).message || "Registration failed" });
      } finally {
        setBusy(false);
      }
    },
    [busy, email, inviteCode, password, remember, router, safeNext, toast],
  );

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Create account</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Invite-only registration. Already have an account?{" "}
          <Link href="/login" className="text-foreground underline underline-offset-4 hover:opacity-90">
            Log in
          </Link>
          .
        </p>
      </div>

      <form
        onSubmit={onSubmit}
        className="rounded-2xl border border-border bg-surface p-5"
      >
        <div className="grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-medium">Invite code</span>
            <input
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="INVITE-XXXX"
              className={ui.control.base}
              autoComplete="off"
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={ui.control.base}
              autoComplete="username"
              disabled={busy}
            />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-medium">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Choose a strong password"
              className={ui.control.base}
              autoComplete="new-password"
              disabled={busy}
            />
          </label>

          <label className="flex items-start gap-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className={cx("mt-1", ui.control.checkbox)}
              disabled={busy}
            />
            <span>
              Remember on this device{" "}
              <span className="block text-xs text-muted-foreground">
                If unchecked, your session is stored only for this tab.
              </span>
            </span>
          </label>

          <button
            type="submit"
            disabled={busy}
            className={cx(ui.button.base, ui.button.primary, ui.button.md)}
          >
            {busy ? "Creating…" : "Create account"}
          </button>
        </div>
      </form>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <Link href="/" className="transition hover:text-foreground">
          Back to Browse
        </Link>
        <span>
          Next: <span className="text-foreground">{safeNext}</span>
        </span>
      </div>
    </div>
  );
}
