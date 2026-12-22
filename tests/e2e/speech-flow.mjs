// Build with the same loopback Supabase settings as sync-flow.mjs.
// BASE=http://127.0.0.1:3211 BROWSER=webkit node tests/e2e/speech-flow.mjs
import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { chromium, webkit } from "playwright";
import { startDouble } from "./supabase-double.mjs";
import { PHONE, click, onboard, signIn, until } from "./ui-helpers.mjs";

const BASE = process.env.BASE ?? "http://127.0.0.1:3211";
const engine = process.env.BROWSER ?? "webkit";
const out = process.env.OUT ?? path.join(".e2e-shots", "speech", engine);
fs.mkdirSync(out, { recursive: true });
const double = await startDouble({ port: Number(process.env.DOUBLE_PORT ?? 4390) });
const browser = await ({ webkit, chromium })[engine].launch();
const context = await browser.newContext(PHONE);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const shot = async (name) => {
  await page.screenshot({ path: path.join(out, name + ".png") });
  console.log("PASS", name);
};
const buttons = page.locator("button[data-speech]");
const all = buttons.first();
const sentence = buttons.nth(1);
const phase = (button, value) => until(async () => await button.getAttribute("data-speech") === value,
  { label: "speech state " + value, interval: 50, timeout: 5000 });
const read = async () => {
  await page.getByPlaceholder(/比如/).fill("咖啡");
  await click(page, "生成文本");
  await click(page, "开始阅读");
  await all.waitFor();
  await click(page, "不标注");
};
try {
  // Script only the native engine's callbacks. The app still chooses the voice,
  // builds the utterance and handles all playback and UI transitions.
  await page.addInitScript(() => {
    window.spoken = [];
    window.abortedSpeech = 0;
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      try {
        return await fetch(input, options);
      } catch (error) {
        if (String(input.url ?? input).endsWith("/functions/v1/speech") && error.name === "AbortError") {
          window.abortedSpeech++;
        }
        throw error;
      }
    };
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class {
      constructor(text) { this.text = text; }
    } });
    Object.defineProperty(window, "speechSynthesis", { value: {
      speak: (utterance) => window.spoken.push(utterance),
      getVoices: () => [{ lang: "en-US" }, { lang: "ja" }, { lang: "ja-JP" }],
      cancel: () => window.spoken.at(-1)?.onerror?.(),
    } });
  });
  await page.goto(BASE + "/");
  await onboard(page);
  await read();
  await shot("01-idle");
  const box = await all.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(180);
  assert.ok(await all.evaluate((el) => el.matches(":active") && getComputedStyle(el).filter !== "none"));
  await shot("02-pressed");
  await page.mouse.up();
  await phase(all, "loading");
  await phase(sentence, "loading");
  await until(() => page.evaluate(() => window.spoken.length), { label: "native speech pending" });
  await shot("03-loading");
  assert.match(await all.getAttribute("aria-label"), /取消/);
  assert.equal(await all.getAttribute("aria-disabled"), null);
  await all.tap();
  await phase(all, "idle");
  await phase(sentence, "idle");
  await page.evaluate(() => {
    const cancelled = window.spoken.shift();
    cancelled.onstart();
    cancelled.onend();
  });
  assert.equal(await page.evaluate(() => window.spoken.length), 0);
  await phase(all, "idle");
  await shot("03-cancelled");
  await all.tap();
  await until(() => page.evaluate(() => window.spoken.length), { label: "native speech retry" });
  assert.deepEqual(await page.evaluate(() => window.spoken.map((u) => [u.text, u.lang, u.voice.lang])),
    [["わたしはまいあさコーヒーをのみます。", "ja-JP", "ja-JP"]]);
  await page.evaluate(() => {
    window.spoken[0].onstart();
    window.spoken[0].onboundary({ name: "word", charIndex: 4, charLength: 4 });
  });
  await phase(sentence, "playing");
  assert.equal(await page.locator("p span.shadow-card").first().innerText(), "毎朝");
  await shot("04-playing");
  await page.evaluate(() => window.spoken[0].onend());
  await phase(buttons.nth(2), "loading");
  assert.ok(await page.evaluate(() => window.spoken[1].text.startsWith("いえのちかく")));
  await page.evaluate(() => window.spoken[1].onerror());
  await phase(buttons.nth(2), "error");
  await phase(all, "error");
  assert.equal(await page.evaluate(() => window.spoken.length), 2);
  await shot("05-error");
  await all.tap();
  await phase(buttons.nth(2), "loading");
  assert.ok(await page.evaluate(() => window.spoken[2].text.startsWith("いえのちかく")));
  await page.evaluate(() => window.spoken[2].onstart());
  await phase(buttons.nth(2), "playing");
  await buttons.nth(2).tap();
  await phase(all, "idle");
  await page.evaluate(() => window.spoken[2].onend());
  assert.equal(await page.evaluate(() => window.spoken.length), 3);
  await shot("06-stopped");

  await page.getByText("コーヒー", { exact: true }).first().tap();
  const word = page.getByRole("dialog").locator("button[data-speech]");
  await word.tap();
  await phase(word, "loading");
  await until(() => page.evaluate(() => window.spoken.length === 4), { label: "word speech pending" });
  assert.equal(await page.evaluate(() => window.spoken.at(-1).text), "コーヒー");
  await shot("06-word-loading");
  await word.tap();
  await phase(word, "idle");
  assert.equal(await page.evaluate(() => window.spoken.length), 4);

  // Hold the signed-in SDK request until the second tap aborts the actual
  // fetch. A deliberate retry gets a silent WAV for the media element.
  const email = "speech@example.com";
  const password = "local-test-only";
  await double.control("/__control/user", { email, password, onboarded: true });
  await signIn(page, BASE, email, password);
  await page.getByRole("link", { name: "学习", exact: true }).click();
  await read();
  const requests = [];
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  await page.route("**/functions/v1/speech", async (route) => {
    requests.push(route.request().postDataJSON());
    await hold;
    const wav = Buffer.alloc(44 + 16_000 * 3);
    wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
    await route.fulfill({ json: { url: "data:audio/wav;base64," + wav.toString("base64"), words: [] },
      headers: { "access-control-allow-origin": "*" } });
  });
  await sentence.tap();
  await until(() => requests.length, { label: "cloud speech request", timeout: 6000 });
  await phase(sentence, "loading");
  await shot("07-cloud-loading");
  await sentence.tap();
  await phase(sentence, "idle");
  await phase(all, "idle");
  await until(() => page.evaluate(() => window.abortedSpeech === 1), { label: "speech fetch aborted" });
  assert.equal(requests.length, 1);
  await shot("07-cloud-cancelled");
  release();
  await sentence.tap();
  await phase(sentence, "playing");
  await shot("08-cloud-playing");
  await phase(sentence, "idle");
  const expected = { op: "tts", lang: "ja", text: "わたしはまいあさコーヒーをのみます。", speed: 0.95 };
  assert.deepEqual(requests, [expected, expected]);
  assert.equal(await page.evaluate(() => window.spoken.length), 0);
  assert.deepEqual(errors, []);
  console.log("PASS one aborted fetch, one deliberate retry, no fallback, no page errors");
} finally {
  await browser.close();
  await double.close();
}
