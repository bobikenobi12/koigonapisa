import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { seal } from "../apps/web/lib/seal.ts";
const SITE = "http://localhost:3020", S = process.env.LAWYER_SECRET;
const L = JSON.parse(readFileSync("apps/web/messages/bg.json", "utf8")).lawyers;
const browser = await chromium.launch();
let bad = 0;
const SIZES = { d: { width: 1440, height: 900 }, m: { width: 390, height: 844 } };
const wide = async (page, name) => {
  const over = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    return document.documentElement.scrollWidth > w ? [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 4).map((e) => e.tagName + "." + String(e.className).slice(0, 80)) : [];
  });
  if (over.length) { bad++; console.log("WIDE", name, over.join(" | ")); }
};
const snap = async (page, name, fullPage = true) => { await wide(page, name); await page.screenshot({ path: `/tmp/shots/${name}.jpg`, type: "jpeg", quality: 60, fullPage }); };
const lawyer = (id, extra = {}) => {
  mkdirSync("/tmp/accounts/accounts", { recursive: true });
  writeFileSync(`/tmp/accounts/accounts/U-${id}.json`, JSON.stringify({ v: 1, id: "U-" + id, created: "2026-12-24", passkeys: [], lawyer: { id: "L-" + id, route: "advocate", holder: "H-" + id + "abcdef", since: "2026-12-24" }, ...extra }));
  return { name: "kn_session", value: seal({ a: "U-" + id, l: "L-" + id, r: "advocate", g: 0 }, "account-v1", S, 3600000), url: SITE, httpOnly: true };
};
const key = (id) => ({ id: id.repeat(6), key: "x", counter: 0, transports: [], created: "2026-12-24" });
async function flow(name, run, { size = "d", dark = false, signedIn } = {}) {
  const ctx = await browser.newContext({ viewport: SIZES[size], hasTouch: size === "m", isMobile: size === "m", colorScheme: dark ? "dark" : "light", locale: "bg-BG", reducedMotion: "reduce" });
  if (signedIn) await ctx.addCookies([signedIn]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_|fetch|manifest/i.test(m.text())) errors.push(m.text().slice(0, 500)); });
  const tag = `${name}-${size}${dark ? "k" : ""}`;
  try { await run(page, tag, ctx); if (errors.length) throw new Error("console: " + errors.join("\n")); console.log("ok  ", tag); }
  catch (e) { bad++; console.log("FAIL", tag, e.message.slice(0, 900), page.url()); await snap(page, "FAIL-" + tag).catch(() => {}); }
  await ctx.close();
}
const go = async (page, path) => { await page.goto(SITE + path); await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(400); };
let problem;
const LOOKS = [{ size: "d" }, { size: "m" }, { size: "d", dark: true }, { size: "m", dark: true }];
if (process.env.FORUM === "off") {
  for (const l of LOOKS) await flow("landing", async (page, tag) => {
    await go(page, "/za-yuristi");
    problem ??= await page.locator('main a[href*="/za-yuristi/proverka/"]').first().getAttribute("href");
    await snap(page, tag);
    await page.getByTestId("account-open").click(); await page.waitForTimeout(700); await snap(page, tag + "-account", false);
  }, l);
  for (const l of LOOKS) await flow("newcomer", async (page, tag) => {
    await go(page, problem); await snap(page, tag);
    await page.locator("#verdict-dispute").check(); await page.waitForTimeout(200);
    await page.locator('main form:has([name="verdict"]) button[type="submit"]').first().click(); await page.waitForTimeout(500);
    await snap(page, tag + "-errors");
  }, l);
  let i = 0;
  for (const l of LOOKS) await flow("lawyer", async (page, tag) => {
    await go(page, "/za-yuristi"); await snap(page, tag + "-landing");
    await go(page, problem); await snap(page, tag + "-first", false); await snap(page, tag + "-full");
    await page.waitForTimeout(400); const u = page.url();
    await page.locator("#verdict-confirm").click(); await page.waitForURL((x) => x.href !== u); await page.waitForTimeout(900);
    await snap(page, tag + "-undo", false);
    await page.getByRole("button", { name: L.outbox.undo }).click(); await page.waitForURL(u); await page.waitForTimeout(900);
    await page.locator("#verdict-dispute").click(); await page.waitForTimeout(500); await snap(page, tag + "-dispute", false);
    await page.getByTestId("account-open").click(); await page.waitForTimeout(700); await snap(page, tag + "-account", false);
  }, { ...l, signedIn: lawyer("000000000" + ++i, { passkeys: i % 2 ? [key("abcd")] : [key("abcd"), key("efgh")] }) });
  await flow("offline", async (page, tag, ctx) => {
    await go(page, problem); await ctx.setOffline(true); await page.waitForTimeout(400);
    await page.locator("#verdict-confirm").click(); await page.waitForTimeout(7500); await snap(page, tag, false); await ctx.setOffline(false);
  }, { size: "m", signedIn: lawyer("0000000009") });
  await flow("end", async (page, tag) => { await go(page, "/za-yuristi?gotovo=1"); await snap(page, tag); }, { size: "m", signedIn: lawyer("0000000009") });
  const finding = problem.split("/").pop();
  const k = (o) => "/za-yuristi/vhod?k=" + seal(o, "kep-result", S, 3600000);
  const states = {
    filed: { status: "filed", id: "L-0000000001" }, pending: { status: "pending", ref: "KN-ABCDEF", mail: "sent", finding }, waiting: { status: "waiting", ref: "KN-ABCDEF" },
    refused: { status: "refused", reason: "name-mismatch", kepName: "Anna Ivanova", typedName: "Анна Петрова", finding }, unknown: { status: "unknown" }, noteam: { status: "no-team" }, upstream: { status: "upstream-error", kepName: "Anna", finding },
  };
  for (const [n, o] of Object.entries(states)) for (const size of ["d", "m"]) await flow("vhod-" + n, async (page, tag) => { await go(page, k(o)); await snap(page, tag); }, { size });
  for (const e of ["expired", "rate-limited&after=1200", "forbidden", "not-configured"]) await flow("vhod-e-" + e.slice(0, 7), async (page, tag) => { await go(page, "/za-yuristi/vhod?e=" + e); await snap(page, tag); }, { size: "m" });
  await flow("odobri-expired", async (page, tag) => { await go(page, "/za-yuristi/odobri?t=x"); await snap(page, tag); });
  const tok = seal({ id: "L-00000000aa", route: "advocate", name: "Анна Петрова Иванова", holder: "H-0123456789abcdef", email: "a@example.invalid", ref: "KN-ABCDEF" }, "approve", S, 3600000);
  for (const l of LOOKS.slice(0, 3)) await flow("odobri", async (page, tag) => {
    await go(page, "/za-yuristi/odobri?t=" + tok); await snap(page, tag);
    await page.getByText(L.approve.no).first().click(); await page.waitForTimeout(300); await snap(page, tag + "-no");
  }, l);
  for (const width of [320, 768]) await flow("w" + width, async (page, tag) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [n, p] of [["landing", "/za-yuristi"], ["one", problem], ["vhod", k(states.unknown)], ["odobri", "/za-yuristi/odobri?t=" + tok]]) { await go(page, p); await snap(page, `${tag}-${n}`); }
  }, { size: width === 320 ? "m" : "d", signedIn: lawyer("0000000010") });
  await flow("newcomer-signs", async (page, tag) => {
    await go(page, problem); await page.locator("#verdict-confirm").check();
    const card = page.locator("input[name=proof][value=card]"); if (await card.count()) await card.check();
    await page.fill("#name", "Анна Петрова Иванова"); await page.selectOption("#route", "magistrate"); await page.fill("#email", "anna@example.invalid"); await page.fill("#number", "12"); await page.check("#consent");
    await snap(page, tag + "-filled");
    await page.locator('main form:has([name="verdict"]) button[type="submit"]').first().click();
    await page.waitForURL(/3099/); await page.click("#go"); await page.waitForURL(/vhod/); await page.waitForTimeout(1500); await snap(page, tag + "-back");
    const mails = readdirSync("/tmp/dry").filter((f) => f.includes("mail")).map((f) => JSON.parse(readFileSync("/tmp/dry/" + f, "utf8")));
    for (const [n, m] of mails.entries()) { await page.setContent(m.html); await page.setViewportSize({ width: n ? 390 : 800, height: 800 }); await snap(page, `mail-${n}`); }
  }, { size: "m" });
} else {
  const who = lawyer("0000000001", { name: "Анна" });
  for (const l of LOOKS.slice(0, 3)) await flow("forum", async (page, tag) => {
    await go(page, "/forum"); await snap(page, tag);
    await go(page, "/forum/novo"); await snap(page, tag + "-new");
    await page.fill("#title", "Как се чете чл. 5 " + tag); await page.fill("#body", "Въпрос за всички.\n\n> цитат\n\nhttps://dv.parliament.bg");
    await page.locator('main form:has(#title) button[type="submit"]').click(); await page.waitForURL(/forum\/t\//); await page.waitForTimeout(800);
    await page.locator("main textarea[name=body]").first().fill("Първи отговор"); await page.locator('main form:has(textarea[name="body"]) button[type="submit"]').first().click();
    await page.getByText("Първи отговор").first().waitFor(); await page.waitForTimeout(800); await snap(page, tag + "-thread");
    await go(page, "/forum?podredba=novi"); await snap(page, tag + "-list");
    await page.getByTestId("account-open").click(); await page.waitForTimeout(700); await snap(page, tag + "-account", false);
  }, { ...l, signedIn: who });
}
await browser.close();
process.exit(bad ? 1 : 0);
