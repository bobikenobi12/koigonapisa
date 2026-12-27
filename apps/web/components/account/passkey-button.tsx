// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { RATE_WINDOW } from "@/lib/account-client";
import { ceremony, mayHaveChanged, passkeysSupported, type PasskeyKind } from "@/lib/passkey-client";
import { WaitError } from "./wait-error";

/** What went wrong with a passkey, in `account.errors.<key>`. */
const ERROR_KEYS = new Set(["unsupported", "cancelled", "expired", "unknown", "not-configured", "limit", "taken", "verification", "offline", "network", "timeout", "create-unsure"]);

/**
 * „Влезте с ключ за достъп“ / „Създайте профил“ / „Добавете ключ“ (lib/passkey-client.ts). `onDone`
 * runs when it worked, and `onUnsure` when the reply was lost, so the dialog asks who is signed in.
 */
export function PasskeyButton({ kind, label, onDone, onUnsure, primary = false }: { kind: PasskeyKind; label: string; onDone: () => void; onUnsure?: () => void; primary?: boolean }) {
  const t = useTranslations("account");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; retryAfter?: number }>();
  const running = useRef(false);

  // the dialog is drawn only in the browser, so this is known before anyone taps
  if (!passkeysSupported()) return <p className="text-ink-2">{t("errors.unsupported")}</p>;

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    const r = await ceremony(kind);
    running.current = false;
    setBusy(false);
    if (r.ok) return onDone();
    setError({ key: r.reason, retryAfter: r.retryAfter });
    if (mayHaveChanged(r.reason)) onUnsure?.();
  };
  const text = (key: string) => (key === "signed-out" ? t("note.signedOut") : ERROR_KEYS.has(key) ? t(`errors.${key}` as "errors.failed") : t("errors.failed"));

  return (
    <div className="grid grid-cols-1 gap-3">
      <div>
        <Button variant={primary ? "primary" : "secondary"} size={primary ? "lg" : "md"} state={busy ? "pending" : "idle"} stateLabel={t("waiting")} onClick={() => void run()} data-testid={busy ? "pending" : `passkey-${kind}`}>
          {label}
        </Button>
      </div>
      {!error ? null : error.key === "rate-limited" ? (
        <WaitError seconds={error.retryAfter ?? RATE_WINDOW} />
      ) : error.key === "cancelled" ? (
        // closing the browser's own dialog is not an error
        <p role="status" className="text-small text-ink-2">{text(error.key)}</p>
      ) : (
        <ErrorState inline reason={error.key === "offline" ? "offline" : "failed"} title={text(error.key)} />
      )}
    </div>
  );
}
