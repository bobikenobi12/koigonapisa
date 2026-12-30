<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Subscriptions

One subscription gives an account the plan `pro`: the checker in Word, Google Docs and the browser, and the
followed acts, with the limits of `invite` ([`ACCESS.md`](ACCESS.md)). Paid by card through Stripe. **Off on
production; test mode only, on staging and in CI.**

## How it works

1. A signed-in account without access opens `/dostup` and presses the button. The amount on it is read from Stripe.
2. The server makes a Stripe customer that carries only the account's id and the site's host, and a Checkout
   session, and sends the browser to Stripe's page. Card, name and e-mail are typed there and stay there.
3. Stripe tells `POST /api/stripe/webhook`. The signature is checked. The event only says whose it is (`metadata`
   of the subscription: `purpose`, `site`, `account`); events of others end there, and Stripe is asked nothing.
   For ours the server asks Stripe for the customer's subscriptions and writes the result on the account
   (`syncBilling` in `apps/web/lib/billing.ts`), until a look changes nothing at a version that is still the
   last. So an event that comes twice, late or out of order does no harm. What could not be written answers
   500, and Stripe sends it again.
4. Back on `/dostup?obnovi=1` the page asks the server to look (`check`): the same `syncBilling`. The address
   itself proves nothing.
5. The button now opens Stripe's customer portal: card, invoices, stopping.

| At Stripe | Access |
|---|---|
| `active`, `trialing` | yes |
| `active`, stopped by its holder | yes, to the last day, which the page shows |
| `past_due` (a renewal is not paid: the paid period is over), `unpaid`, `paused` | no; back once it is paid |
| `canceled`, `incomplete`, `incomplete_expired` | no |

- On the account: `billing: { customer, subscription, on, until, ends }`. `until` is the end of the last period
  whose invoice is paid. Access holds while `on`, and at most three days after `until`: a renewal that nobody
  told us was refused gives three days, not a month.
- **Beside other access** (`accessBy` in `apps/web/lib/plans.ts`). A paid subscription gives access by itself; it
  is not written into `access`, so it neither takes over nor ends what an invite or a maintainer gave.
  `access.mjs revoke` blocks the account: no access although it pays, and no new subscription. Then end the
  subscription in Stripe as well; it is not ended for you. `revoke --given` takes only what was given, and whoever
  pays goes on. Only `unblock` and `grant` lift the block, no invite code. Whoever was revoked before 2027 is not
  marked as blocked: `revoke` them once more.
- **Deleting an account** first marks the customer at Stripe `closed`, closes the open page to pay on, ends every
  subscription at once and voids what is unpaid. If Stripe does not answer, the account is not deleted: it keeps what
  Stripe says of its subscription, and the mark is taken off at the next news after an hour. If someone
  still pays after that, the webhook ends it and logs `was deleted and then paid`: refund it by hand.
- **A customer deleted at Stripe** counts as no subscription; the next one makes a new customer.
- **A customer Stripe has never heard of** means a key of another account or mode. The log says `Stripe does not know`;
  an account with a subscription is then left as it is, and cannot be managed or deleted until the key is right.
- **One page to pay on per account**, by an idempotency key, and whoever has a live subscription is led to the
  portal. If there are two paid ones all the same, the log says `pays for 2 subscriptions`: end one and refund it.

## Someone who cannot sign in

Without a passkey and a КЕП nobody gets into the account, nor to the portal. `/usloviya` tells them to write to
inquiry@koigonapisa.bg from the address they paid with. Find the customer by that address in Stripe, end the
subscription there (at the end of the period, unless they ask otherwise) and answer. The site hears of it by itself.

## What is kept

At us: `cus_…`, `sub_…`, whether it is paid, until when, and when it stops. No card, name, address or e-mail. After
an account is deleted these stay in the history of the private repository. At Stripe the customer, its e-mail, its
invoices and payments stay; `closed` marks it.

## Settings

| Name | What | Secret |
|---|---|---|
| `BILLING_FROM` | the first day of subscriptions (Sofia time). Empty: no new ones, and no page speaks of them | no |
| `STRIPE_PRICE_PRO` | the price (`price_…`): active, every month or year. Empty: no new subscriptions | no |
| `STRIPE_PORTAL_CONFIG` | the portal's settings (`bpc_…`), without changing plans. Required: empty, there are no new subscriptions and no portal | no |
| `STRIPE_SECRET_KEY` | the key donations use | yes |
| `STRIPE_WEBHOOK_SECRET` | the signing secret of the endpoint | yes |

The endpoint: `<site>/api/stripe/webhook` with `checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`,
`customer.subscription.resumed`, `customer.deleted`, `invoice.paid`, `invoice.payment_failed`. `/api/donate/webhook` is the same
handler: one endpoint is enough for donations too.

The secret of a new endpoint goes straight into the container app, never on a screen or in a file.

While `BILLING_FROM` is empty, `/dostup` is as without billing, and no page or script has a word about it. From
that day on `/usloviya` has a short part about the subscription and `/poveritelnost` a line about Stripe (texts in
`billing` of `messages/bg.json`), and their date moves to `BILLING_FROM`. Both are drawn by the running server.
To stop only new subscriptions, take `STRIPE_PRICE_PRO` away: those already made are renewed, managed and ended as
before, and the two pages go on speaking of them. They need `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PORTAL_CONFIG`.

## Switching it on

1. In Stripe: a product, a price, the portal's settings (stopping at the end of the period), the endpoint above.
2. The endpoint's secret with `scripts/set-stripe-keys.sh <app>`.
3. `az containerapp update -g koigonapisa -n <app> --set-env-vars STRIPE_PRICE_PRO=… STRIPE_PORTAL_CONFIG=… BILLING_FROM=…`

No new ones: `--remove-env-vars STRIPE_PRICE_PRO`. `BILLING_FROM` goes only when no subscription is left.

**The portal's settings must not allow changing plans** (`features.subscription_update.enabled: false`): a changed plan
would give the same access at another price.

**Before changing `STRIPE_SECRET_KEY` to another account or from test to live**, end or move every subscription: the
new key does not know the old customers.

A restricted key needs to write Customers, Checkout Sessions, Subscriptions, Invoices and Customer portal, and to read Prices.

## Testing

`gh workflow run stripe-e2e.yml --ref <branch> -f what=billing` builds the site on a runner, brings the sandbox's
events to it with `stripe listen` (whose signing secret lives only in that run) and walks: paid without coming
back, stopped, ended; and, on Stripe's test clock, renewed after a month, refused after two, paid after all. `-f what=billing-staging` walks staging: paid, back,
Word linked, stopped with the button in Stripe's portal, a refused renewal; the last two reach the site
through the sandbox's endpoint for staging alone. `apps/web/tests/billing.test.ts` has the transitions without Stripe.

Staging and CI share a sandbox with another product, so each site minds only what carries its own host. The
price there is a placeholder. Staging forgets its accounts at every deploy; their test subscriptions stay in the sandbox.

## Not tested

- Live mode, a real card, 3-D Secure in Checkout, Apple Pay and Google Pay.
- Refunds and disputes: they do not change access by themselves; end the subscription in Stripe.

## Open, for the owner

- The price, and whether there is a yearly one or a trial.
- Who the seller is: whose Stripe account, and what name stands on the page, the receipt and the card statement.
- VAT and invoices: whether tax is added or included, what document the buyer gets, whether a firm's name and ЕИК are asked for.
- Refunds, and whether the buyer must accept the terms. Checkout asks for no agreement now.
- One subscription per firm or per person.
- The terms say it renews every month: a yearly price needs another sentence.
