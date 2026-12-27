// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogButton } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { FieldError } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Tabs } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";

/** The parts of /dizain that need a hand: windows, toasts, tabs, a button that works and one that fails. */
export function ButtonStates() {
  const [a, setA] = useState<"idle" | "pending" | "success" | "failed">("idle");
  const run = (end: "success" | "failed") => {
    setA("pending");
    window.setTimeout(() => {
      setA(end);
      window.setTimeout(() => setA("idle"), 2000);
    }, 1200);
  };
  return (
    <div className="flex flex-wrap gap-3">
      <Button variant="primary" state={a} stateLabel={a === "pending" ? "Проверяваме…" : a === "success" ? "Проверено" : "Не се получи"} onClick={() => run("success")}>
        Проверете
      </Button>
      <Button disabled={a !== "idle"} onClick={() => run("failed")}>Опитайте с грешка</Button>
    </div>
  );
}

export function Windows() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-3">
      <DialogButton label="Отворете прозорец" title="Как се чете един проблем" sheet>
        <p>Отляво е текстът, който препраща. Отдясно е текстът, към който води. Между тях пише защо връзката не работи.</p>
      </DialogButton>
      <Button variant="danger" icon="bin" onClick={() => setOpen(true)}>Изтрийте профила</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Да изтрием ли профила?"
        foot={
          <>
            <Button variant="danger" onClick={() => { setOpen(false); toast("Профилът е изтрит"); }}>Изтрийте</Button>
            <Button onClick={() => setOpen(false)}>Отказ</Button>
          </>
        }
      >
        <p>Отговорите Ви остават, но без името Ви. Това не може да се върне.</p>
      </Dialog>
      <Button onClick={() => toast("Запазено", { label: "Върнете", run: () => toast("Върнато") })}>Покажете съобщение</Button>
    </div>
  );
}

export function Controls() {
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-x-8">
        <Switch defaultChecked>Само действащи текстове</Switch>
        <Switch>Покажете отменените</Switch>
        <Switch disabled>Изключено</Switch>
      </div>
      <Tabs
        label="Начини за потвърждаване"
        items={[
          { key: "card", label: "С карта", content: <p>Сложете картата с електронния подпис в четеца и изберете сертификата си.</p> },
          { key: "file", label: "С файл", content: <p>Изтеглете файла, подпишете го и го качете тук.</p> },
        ]}
      />
    </div>
  );
}

const LONG = "Проверих текста в „Държавен вестник“. Алинея 13 е обявена за противоконституционна през 2012 г., а препратката е приета през 2018 г.";

export function LongText() {
  return (
    <div>
      <label htmlFor="d-note" className="k-label">Бележка</label>
      <Textarea id="d-note" maxLength={160} defaultValue={LONG} />
      <FieldError>Попълнете това поле.</FieldError>
    </div>
  );
}

/** The errors with their buttons: the wait after a 429 counts down. */
export function Errors() {
  const [n, setN] = useState(0);
  const again = () => setN(n + 1);
  return (
    <div className="grid gap-4">
      <ErrorState onRetry={again} title="Търсенето не отговори."><p>Написаното остава. Може да опитате пак или да отворите закона от списъка.</p></ErrorState>
      <ErrorState inline reason="offline" onRetry={again} />
      <ErrorState inline reason="limited" retryAfter={42} onRetry={again} />
      <ErrorState inline reason="timeout" onRetry={again} busy />
    </div>
  );
}
