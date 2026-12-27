// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useState, type ComponentProps } from "react";
import { cx } from "./cx";

/** A long text. With `maxLength` it counts what is left once a fifth remains; the server checks again. */
export function Textarea({ maxLength, className, defaultValue, onChange, ...rest }: Omit<ComponentProps<"textarea">, "value"> & { defaultValue?: string }) {
  const t = useTranslations("ui.field");
  const [n, setN] = useState(defaultValue?.length ?? 0);
  const left = maxLength === undefined ? undefined : maxLength - n;
  const near = left !== undefined && maxLength !== undefined && left <= maxLength / 5;
  return (
    <>
      <textarea
        className={cx("k-input", className)}
        defaultValue={defaultValue}
        maxLength={maxLength}
        onChange={(e) => {
          setN(e.target.value.length);
          onChange?.(e);
        }}
        {...rest}
      />
      {maxLength !== undefined ? (
        <p className="k-count" data-over={left === 0} aria-live={near ? "polite" : "off"}>
          {near ? t("left", { count: left }) : t("max", { count: maxLength })}
        </p>
      ) : null}
    </>
  );
}
