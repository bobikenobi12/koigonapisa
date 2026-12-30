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
2. The server makes a Stripe customer that carries only the account's id, and a Checkout session, and sends the
   browser to Stripe's page. Card, name and e-mail are typed there and stay there.
3. Stripe tells `POST /api/stripe/webhook`. The signature is checked. From the event only the customer is read;
   the server then asks Stripe for the customer's subscriptions and writes the result on the account
   (`syncBilling` in `apps/web/lib/billing.ts`). So an event that comes twice, late or out of order does no harm.
   What could not be written answers 500, and Stripe sends it again.
4. Back on `/dostup?obnovi=1` the page asks the server to look (`check`): the same `syncBilling`. The address
   itself proves nothing.
5. The button now opens Stripe's customer portal: card, invoices, stopping.

| At Stripe | Access |
|---|---|
| `active`, `trialing` | yes |
| `active`, stopped by its holder | yes, to the last day, which the page shows |
| `past_due` (a renewal is not paid: the paid period is over), `unpaid`, `paused` | no; back once it is paid |
| `canceled`, `incomplete`, `incomplete_expired` | no |

- On the account: `billing: { customer, subscription, on, ends }` and the usual `access`, with `until`, the end
  of what is paid. Without any news from Stripe access ends by itself three days after `until`.
- Access from an invite or a maintainer is not touched by a subscription, and `/dostup` offers none to whoever has it.
- An account that is deleted is first cancelled at Stripe, at once. If Stripe does not answer, it is not deleted.
- One open page to pay on per account, and whoever has a live subscription is led to the portal, so nobody pays twice.

## Settings

| Name | What | Secret |
|---|---|---|
| `BILLING_FROM` | the day from which subscriptions are taken (Sofia time). Empty: none | no |
| `STRIPE_PRICE_PRO` | the price (`price_…`): active, every month or year. Empty: no billing at all | no |
| `STRIPE_PORTAL_CONFIG` | the portal's settings (`bpc_…`); empty: the account's default | no |
| `STRIPE_SECRET_KEY` | the key donations use | yes |
| `STRIPE_WEBHOOK_SECRET` | the signing secret of the endpoint | yes |

The endpoint: `<site>/api/stripe/webhook` with `checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`,
`customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed`. `/api/donate/webhook` is the same
handler: one endpoint is enough for donations too.

The secret of a new endpoint goes straight into the container app, never on a screen or in a file.

While `BILLING_FROM` is empty, `/dostup` is as without billing, and no page or script has a word about it. While
it is on, `/usloviya` has a short part about the subscription and `/poveritelnost` a line about Stripe (texts in
`billing` of `messages/bg.json`), and their date moves to `BILLING_FROM`. Both are drawn by the running server.
Emptying it later stops new subscriptions only: those already made are renewed, managed and ended as before, as
long as `STRIPE_PRICE_PRO` stays.

## Switching it on

1. In Stripe: a product, a price, the portal's settings (stopping at the end of the period), the endpoint above.
2. The endpoint's secret with `scripts/set-stripe-keys.sh <app>`.
3. `az containerapp update -g koigonapisa -n <app> --set-env-vars STRIPE_PRICE_PRO=… STRIPE_PORTAL_CONFIG=… BILLING_FROM=…`

Off again: `--remove-env-vars BILLING_FROM`.

A restricted key needs to write Customers, Checkout Sessions, Subscriptions and Customer portal, and to read Prices.

## Testing

`gh workflow run stripe-e2e.yml --ref <branch> -f what=billing` builds the site on a runner, brings the sandbox's
events to it with `stripe listen` (whose signing secret lives only in that run) and walks: paid without coming
back, stopped, ended; and, on Stripe's test clock, renewed after a month, refused after two, paid after all. `-f what=billing-staging` walks staging: paid, back,
Word linked, stopped with the button in Stripe's portal, a refused renewal; the last two reach the site
through the sandbox's endpoint for staging alone. `apps/web/tests/billing.test.ts` has the transitions without Stripe.

Staging and CI share a sandbox with another product, so each site ignores customers that are not its own. The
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
- The terms say it renews every month: a yearly price needs another sentence. If new subscriptions are switched off
  while old ones go on, the two pages stop mentioning them: keep the switch on, or keep the sentences.
