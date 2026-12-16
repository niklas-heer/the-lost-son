const one = selector => document.querySelector(selector);
const sent = new Set();

function count(action) {
  if (location.origin !== "https://son-game.nheer.io" ||
      document.visibilityState !== "visible" || navigator.doNotTrack === "1" ||
      navigator.globalPrivacyControl || navigator.webdriver || sent.has(action)) return;
  sent.add(action);
  fetch("/_events/" + action, {
    method: "POST", headers: { "X-Site-Event": "1" }, keepalive: true,
    credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
  }).catch(() => {});
}

count("view");
document.addEventListener("visibilitychange", () => count("view"));
document.querySelectorAll("[data-event]").forEach(link =>
  link.addEventListener("click", () => count(link.dataset.event)));

const frame = one("#game");
const cabinet = one("#console");
const statusLine = one("#status");
const sound = one("#audio");
const expand = one("#expand");
const game = () => frame.contentWindow.game;
const focusGame = () => frame.focus({ preventScroll: true });

// Phaser's minimum viewport is wider than a phone. Keep its original coordinates.
new ResizeObserver(([entry]) => {
  frame.style.transform = "scale(" + entry.contentRect.width / 640 + ")";
}).observe(one(".screen"));

function setSound(enabled) {
  if (!game()?.sound) return;
  if (enabled) game().sound.context?.resume().catch(() => {});
  game().sound.mute = !enabled;
  sound.setAttribute("aria-pressed", String(enabled));
  sound.textContent = enabled ? "Sound on" : "Sound off";
}
sound.addEventListener("click", () => {
  setSound(sound.getAttribute("aria-pressed") !== "true");
  focusGame();
});

let lastState;
let started = performance.now();
function update() {
  const state = game()?.state?.current;
  if (state && state !== lastState) {
    lastState = state;
    if (state === "Boot" || state === "Menu") {
      one("#failed").hidden = true;
      setSound(false);
      if (state === "Menu") {
        sound.disabled = false;
        statusLine.textContent = "Press Start";
      }
    } else if (state === "Intro" || state.startsWith("Game")) {
      count("play");
      statusLine.textContent = state === "Intro" ? "Intro" : "Room " + (Number(state.slice(4)) + 1) + " of 6";
    } else if (state === "Finish") statusLine.textContent = "Reunited!";
  }
  if (sound.disabled && performance.now() - started > 20000) {
    one("#failed").hidden = false;
    statusLine.textContent = "Offline";
  }
}
setInterval(update, 150);
one("#retry").addEventListener("click", () => {
  one("#failed").hidden = true;
  started = performance.now();
  frame.src = "/play";
  focusGame();
});

// Forward the same key events to the original game from the on-screen controls.
function key(code, down) {
  const target = frame.contentWindow;
  target.dispatchEvent(new target.KeyboardEvent(down ? "keydown" : "keyup", {
    keyCode: Number(code), which: Number(code), bubbles: true, cancelable: true,
  }));
}
for (const button of document.querySelectorAll("[data-key]")) {
  const code = button.dataset.key;
  let releaseTimer;
  const press = () => {
    clearTimeout(releaseTimer);
    button.classList.add("active");
    key(code, true);
  };
  const release = () => {
    if (!button.classList.contains("active")) return;
    button.classList.remove("active");
    key(code, false);
  };
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    focusGame();
    button.setPointerCapture(event.pointerId);
    press();
  });
  // Make even a quick tap visible for a game frame.
  button.addEventListener("lostpointercapture", () => { releaseTimer = setTimeout(release, 60); });
  button.addEventListener("click", event => {
    if (event.detail === 0) {
      focusGame();
      press();
      setTimeout(release, 110);
    }
  });
  window.addEventListener("blur", release);
}
function display(big) {
  cabinet.classList.toggle("big", big);
  expand.setAttribute("aria-pressed", String(big));
  expand.textContent = big ? "↙ Exit" : "⛶ Fullscreen";
  for (const outside of document.querySelectorAll("header, .guide, #story, #credits, footer"))
    outside.inert = big;
  if (big) count("fullscreen");
  focusGame();
}
expand.addEventListener("click", async () => {
  const big = !cabinet.classList.contains("big");
  if (big && cabinet.requestFullscreen) {
    try { await cabinet.requestFullscreen(); } catch { /* Fit the viewport on mobile. */ }
  } else if (document.fullscreenElement) await document.exitFullscreen();
  display(big);
});
document.addEventListener("fullscreenchange", () => display(document.fullscreenElement === cabinet));
function escape(event) {
  if (event.key === "Escape" && cabinet.classList.contains("big") && !document.fullscreenElement) display(false);
}
document.addEventListener("keydown", escape);
frame.addEventListener("load", () => frame.contentDocument.addEventListener("keydown", escape));
