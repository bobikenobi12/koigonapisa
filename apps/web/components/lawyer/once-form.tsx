// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** A form whose server action leaves the page (a redirect to the КЕП gateway): the second click waits. */
export function OnceForm({ action, id, hidden, children }: { action: (form: FormData) => Promise<void>; id?: string; hidden?: boolean; children?: ReactNode }) {
  const sent = useRef(false);
  useEffect(() => {
    // back from the gateway to a page the browser kept: it may be sent again
    const shown = () => void (sent.current = false);
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
  return (
    <form
      id={id}
      hidden={hidden}
      action={async (form) => {
        try {
          await action(form);
        } finally {
          sent.current = false;
        }
      }}
      onSubmit={(e) => {
        if (sent.current) e.preventDefault();
        sent.current = true;
      }}
    >
      {children}
    </form>
  );
}

/** A form's button, off while its action runs. */
export function PendingButton({ className, pending, children }: { className?: string; pending: string; children: ReactNode }) {
  const { pending: busy } = useFormStatus();
  return (
    <button type="submit" disabled={busy} className={className}>
      {busy ? pending : children}
    </button>
  );
}
