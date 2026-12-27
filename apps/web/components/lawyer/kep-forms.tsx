// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { cardSignIn, forgetKep } from "@/app/[locale]/za-yuristi/actions";
import { CARD_SIGN_IN, FORGET_KEP } from "@/lib/lawyer-form-ids";
import { OnceForm } from "./once-form";

/**
 * Two small forms that buttons inside the answer's form submit by id (a form can't hold a form):
 * „Вход с КЕП“ that comes back to this problem, and „Друг КЕП“. They show nothing themselves.
 */
export function KepForms({ finding }: { finding?: string }) {
  return (
    <>
      <OnceForm id={CARD_SIGN_IN} action={cardSignIn} hidden>
        {finding ? <input type="hidden" name="finding" value={finding} /> : null}
      </OnceForm>
      <OnceForm id={FORGET_KEP} action={forgetKep} hidden />
    </>
  );
}
