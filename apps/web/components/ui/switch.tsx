// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useState, type ReactNode } from "react";

/** On or off, at once, without „Запазете“. For a choice sent with a form use Checkbox. */
export function Switch({ checked, defaultChecked = false, onChange, disabled, children }: { checked?: boolean; defaultChecked?: boolean; onChange?: (on: boolean) => void; disabled?: boolean; children: ReactNode }) {
  const [own, setOwn] = useState(defaultChecked);
  const on = checked ?? own;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      className="k-switch"
      onClick={() => {
        setOwn(!on);
        onChange?.(!on);
      }}
    >
      <span aria-hidden="true" />
      <span>{children}</span>
    </button>
  );
}
