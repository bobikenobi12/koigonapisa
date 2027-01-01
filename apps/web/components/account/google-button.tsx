// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ErrorState } from "@/components/ui/error-state";
import { RATE_WINDOW } from "@/lib/account-client";
import { call } from "@/lib/api-client";
import { WaitError } from "./wait-error";

/** „Вход с Google“, with Google's own mark as its rules ask: the browser goes to Google and comes back signed in (lib/google-signin.ts). */
export function GoogleButton({ back }: { back?: string }) {
  const t = useTranslations("signin");
  const ta = useTranslations("account");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ key: "offline" | "failed" } | { wait: number }>();
  // back with the browser's own button: the page may come as it was left
  useEffect(() => {
    const ready = () => setBusy(false);
    window.addEventListener("pageshow", ready);
    return () => window.removeEventListener("pageshow", ready);
  }, []);
  const go = async () => {
    setBusy(true);
    setWrong(undefined);
    const r = await call<{ ok: boolean; url?: string }>("/api/account/google", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(back ? { back } : {}) });
    if (r.ok && r.data.ok && r.data.url) return window.location.assign(r.data.url);
    setBusy(false);
    const limited = r.ok ? r.status === 429 : r.reason === "rate-limited";
    setWrong(limited ? { wait: r.retryAfter ?? RATE_WINDOW } : { key: !r.ok && r.reason === "offline" ? "offline" : "failed" });
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <div>
        <button type="button" className="k-btn k-btn--lg" data-testid={busy ? "pending" : "google"} aria-busy={busy || undefined} disabled={busy} onClick={() => void go()}>
          {busy ? <span className="k-spin" aria-hidden="true" /> : <Mark />}
          <span>{busy ? ta("waiting") : t("google")}</span>
        </button>
      </div>
      {!wrong ? null : "wait" in wrong ? <WaitError seconds={wrong.wait} /> : <ErrorState inline reason={wrong.key} title={t(`errors.${wrong.key}`)} />}
    </div>
  );
}

const Mark = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
