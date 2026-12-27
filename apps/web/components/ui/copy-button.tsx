// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton, type ButtonSize, type ButtonVariant } from "./button";
import { toast } from "./toast";

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies `text` and says so on itself for two seconds. If the browser refuses, the text is shown to copy by hand. */
export function CopyButton({ text, children, variant, size, iconOnly }: { text: string; /** „Копирайте цитата“ */ children: string; variant?: ButtonVariant; size?: ButtonSize; iconOnly?: boolean }) {
  const t = useTranslations("ui.copy");
  const [state, setState] = useState<"idle" | "success" | "failed">("idle");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = async () => {
    const ok = await copy(text);
    setState(ok ? "success" : "failed");
    window.clearTimeout(timer.current);
    if (ok) timer.current = window.setTimeout(() => setState("idle"), 2000);
  };
  return (
    <span className="inline-grid justify-items-start gap-1.5">
      {iconOnly ? (
        <IconButton icon={state === "success" ? "check" : "copy"} label={state === "success" ? t("done") : children} size="sm" onClick={run} />
      ) : (
        <Button icon="copy" variant={variant} size={size} state={state === "success" ? "success" : "idle"} stateLabel={t("done")} onClick={run}>{children}</Button>
      )}
      <span role="status" className={state === "failed" ? "max-w-[24em] text-small text-red" : "sr-only"}>
        {state === "success" ? t("done") : state === "failed" ? t("failed") : ""}
      </span>
      {state === "failed" ? <input readOnly value={text} aria-label={children} className="k-input" onFocus={(e) => e.target.select()} autoFocus /> : null}
    </span>
  );
}

/** The phone's own „Споделяне“ where there is one; elsewhere the address is copied. `url` is a path or a full address. */
export function ShareButton({ url, title, text, children, variant, size }: { url: string; title: string; text?: string; children?: ReactNode; variant?: ButtonVariant; size?: ButtonSize }) {
  const t = useTranslations("ui.copy");
  const run = async () => {
    const full = new URL(url, window.location.origin).href;
    if (typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ url: full, title, text });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    toast((await copy(full)) ? t("address") : t("failed"));
  };
  return <Button icon="share" variant={variant} size={size} onClick={run}>{children ?? t("share")}</Button>;
}

/** Print, where the browser does it. `disabled` while what is to be printed is still on its way. */
export function PrintButton({ children, variant, size, disabled }: { children: ReactNode; variant?: ButtonVariant; size?: ButtonSize; disabled?: boolean }) {
  // the fonts first: a sheet printed before them comes out in another face
  return <Button icon="print" variant={variant} size={size} disabled={disabled} onClick={() => void document.fonts.ready.then(() => window.print())}>{children}</Button>;
}
