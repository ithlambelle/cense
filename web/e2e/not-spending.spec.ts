// Created with Claude Code (2026-12-23). A payment that wasn't really
// spending (US-14), as real signed-up students on the local stack with the
// stand-in bank: a friend paid back a dinner, so the student leaves it out,
// it stays out after a reload, and Undo brings both sides back. Failed on
// main, where a student could not correct a payment.
import type { Server } from "node:http";

import { expect, test, type Page } from "@playwright/test";

import { FAKE_MONTH, behavior, installFakeLink, resetFakePlaid, startFakePlaid } from "./support/fake-plaid";
import { axeChecker, blockExternalRequests, signUp, uniqueEmail } from "./helpers";
import { lastFullMonth } from "../src/lib/budget/lines";

const MONTH = lastFullMonth();
const DINNER = 12_000;

let plaid: Server;
test.beforeAll(async () => {
  plaid = await startFakePlaid();
});
test.afterAll(async () => {
  await new Promise((resolve) => plaid.close(resolve));
});
test.beforeEach(async ({ context }) => {
  resetFakePlaid();
  behavior.transactions = "payback";
  await blockExternalRequests(context);
  await installFakeLink(context);
});

async function linked(page: Page, journey: string) {
  const checkA11y = axeChecker(page);
  await signUp(page, uniqueEmail(journey), checkA11y);
  await page.goto("/safe-to-spend/connect");
  await page.getByRole("button", { name: "Link your bank" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Here’s what we found" })).toBeVisible();
  return checkA11y;
}

const income = async (page: Page) => {
  const budget = await (await page.request.get("/api/v1/budget")).json();
  return budget.income.amountCents as number;
};

async function openList(page: Page) {
  await page.goto("/safe-to-spend");
  await page.getByRole("link", { name: "This month" }).click();
  await page.getByRole("button", { name: "Not all spending? Fix it" }).click();
  const sheet = page.getByRole("dialog", { name: /^Spent in / });
  await expect(sheet.getByRole("button", { name: /Lucia/ })).toBeVisible();
  return sheet;
}

test("a dinner a friend paid back is left out in two taps, stays out, and Undo brings it back", async ({ page }) => {
  const checkA11y = await linked(page, "not-spending");
  expect(await income(page)).toBe(FAKE_MONTH.incomeCents + DINNER);

  const list = await openList(page);
  // A move between savings buckets is not spending, so it is not here.
  await expect(list.getByText(/CASH_CATEGORY/)).toHaveCount(0);
  await checkA11y("spending: the list");
  await list.getByRole("button", { name: /Lucia/ }).click();
  const payment = page.getByRole("dialog", { name: "Lucia" });
  await expect(payment.getByRole("checkbox", { name: /MAYA PATEL/i })).toBeChecked();
  await checkA11y("spending: one payment");
  await payment.getByRole("button", { name: "Leave out $120" }).click();

  const undo = page.getByRole("button", { name: "Undo, count Lucia $120 again" });
  await expect(undo).toBeFocused();
  await checkA11y("spending: left out");
  // Neither side counts: not the dinner, not the friend's deposit as income.
  expect(await income(page)).toBe(FAKE_MONTH.incomeCents);

  await page.reload();
  await page.getByRole("link", { name: "This month" }).click();
  await page.getByRole("button", { name: "Not all spending? Fix it" }).click();
  await undo.click();
  await expect(page.getByRole("button", { name: /^.*Lucia.*\$120$/ })).toBeFocused();
  expect(await income(page)).toBe(FAKE_MONTH.incomeCents + DINNER);
});

test("a failed save keeps the choice, and a second try works", async ({ page, context }) => {
  await linked(page, "not-spending-offline");
  const list = await openList(page);
  await list.getByRole("button", { name: /Lucia/ }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Leave out $120" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /MAYA PATEL/i })).toBeChecked();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Leave out $120" }).click();
  await expect(page.getByRole("button", { name: /^Undo, count Lucia/ })).toBeVisible();
});

test("one student can never see or change another's payment", async ({ page, browser }) => {
  await linked(page, "not-spending-mine");
  const mine = await (await page.request.get(`/api/v1/safe-to-spend/spending/${MONTH}`)).json();
  const key = mine.counted.find((item: { name: string }) => item.name === "Lucia").key;
  expect(JSON.stringify(mine)).not.toContain("txn-fake");

  const context = await browser.newContext();
  await blockExternalRequests(context);
  await installFakeLink(context);
  const other = await context.newPage();
  await linked(other, "not-spending-other");
  const url = `/api/v1/safe-to-spend/spending/${MONTH}/${key}`;
  const origin = new URL(other.url()).origin;
  expect((await other.request.put(url, { data: { leftOutCents: 100 }, headers: { origin } })).status()).toBe(404);
  expect((await other.request.delete(url, { headers: { origin } })).status()).toBe(404);
  await context.close();
  const still = await (await page.request.get(`/api/v1/safe-to-spend/spending/${MONTH}`)).json();
  expect(still.totalCents).toBe(mine.totalCents);
});

// Ben, Dec 30: opened from the end of the page on a phone, the list could not
// be closed. A real phone's own browser is not here, so this holds the ways
// out: the X, a tap outside and a swipe down, from the list and a payment.
test.describe("on a phone", () => {
  test.use({ hasTouch: true });

  test("the list closes with the X, a tap outside and a swipe down, and never moves the page", async ({ page }) => {
    await linked(page, "close-list");
    const touch = await page.context().newCDPSession(page);
    async function swipeDown(x: number, from: number, to: number) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from }] });
      for (let step = 1; step <= 8; step += 1) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: from + ((to - from) * step) / 8 }] });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }

    const list = await openList(page);
    const at = await page.evaluate(() => window.scrollY);
    await list.getByRole("button", { name: "Close" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const reopen = async () => {
      await page.getByRole("button", { name: "Not all spending? Fix it" }).tap();
      await expect(list.getByRole("button", { name: /Lucia/ })).toBeVisible();
    };
    await reopen();
    await page.touchscreen.tap(195, 10);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await reopen();
    await list.getByRole("button", { name: /Lucia/ }).tap();
    const payment = page.getByRole("dialog", { name: "Lucia" });
    const title = (await payment.getByRole("heading", { name: "Lucia" }).boundingBox())!;
    await swipeDown(title.x + 10, title.y + 10, title.y + 500);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(at);
  });
});
