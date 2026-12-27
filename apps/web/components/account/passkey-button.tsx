// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { waitMinutes } from "@/lib/api-client";
import { ceremony, mayHaveChanged, passkeysSupported, type PasskeyKind } from "@/lib/passkey-client";

/** What went wrong with a passkey, in `account.errors.<key>`. */
const ERROR_KEYS = new Set(["unsupported", "cancelled", "expired", "unknown", "not-configured", "limit", "taken", "verification", "offline", "network", "timeout", "create-unsure"]);

/**
 * „Влезте с ключ за достъп“ / „Създайте профил“ / „Добавете ключ“ (lib/passkey-client.ts). `onDone`
 * runs when it worked, and `onUnsure` when the reply was lost, so the dialog asks who is signed in.
 */
export function PasskeyButton({ kind, label, onDone, onUnsure, primary = false }: { kind: PasskeyKind; label: string; onDone: () => void; onUnsure?: () => void; primary?: boolean }) {
  const t = useTranslations("account");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; minutes?: number }>();
  const running = useRef(false);

  // the dialog is drawn only in the browser, so this is known before anyone taps
  if (!passkeysSupported()) return <p className="text-[13px] text-text-secondary">{t("errors.unsupported")}</p>;

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    const r = await ceremony(kind);
    running.current = false;
    setBusy(false);
    if (r.ok) return onDone();
    setError({ key: r.reason, minutes: waitMinutes(r.retryAfter, 10) });
    if (mayHaveChanged(r.reason)) onUnsure?.();
  };
  const text = (e: { key: string; minutes?: number }) =>
    e.key === "rate-limited" ? t("note.rate", { minutes: e.minutes ?? 10 }) : e.key === "signed-out" ? t("note.signedOut") : ERROR_KEYS.has(e.key) ? t(`errors.${e.key}` as "errors.failed") : t("errors.failed");

  return (
    <div>
      <button type="button" disabled={busy} className={`ui-btn ${primary ? "ui-btn--primary" : "ui-btn--secondary"} ui-btn--lg disabled:opacity-50`} onClick={() => void run()}>
        {busy ? t("waiting") : label}
      </button>
      {error ? (
        // closing the browser's own dialog is not an error
        <p role={error.key === "cancelled" ? "status" : "alert"} className="mt-2 text-[13px] text-text-secondary">{text(error)}</p>
      ) : null}
    </div>
  );
}
