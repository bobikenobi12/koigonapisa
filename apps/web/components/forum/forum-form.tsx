// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import type { IconName } from "@/components/ui/icon";

/**
 * A form of the forum. It posts without JavaScript too; with it the second click waits, the button
 * says what is happening, and what was typed stays when it is refused or the connection drops
 * (React empties a form after its own action, so the action is called here instead).
 */
export function ForumForm({ action, label, busy, name, variant = "primary", size, icon, className, children }: { action: (form: FormData) => Promise<void>; label: ReactNode; busy: string; /** Read aloud, when the button's words are not enough. */ name?: string; variant?: ButtonVariant; size?: ButtonSize; icon?: IconName; className?: string; children?: ReactNode }) {
  const t = useTranslations("ui.states");
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  return (
    <form
      action={action}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (running.current) return;
        running.current = true;
        setFailed(false);
        const form = new FormData(e.currentTarget);
        start(async () => {
          try {
            await action(form);
          } catch (error) {
            // the answer is a redirect: Next follows it
            unstable_rethrow(error);
            setFailed(true);
          } finally {
            running.current = false;
          }
        });
      }}
    >
      {children}
      <Button type="submit" variant={variant} size={size} icon={icon} aria-label={name} state={pending ? "pending" : "idle"} stateLabel={busy}>{label}</Button>
      {failed ? <div className="mt-2"><ErrorState inline title={t("failed")} /></div> : null}
    </form>
  );
}
