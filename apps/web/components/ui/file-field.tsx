// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useId, useState, type ComponentProps } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";

/**
 * A file to send, in the site's own words: the browser writes „Choose File“ in its own language. The
 * browser's field lies over the drawn one, unseen: a click, a dropped file, Tab and Enter work as ever.
 */
export function FileField({ button, empty, className, onFile, "aria-describedby": described, ...rest }: { /** „Изберете файл“ */ button: string; /** What stands there before a file is chosen. */ empty: string; /** For a file that is read here. Without it the form sends the file. */ onFile?: (file: File | undefined) => void } & Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "title">) {
  const id = useId();
  const [name, setName] = useState("");
  return (
    <div data-testid="file-field" className={cx("k-field relative !pl-1.5", rest["aria-invalid"] && "!border-red", className)}>
      <span aria-hidden="true" className="flex shrink-0"><span className="k-btn k-btn--sm"><Icon name="doc" />{button}</span></span>
      <span id={id} className={cx("min-w-0 truncate py-2 text-small", !name && "text-ink-2")}>{name || empty}</span>
      <input
        {...rest}
        type="file"
        // the tip of the mouse would be in the browser's language too
        title={name || empty}
        aria-describedby={cx(described, id)}
        onChange={(e) => {
          const file = e.target.files?.[0];
          setName(file?.name ?? "");
          onFile?.(file);
        }}
        className="absolute inset-0 size-full cursor-pointer !p-0 opacity-0"
      />
    </div>
  );
}
