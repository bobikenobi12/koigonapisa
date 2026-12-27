// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "./button";
import { cx } from "./cx";
import { Icon } from "./icon";

export type ErrorReason = "failed" | "offline" | "timeout" | "limited" | "unavailable";

/** What went wrong with a fetch, for ErrorState: `const r = await readFailure(response or error)`. */
export function reasonOf(e: unknown): { reason: ErrorReason; retryAfter?: number } {
  if (e instanceof Response) {
    if (e.status === 429) return { reason: "limited", retryAfter: Math.max(1, Number(e.headers.get("Retry-After")) || 30) };
    return { reason: e.status === 503 || e.status === 502 || e.status === 504 ? "unavailable" : "failed" };
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) return { reason: "offline" };
  if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) return { reason: "timeout" };
  return { reason: "failed" };
}

/**
 * Something failed: what happened, in one sentence, and the button that tries it again. `inline`
 * beside the control that failed, otherwise in place of the part of the page. What the reader has
 * typed stays. After a 429 it counts the seconds down and only then lets them try.
 */
export function ErrorState({ reason = "failed", retryAfter, onRetry, retryHref, busy, inline, title, children }: { reason?: ErrorReason; retryAfter?: number; onRetry?: () => void; retryHref?: string; /** The new try is running. */ busy?: boolean; inline?: boolean; /** Instead of the sentence for the reason. */ title?: ReactNode; children?: ReactNode }) {
  const t = useTranslations("ui.states");
  const [left, setLeft] = useState(retryAfter ?? 0);
  const [seen, setSeen] = useState(retryAfter);
  if (seen !== retryAfter) {
    setSeen(retryAfter);
    setLeft(retryAfter ?? 0);
  }
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearInterval(id);
  }, [waiting]);

  const text = title ?? (reason === "limited" ? (waiting ? t("limited", { seconds: left }) : t("limitedOver")) : t(reason));
  const retry = onRetry ? (
    <Button size={inline ? "sm" : "md"} icon="refresh" onClick={onRetry} disabled={waiting} state={busy ? "pending" : "idle"} data-testid="retry">
      {t("retry")}
    </Button>
  ) : retryHref ? (
    <ButtonLink size={inline ? "sm" : "md"} icon="refresh" href={retryHref} data-testid="retry">{t("retry")}</ButtonLink>
  ) : null;

  // the seconds change every second: only the first number is read aloud
  return (
    <div data-testid="error-state" role="alert" aria-atomic="false" aria-relevant="additions" data-tone="error" className={inline ? cx("k-note", retry && "k-note--act") : "k-blank"}>
      <Icon name={reason === "offline" ? "offline" : "warn"} />
      <div className={cx(inline && "flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-2")}>
        <p className={inline ? "" : "font-serif text-item"}>{text}</p>
        {children ? <div className="mt-1 max-w-[42em] text-ink-2">{children}</div> : null}
        {retry ? <div className={inline ? "" : "mt-4"}>{retry}</div> : null}
      </div>
    </div>
  );
}
