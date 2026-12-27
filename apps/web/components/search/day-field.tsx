// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef } from "react";
import { DateField } from "@/components/ui/date-field";

/** „Текстове към дата“ in the filters. Applies half a second after the date is whole and within our texts, or is emptied. */
export function DayField({ label, day = "", min, max }: { label: string; day?: string; min: string; max: string }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <DateField
      inline
      label={label}
      name="den"
      defaultDay={day}
      min={min}
      max={max}
      inputRef={field}
      className="max-sm:justify-between"
      onDay={(d) => {
        clearTimeout(timer.current);
        if (d === undefined || d === day) return;
        timer.current = setTimeout(() => field.current?.form?.requestSubmit(), 500);
      }}
    />
  );
}
