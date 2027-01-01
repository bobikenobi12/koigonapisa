// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { WaitError } from "@/components/account/wait-error";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { TextLink } from "@/components/ui/link";
import { follows, sendFollow, type FollowProblem } from "@/lib/watch-client";
import { useWho } from "@/lib/who-store";

function Problem({ of: p }: { of: FollowProblem }) {
  const t = useTranslations("account");
  if (p.reason === "rate") return <WaitError seconds={p.retryAfter!} />;
  if (p.reason === "limit") return <ErrorState inline title={t("follow.limit")}><TextLink href="/sledeni" prefetch={false} look="action">{t("follow.page")}</TextLink></ErrorState>;
  return <ErrorState inline reason={p.reason === "offline" ? "offline" : "failed"} title={t(p.reason === "signed-out" ? "note.signedOut" : p.reason === "offline" ? "note.offline" : "note.failed")} />;
}

/**
 * „Следете“ on the page of an act or a provision, „Спрете“ once it is followed. There is nothing for a
 * reader whose account may not follow: who that is, the profile in the bar has asked already (lib/who-store.ts).
 */
export function FollowButton({ act, unit = "", name }: { act: string; /** The provision; without it the whole act. */ unit?: string; /** „чл. 92 от ЗДДС“, for the button's name. */ name: string }) {
  const t = useTranslations("account.follow");
  const who = useWho();
  const may = who.at === "known" && who.view.signedIn && who.view.access === true && !who.view.free;
  const [on, setOn] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FollowProblem>();
  useEffect(() => {
    if (!may) return;
    let live = true;
    void follows(act, unit).then((now) => {
      if (live) setOn(now);
    });
    return () => {
      live = false;
    };
  }, [may, act, unit]);
  if (!may || on === undefined) return null;
  const press = async () => {
    setBusy(true);
    setProblem(undefined);
    const p = await sendFollow({ op: on ? "unfollow" : "follow", act, slug: unit });
    setBusy(false);
    setProblem(p);
    if (!p) setOn(!on);
  };
  return (
    <>
      <Button icon={on ? "check" : "plus"} aria-label={t(on ? "stopName" : "startName", { name })} data-testid="follow" data-on={on} state={busy ? "pending" : "idle"} stateLabel={t("wait")} onClick={() => void press()}>
        {t(on ? "stop" : "start")}
      </Button>
      {problem ? <div className="basis-full"><Problem of={problem} /></div> : null}
    </>
  );
}

/** „Спрете“ beside a row of the list on /sledeni; the page is then drawn again without it. */
export function UnfollowButton({ act, unit, name }: { act: string; unit: string; name: string }) {
  const t = useTranslations("account.follow");
  const router = useRouter();
  const [drawing, draw] = useTransition();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<FollowProblem>();
  const press = async () => {
    setBusy(true);
    setProblem(undefined);
    const p = await sendFollow({ op: "unfollow", act, slug: unit });
    setBusy(false);
    setProblem(p);
    if (!p) draw(() => router.refresh());
  };
  return (
    <>
      <Button size="sm" variant="quiet" className="max-sm:-ml-2.5" aria-label={t("stopName", { name })} state={busy || drawing ? "pending" : "idle"} stateLabel={t("wait")} onClick={() => void press()}>{t("stop")}</Button>
      {problem ? <div className="basis-full"><Problem of={problem} /></div> : null}
    </>
  );
}
