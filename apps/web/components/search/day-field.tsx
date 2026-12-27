// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef } from "react";
import { DateInput } from "@/components/ui/field";

/**
 * „Текстове към дата“ in the filters. Applies when the date is whole and within our texts; while the
 * year is typed the browser already reports years such as 0201, which are let pass.
 */
export function DayField({ label, day, min, max }: { label: string; day?: string; min: string; max: string }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <label className="flex items-center gap-2.5 max-sm:justify-between">
      <span>{label}</span>
      <DateInput
        name="den"
        defaultValue={day}
        min={min}
        max={max}
        className="!w-auto"
        onChange={(e) => {
          const input = e.currentTarget;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            if (input.value !== (day ?? "") && (!input.value || input.validity.valid)) input.form?.requestSubmit();
          }, 500);
        }}
      />
    </label>
  );
}
