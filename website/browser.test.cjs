const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");

const origin = "https://son-game.nheer.io";
const live = process.argv.includes("--live");
const policy = fs.readFileSync(path.join(__dirname, "public/_headers"), "utf8")
  .match(/Content-Security-Policy: (.*)/)[1];
const errors = [];

async function open(browser, options, mode) {
  const page = await browser.newPage({ reducedMotion: "reduce", ...options });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.origin !== origin || url.pathname.startsWith("/_events/")) errors.push(url.pathname);
  });
  if (live) {
    await page.route("**/_events/**", route => route.abort());
  } else {
    // All non-static requests are errors, including any real counter calls.
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname.startsWith("/_events/")) return route.abort();
      const file = path.join(__dirname, "dist", url.pathname === "/" ? "index.html" : url.pathname === "/play" ? "play.html" : url.pathname);
      return route.fulfill({ path: file, headers: { "content-security-policy": policy } });
    });
  }
  if (mode) await page.addInitScript((mode) => {
    if (window !== window.top) return;
    Object.defineProperties(navigator, {
      webdriver: { value: mode === "automated" },
      doNotTrack: { value: mode === "dnt" ? "1" : "0" },
      globalPrivacyControl: { value: mode === "gpc" },
    });
    if (mode === "hidden") Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    window.sent = [];
    window.fetch = (url, init) => {
      window.sent.push([url, init]);
      return Promise.reject(Error("Offline"));
    };
    document.addEventListener("click", (e) => { if (e.target.closest("a")) e.preventDefault(); });
  }, mode);
  const response = await page.goto(origin + "/#demo");
  assert.equal(response.status(), 200);
  assert.equal(response.headers()["content-security-policy"], policy);
  if (live) {
    assert.equal(response.headers()["referrer-policy"], "no-referrer");
    assert.equal(response.headers()["x-frame-options"], "SAMEORIGIN");
    assert.equal(response.headers()["set-cookie"], undefined);
  }
  await page.waitForFunction(() => !document.querySelector("#audio").disabled, null, {timeout: 20000});
  return page;
}

async function accessibility(page) {
  await page.evaluate(fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"));
  const issues = await page.evaluate(async () =>
    (await window.axe.run()).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
  assert.deepEqual(issues, []);
}

async function desktop(browser) {
  const page = await open(browser, { viewport: { width: 1440, height: 980 } });
  assert.equal(await page.locator("link[rel=canonical]").getAttribute("href"), origin + "/");
  for (const href of ["https://nheer.io/?v=1", "https://github.com/niklas-heer/the-lost-son",
    "https://globalgamejam.org/", "#story", "#credits"])
    assert.ok(await page.locator('a[href="' + href + '"]').count(), href);
  const frame = page.frames()[1];
  assert.equal(await frame.evaluate(() => game.state.current), "Menu");
  assert.equal(await frame.evaluate(() => game.sound.mute), true);
  await page.click("#audio");
  assert.equal(await frame.evaluate(() => game.sound.mute), false);
  await page.click("#audio");
  await page.keyboard.down("Space");
  await frame.waitForFunction(() => game.state.current !== "Menu");
  await page.keyboard.up("Space");
  if (await frame.evaluate(() => game.state.current === "Intro")) {
    await page.keyboard.down("Space");
    await frame.waitForFunction(() => game.state.current === "Game0");
    await page.keyboard.up("Space");
  }
  await frame.waitForFunction(() => game.state.current === "Game0" && game.state.getCurrentState().player);
  await page.keyboard.down("ArrowLeft");
  await frame.waitForFunction(() => game.state.current === "Transmit", null, {timeout: 10000});
  await page.keyboard.up("ArrowLeft");
  await frame.waitForFunction(() => game.state.current === "Game3", null, {timeout: 12000});
  await page.waitForFunction(() => document.querySelector("#status").textContent === "Room 4 of 6");
  await page.click("#expand");
  await page.waitForSelector("#console.big");
  await page.click("#expand");
  await page.waitForSelector("#console:not(.big)");
  await page.click("summary");
  assert.equal(await page.locator("details").getAttribute("open"), "");
  await accessibility(page);
  for (const width of [320, 360, 390, 430, 560, 768, 810, 811, 930, 1024, 1152, 1280, 1920]) {
    await page.setViewportSize({width, height: 860});
    await page.waitForFunction(() => {
      const w = selector => document.querySelector(selector).getBoundingClientRect().width;
      return Math.abs(w("iframe") - w(".screen")) < 1;
    });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  if (live) assert.equal((await page.request.get(origin + "/unknown-page/")).status(), 404);
  await page.close();
}

async function phone(browser) {
  const page = await open(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const frame = page.frames()[1];
  await accessibility(page);
  const area = await page.locator("#game").boundingBox();
  await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height * 460 / 640);
  await frame.waitForFunction(() => game.state.current === "Intro");
  await page.tap('[data-key="32"]');
  await frame.waitForFunction(() => game.state.current === "Game0" && game.state.getCurrentState().player);
  const x = await frame.evaluate(() => game.state.getCurrentState().player.x);
  await page.tap('[data-key="39"]');
  await frame.waitForFunction(initial => game.state.getCurrentState().player.x > initial, x);
  await page.setViewportSize({width: 844, height: 390});
  await page.tap("#expand");
  await page.waitForSelector("#console.big");
  await page.waitForFunction(() => document.querySelector(".screen").getBoundingClientRect().height <= 390);
  await page.tap("#expand");
  await page.waitForSelector("#console:not(.big)");
  await page.close();
}

async function privacy(browser) {
  for (const mode of ["normal", "automated", "dnt", "gpc", "hidden"]) {
    const page = await open(browser, {}, mode);
    if (mode === "hidden") {
      assert.deepEqual(await page.evaluate(() => window.sent), []);
      await page.evaluate(() => {
        delete document.visibilityState;
        document.dispatchEvent(new Event("visibilitychange"));
      });
    }
    const area = await page.locator("#game").boundingBox();
    await page.mouse.click(area.x + area.width / 2, area.y + area.height * 460 / 640);
    await page.waitForFunction(() => document.querySelector("#status").textContent === "Intro");
    for (let i = 0; i < 2; i++) {
      await page.click("#expand");
      await page.waitForSelector("#console.big");
      await page.click("#expand");
      await page.waitForSelector("#console:not(.big)");
      for (const event of ["story", "credits", "jam", "github"])
        await page.locator("[data-event=" + event + "]").first().click();
    }
    const expected = ["normal", "hidden"].includes(mode) ? ["view", "play", "fullscreen", "story", "credits", "jam", "github"] : [];
    assert.deepEqual(await page.evaluate(() => window.sent), expected.map(action => ["/_events/" + action, {
      method: "POST", headers: { "X-Site-Event": "1" }, keepalive: true,
      credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
    }]));
    await page.close();
  }
}

(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await desktop(browser);
      await phone(browser);
      if (engine === chromium && !live) await privacy(browser);
      assert.deepEqual(errors, []);
      console.log(engine.name(), live ? "live" : "local", "passed");
    } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
