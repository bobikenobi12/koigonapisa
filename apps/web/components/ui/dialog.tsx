// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button, IconButton } from "./button";
import { cx } from "./cx";

/**
 * A modal window in the browser's own <dialog>: keeps Tab inside, closes on Esc and on a click
 * outside, gives the focus back to what opened it. `sheet` makes it rise from the bottom edge on a
 * phone. For something to answer or to do; to show something use Inspect or a Popover.
 */
export function Dialog({ open, onClose, title, foot, sheet, children }: { open: boolean; onClose: () => void; title: ReactNode; /** The buttons, the main one first. */ foot?: ReactNode; sheet?: boolean; children: ReactNode }) {
  const t = useTranslations("ui.common");
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={cx("k-dialog", sheet && "k-dialog--sheet")}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="k-dialog__head">
        <h2 id={id} className="text-title">{title}</h2>
        <IconButton icon="close" label={t("close")} noTip onClick={() => ref.current?.close()} />
      </div>
      <div className="k-dialog__body">{children}</div>
      {foot ? <div className="k-dialog__foot">{foot}</div> : null}
    </dialog>
  );
}

/** A button and its window, for a page drawn on the server. */
export function DialogButton({ label, title, sheet, children, ...button }: { label: ReactNode; title: ReactNode; sheet?: boolean; children: ReactNode } & Omit<ComponentProps<typeof Button>, "children" | "title">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button aria-haspopup="dialog" {...button} onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title} sheet={sheet}>{children}</Dialog>
    </>
  );
}
