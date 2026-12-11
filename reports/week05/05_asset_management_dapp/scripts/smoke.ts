/**
 * Browser smoke test (headless Chrome via puppeteer-core) against the running
 * app (`npm run dev`). Read-only by default: it opens the review dialog and
 * cancels. With --ui-transfer it performs ONE real 25 DEMO transfer #8 -> #5
 * through the UI and records it (skipped if the record exists).
 */
import fs from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";

const URL = process.env.APP_URL ?? "http://127.0.0.1:5173/";
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => fs.existsSync(p));
const UI_RECORD = "data/ui-transfer-record.json";
const doTransfer = process.argv.includes("--ui-transfer");
const UI_MINT_RECORD = "data/ui-mint-record.json";
const doMint = process.argv.includes("--ui-mint");
const MINT_TEXT = "CKBuilder dApp Spore | minted from the Lesson 05 UI by Account #7";

type Result = { name: string; ok: boolean; detail?: string };
const results: Result[] = [];
const check = (name: string, ok: boolean, detail?: string) => {
  results.push({ name, ok, detail });
  console.info(`${ok ? "PASS" : "FAIL"}     ${name}${detail ? `  (${detail})` : ""}`);
};

async function text(page: Page) {
  return page.evaluate(() => document.body.innerText);
}

async function clickText(page: Page, selector: string, contains: string) {
  await page.waitForFunction(
    (sel, t) => [...document.querySelectorAll(sel)].some(e => (e as HTMLElement).innerText.includes(t) && !(e as HTMLButtonElement).disabled),
    { timeout: 30000 }, selector, contains
  );
  await page.evaluate((sel, t) => {
    const el = [...document.querySelectorAll(sel)].find(e => (e as HTMLElement).innerText.includes(t) && !(e as HTMLButtonElement).disabled) as HTMLElement;
    el.click();
  }, selector, contains);
}

async function waitText(page: Page, t: string, timeout = 30000) {
  await page.waitForFunction(s => document.body.innerText.includes(s), { timeout }, t);
}

async function deepLink(page: Page) {
  await page.goto(new globalThis.URL("/?account=8#tokens", URL).toString(), { waitUntil: "networkidle0" });
  await waitText(page, "Dev wallet #8");
  await waitText(page, "DEMO");
}

async function connect(page: Page, account: number) {
  if ((await text(page)).includes("Disconnect")) await clickText(page, "button", "Disconnect");
  await clickText(page, "button", "Connect dev wallet");
  await clickText(page, ".accounts button", `#${account}`);
  await waitText(page, `Dev wallet #${account}`);
}

async function main() {
  if (!CHROME) {
    console.info("SKIPPED  Browser smoke test (no Chrome/Chromium found)");
    process.exitCode = 0;
    return;
  }
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  const consoleErrors: string[] = [];
  page.on("console", m => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", e => consoleErrors.push(String(e)));
  await page.setViewport({ width: 1280, height: 900 });

  try {
    await page.goto(URL, { waitUntil: "networkidle0" });
    await waitText(page, "ckb_dev");
    check("Network identified as ckb_dev", (await text(page)).includes("ckb_dev"));

    await connect(page, 8);
    await waitText(page, "Total capacity");
    check("Wallet connect #8 + balance dashboard", /Spendable \(plain cells\)/.test(await text(page)));

    await clickText(page, ".tabs button", "Tokens");
    await waitText(page, "DEMO");
    const t = await text(page);
    check("Token module lists DEMO xUDT", t.includes("DEMO") && /1,000,000|999,9/.test(t));

    const recipient5 = (await (await fetch(new globalThis.URL("/devwallet/accounts", URL))).json()).accounts.find((a: { account: number }) => a.account === 5).address;
    await page.type('input[placeholder="ckt1…"]', "ckt1invalid");
    await page.type('input[inputmode="decimal"]', "1");
    await clickText(page, "button", "Review transfer");
    await waitText(page, "Invalid CKB address");
    check("Invalid recipient rejected before building", true);

    await page.evaluate(() => {
      const i = document.querySelector('input[placeholder="ckt1…"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(i, "");
      i.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.type('input[placeholder="ckt1…"]', recipient5);
    await page.evaluate(() => {
      const i = document.querySelector('input[inputmode="decimal"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(i, "");
      i.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.type('input[inputmode="decimal"]', "0.000000001");
    await clickText(page, "button", "Review transfer");
    await waitText(page, "At most 8 decimal places");
    check("Excess decimals rejected (integer-safe parsing)", true);

    const amount = doTransfer && !fs.existsSync(UI_RECORD) ? "25" : "1";
    await page.evaluate(() => {
      const i = document.querySelector('input[inputmode="decimal"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(i, "");
      i.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.type('input[inputmode="decimal"]', amount);
    await clickText(page, "button", "Review transfer");
    await page.waitForSelector('[role="dialog"]', { timeout: 60000 });
    const dialog = await page.$eval('[role="dialog"]', e => (e as HTMLElement).innerText);
    check("Transaction preview shows fee and recipient", dialog.includes("Network fee") && dialog.includes(recipient5));

    if (amount === "25") {
      await clickText(page, '[role="dialog"] button', "Sign & send");
      await waitText(page, "Committed on Devnet", 180000);
      const hash = await page.$eval(".txstatus .hash", e => (e as HTMLElement).innerText);
      fs.writeFileSync(UI_RECORD, JSON.stringify({ txHash: hash, token: "DEMO", amount: "25", from: 8, to: 5, via: "dApp UI (headless Chrome)", at: new Date().toISOString() }, null, 2) + "\n");
      check("Real UI transfer committed (25 DEMO #8 -> #5)", true, hash);
    } else {
      await clickText(page, '[role="dialog"] button', "Cancel");
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
      check("Review cancelled: nothing signed or sent", true);
    }

    await connect(page, 5);
    await clickText(page, ".tabs button", "Spore & DAO");
    await waitText(page, "CKBuilder Genesis Pass");
    check("Spore gallery decodes Genesis Pass (#5)", true);
    const meltButtons = await page.$$eval("button", bs => bs.filter(b => b.textContent === "Melt…").length);
    check("Melt requires explicit dialog (button present, no auto-melt)", meltButtons >= 1);

    await connect(page, 7);
    await waitText(page, "WITHDRAWING");
    if (doMint && !fs.existsSync(UI_MINT_RECORD)) {
      await page.type("textarea", MINT_TEXT);
      await clickText(page, "button", "Review mint");
      await page.waitForSelector('[role="dialog"]', { timeout: 60000 });
      const d = await page.$eval('[role="dialog"]', e => (e as HTMLElement).innerText);
      const id = d.match(/Spore ID\s+(0x[0-9a-f]{64})/)?.[1];
      await clickText(page, '[role="dialog"] button', "Sign & send");
      await waitText(page, "Committed on Devnet", 180000);
      const hash = await page.$eval(".txstatus .hash", e => (e as HTMLElement).innerText);
      fs.writeFileSync(UI_MINT_RECORD, JSON.stringify({ txHash: hash, sporeId: id, owner: 7, contentType: "text/plain", content: MINT_TEXT, via: "dApp UI (headless Chrome)", at: new Date().toISOString() }, null, 2) + "\n");
      await waitText(page, "minted from the Lesson 05 UI", 60000);
      check("Real UI Spore mint committed (#7)", !!id, hash);
      await waitText(page, "WITHDRAWING"); // panels reload after commit
    }
    const daoText = await text(page);
    check("DAO module shows deposit + withdrawing cells", daoText.includes("DEPOSITED") && daoText.includes("WITHDRAWING"));
    check("DAO maturity shown as PENDING or MATURE (never completed)", /PENDING_MATURITY|MATURE from/.test(daoText));

    await page.setViewport({ width: 390, height: 844 });
    await new Promise(r => setTimeout(r, 300));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("Mobile layout (390px) has no horizontal overflow", overflow <= 1, `${overflow}px`);

    await page.setViewport({ width: 1280, height: 900 });
    await deepLink(page);
    check("Deep link ?account=8#tokens connects via dev wallet", true);

    const dangerous = await page.evaluate(() => document.querySelectorAll("script:not([type=module]):not([src]), iframe, object, embed").length);
    check("No inline script/iframe/object injected", dangerous === 0);
    check("No browser console errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
  } catch (error) {
    check("Smoke test run", false, error instanceof Error ? error.message.slice(0, 200) : String(error));
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => !r.ok).length;
  fs.mkdirSync("data/logs", { recursive: true });
  fs.writeFileSync("data/logs/smoke.json", JSON.stringify({ at: new Date().toISOString(), url: URL, results }, null, 2) + "\n");
  console.info(`SMOKE ${failed ? "FAIL" : "PASS"}: ${results.length - failed}/${results.length}`);
  if (failed) process.exitCode = 1;
}

main();
