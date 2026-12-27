// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { ComponentProps, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "./button";

/** The submit button of a form with a server action: busy by itself while the action runs. */
export function SubmitButton({ pendingLabel, children, ...rest }: { pendingLabel: ReactNode } & Omit<ComponentProps<typeof Button>, "state" | "stateLabel" | "type">) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" state={pending ? "pending" : "idle"} stateLabel={pendingLabel} {...rest}>
      {children}
    </Button>
  );
}
