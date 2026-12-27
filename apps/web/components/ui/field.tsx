// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useId, type ComponentProps, type ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="k-err">
      <Icon name="warn" />
      <span>{children}</span>
    </p>
  );
}

/** What a control needs to point at its label, hint and error. */
export interface FieldIds {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

/**
 * Label above, control, then a hint or, when the server or the check refused it, the error with
 * what to do. `children` gets the ids: `<Field label="Имейл" error={e}>{(f) => <Input {...f} name="email" />}</Field>`.
 */
export function Field({ label, hint, error, optional, className, children }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; /** „по желание“, after the label. */ optional?: ReactNode; className?: string; children: (ids: FieldIds) => ReactNode }) {
  const id = useId();
  const described = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="k-label">
        {label}
        {optional ? <span className="font-normal text-ink-3"> – {optional}</span> : null}
      </label>
      {children({ id, ...(described ? { "aria-describedby": described } : {}), ...(error ? { "aria-invalid": true as const } : {}) })}
      {error ? <FieldError id={`${id}-e`}>{error}</FieldError> : hint ? <p id={`${id}-h`} className="k-hint">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cx("k-input", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: ComponentProps<"select">) {
  return <select className={cx("k-input", className)} {...rest}>{children}</select>;
}

/** A date, in the browser's own calendar. `min` and `max` are the first and the last day we have. */
export function DateInput({ className, ...rest }: Omit<ComponentProps<"input">, "type">) {
  return <input type="date" className={cx("k-input", className)} {...rest} />;
}

/** A search field with its magnifier; `big` is the one on the home page and at the top of /tarsene. */
export function SearchInput({ label, big, children, className, ...rest }: { /** Read aloud; the placeholder is not a name. */ label: string; big?: boolean; /** A button inside the field, at the right. */ children?: ReactNode } & Omit<ComponentProps<"input">, "type" | "children">) {
  return (
    <div className={cx("k-field", big && "k-field--big", className)}>
      <Icon name="search" />
      <input type="search" aria-label={label} autoComplete="off" spellCheck={false} maxLength={200} {...rest} />
      {children}
    </div>
  );
}

interface ChoiceProps extends Omit<ComponentProps<"input">, "type"> {
  children: ReactNode;
  /** One line under the label. */
  hint?: ReactNode;
  /** Each choice in its own box, for the main question of a form. */
  box?: boolean;
}

function Choice({ type, children, hint, box, className, ...rest }: ChoiceProps & { type: "checkbox" | "radio" }) {
  return (
    <label className={cx("k-choice", box && "k-choice--box", className)}>
      <input type={type} {...rest} />
      <span>
        {children}
        {hint ? <small>{hint}</small> : null}
      </span>
    </label>
  );
}

export const Checkbox = (p: ChoiceProps) => <Choice type="checkbox" {...p} />;
export const Radio = (p: ChoiceProps) => <Choice type="radio" {...p} />;

/** Radios or checkboxes that answer one question. */
export function ChoiceGroup({ legend, error, row, children }: { legend: ReactNode; error?: ReactNode; row?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? id : undefined} className="min-w-0">
      <legend className="k-label">{legend}</legend>
      <div className={row ? "flex flex-wrap gap-2.5" : "grid"}>{children}</div>
      {error ? <FieldError id={id}>{error}</FieldError> : null}
    </fieldset>
  );
}
