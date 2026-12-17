"use strict";

/* =========================================================
   Birthday Letters
   - Compose a birthday letter
   - Letter is encoded into the URL (no database)
   - Recipient opens the link and breaks the wax seal
   ========================================================= */

const $ = (id) => document.getElementById(id);

/* ---------- State ---------- */
let opened = false;
let countdownTimer = null;

let candlesLeft = 0;
let micStream = null;
let micAnalyser = null;
let micData = null;
let micRaf = null;
let micActive = false;
let lastSnuff = 0;

/* Story pages (opened letter) */
let storyPages = []; // ['letter','swipes','finale','end']
let storyIndex = 0;
let storyDir = 1;
let letterRevealed = false;
let pageDrag = { active: false, x: 0, y: 0, dx: 0, suppress: false };

/* Swipe cards */
let swipeType = "love";
let swipeIndex = 0;
let customSwipes = [];
const SWIPES = {
  love: [
    "You make ordinary days feel special.",
    "Being with you is my favorite place to be.",
    "I love the way you make me smile without trying.",
    "You are one of the best things that ever happened to me.",
    "I'm so lucky to celebrate you today."
  ],
  friendship: [
    "Life is way more fun with you in it.",
    "Thanks for being the friend I can always count on.",
    "You make the good days better and the hard days lighter.",
    "Every moment with you is one of my favorites.",
    "I'm grateful for your friendship today and always."
  ]
};

/* ---------- Encode / decode the letter into the URL ---------- */
function encodeData(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeData(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function getSwipeType(data) {
  return data && data.swipeType === "friendship" ? "friendship" : "love";
}

function getCustomSwipes(data) {
  return Array.isArray(data && data.swipes)
    ? data.swipes.map((s) => (typeof s === "string" ? s.trim() : ""))
    : [];
}

/* Blank custom lines fall back to the built-in line for that card */
function getSwipeItems() {
  const fallback = SWIPES[swipeType] || SWIPES.love;
  return fallback.map((line, i) => (customSwipes[i] || "").trim() || line);
}

/* ---------- View switching ---------- */
function showCompose() {
  document.body.classList.remove("open-active");
  $("compose").hidden = false;
  $("openView").hidden = true;
}

function showOpenView(data) {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }

  opened = false;
  $("envelope").classList.remove("open");
  $("envelopeScene").hidden = false;
  $("letterView").hidden = true;
  $("tapHint").textContent = "Tap the envelope to open";

  document.body.classList.add("open-active");
  $("compose").hidden = true;
  $("openView").hidden = false;

  const to = (data.to || "").trim();
  const from = (data.from || "").trim();
  const message = (data.message || "").trim();
  swipeType = getSwipeType(data);
  customSwipes = getCustomSwipes(data);

  $("letterTo").textContent = to ? `Dear ${to},` : "Dear friend,";
  renderLetterBody(message);

  const fromEl = $("letterFrom");
  fromEl.textContent = "";
  if (from) {
    const lead = document.createElement("span");
    lead.className = "from-lead";
    lead.textContent = "With all my love,";
    const name = document.createElement("span");
    name.className = "from-name";
    name.textContent = from;
    fromEl.append(lead, name);
  } else {
    const name = document.createElement("span");
    name.className = "from-name";
    name.textContent = "With love";
    fromEl.append(name);
  }
  fromEl.hidden = false;

  initCandles();
  initSwipes(swipeType);
  initStory();

  const endName = $("endToName");
  if (endName) endName.textContent = to ? to : "you";
  const endFrom = $("endFromName");
  if (endFrom) endFrom.textContent = from || "Someone who loves you";
  document.title = to ? `A birthday letter for ${to} 🎂` : "A birthday letter 🎂";

  if (data.openAt && new Date(data.openAt).getTime() > Date.now()) {
    startCountdown(data.openAt);
  } else {
    $("tapHint").hidden = false;
    $("tapHint").textContent = "It's time — tap the envelope to open";
    $("countdown").hidden = true;
    $("sealBtn").disabled = false;
  }
}

/* ---------- "Don't open until" countdown ---------- */
function startCountdown(iso) {
  const target = new Date(iso).getTime();
  const el = $("countdown");
  const hint = $("tapHint");
  const seal = $("sealBtn");

  el.hidden = false;
  hint.hidden = true;
  seal.disabled = true;
  el.classList.remove("final");

  const pad = (n) => String(n).padStart(2, "0");
  const tick = () => {
    const ms = target - Date.now();
    if (ms <= 0) {
      clearInterval(countdownTimer);
      countdownTimer = null;
      el.hidden = true;
      el.classList.remove("final");
      hint.hidden = false;
      hint.textContent = "It's time — tap the envelope to open";
      seal.disabled = false;
      return;
    }
    const totalSeconds = Math.ceil(ms / 1000);
    if (totalSeconds <= 60) {
      el.classList.add("final");
      el.textContent = `Opening in ${totalSeconds}s`;
    } else {
      el.classList.remove("final");
      const d = Math.floor(ms / 86400000);
      const h = Math.floor(ms / 3600000) % 24;
      const m = Math.floor(ms / 60000) % 60;
      const s = Math.floor(ms / 1000) % 60;
      el.textContent = `Opens in ${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
    }
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

/* ---------- Birthday song (Web Audio, no external file) ---------- */
let audioCtx = null;
let musicPlaying = false;
let musicTimer = null;
let musicNodes = [];
const SONG = [
  [392, 0.35], [392, 0.15], [440, 0.5], [392, 0.5], [523.25, 0.5], [493.88, 0.9],
  [392, 0.35], [392, 0.15], [440, 0.5], [392, 0.5], [587.33, 0.5], [523.25, 0.9],
  [392, 0.35], [392, 0.15], [783.99, 0.5], [659.25, 0.5], [523.25, 0.5], [493.88, 0.5], [440, 0.9],
  [698.46, 0.35], [698.46, 0.15], [659.25, 0.5], [523.25, 0.5], [587.33, 0.5], [523.25, 1.1],
];

function ensureAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}
function stopSong() {
  musicPlaying = false;
  if (musicTimer) { clearTimeout(musicTimer); musicTimer = null; }
  musicNodes.forEach((n) => { try { n.stop(); } catch {} });
  musicNodes = [];
  const btn = $("musicBtn");
  btn.classList.remove("playing");
  btn.setAttribute("aria-label", "Play music");
  btn.setAttribute("aria-pressed", "false");
}
function playSong() {
  const ctx = ensureAudio();
  if (!ctx) return;
  stopSong();
  musicPlaying = true;
  const btn = $("musicBtn");
  btn.hidden = false;
  btn.classList.add("playing");
  btn.setAttribute("aria-label", "Pause music");
  btn.setAttribute("aria-pressed", "true");
  let t = ctx.currentTime + 0.05;
  const gap = 0.06;
  SONG.forEach(([freq, dur]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.03);
    gain.gain.setValueAtTime(0.18, t + dur - 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    musicNodes.push(osc);
    t += dur + gap;
  });
  const totalMs = (t - ctx.currentTime) * 1000;
  musicTimer = setTimeout(() => {
    if (!musicPlaying) return;
    musicPlaying = false;
    musicNodes = [];
    const b = $("musicBtn");
    b.classList.remove("playing");
    b.setAttribute("aria-label", "Play music");
    b.setAttribute("aria-pressed", "false");
  }, totalMs);
}
$("musicBtn").addEventListener("click", () => { if (musicPlaying) stopSong(); else playSong(); });

/* ---------- Birthday cake + candles (SVG) ---------- */
const CANDLE_DATA = [
  { x: 70, color: "#ffd166" }, { x: 95, color: "#8ecae6" }, { x: 120, color: "#ffd166" },
  { x: 145, color: "#ff8fa3" }, { x: 170, color: "#8ecae6" },
];
function candleMarkup({ x, color }, i) {
  return `<g class="candle" role="button" tabindex="0" aria-label="Blow out candle ${i + 1}" aria-pressed="false">
    <rect class="hit" x="${x - 13}" y="30" width="26" height="72" />
    <rect x="${x - 3.5}" y="62" width="7" height="38" rx="2.5" fill="${color}" />
    <path d="M${x - 3.5} 70l7 4M${x - 3.5} 79l7 4M${x - 3.5} 88l7 4" stroke="#fff" stroke-opacity=".75" stroke-width="2.4" />
    <line x1="${x}" y1="62" x2="${x}" y2="58" stroke="#333" stroke-width="1.4" />
    <ellipse class="glow" cx="${x}" cy="56" rx="17" ry="20" fill="url(#cake-glow)" />
    <path class="flame" d="M${x} 42c-8 9-7 17 0 17s8-8 0-17z" fill="url(#cake-flame)" />
    <path class="flame" d="M${x} 49c-3.5 4-3 8 0 8s3.5-4 0-8z" fill="#fff6c9" />
    <path class="smoke" d="M${x} 70c-4-6 4-10 0-17" stroke="#fff" stroke-opacity=".7" stroke-width="2" fill="none" stroke-linecap="round" />
  </g>`;
}
function initCandles() {
  stopMic();
  const wrap = $("candles");
  wrap.innerHTML = CANDLE_DATA.map(candleMarkup).join("");
  candlesLeft = CANDLE_DATA.length;
  $("cakeTitle").textContent = "Make a wish";
  $("cakeHint").textContent = "Tap each flame to blow it out";
  $("cakeCount").textContent = `0 of ${CANDLE_DATA.length} blown out`;
  const next = $("cakeNext");
  if (next) { next.disabled = true; next.textContent = "Continue"; }
}
function snuffCandle(candle) {
  if (!candle || candle.classList.contains("out")) return;
  candle.classList.add("out");
  candle.setAttribute("aria-pressed", "true");
  candlesLeft--;
  $("cakeCount").textContent = `${CANDLE_DATA.length - candlesLeft} of ${CANDLE_DATA.length} blown out`;
  if (candlesLeft <= 0) {
    $("cakeTitle").textContent = "May it come true";
    $("cakeHint").textContent = "Happy birthday 🎉";
    $("cakeCount").textContent = "All candles blown out.";
    const next = $("cakeNext");
    if (next) next.disabled = false;
    fireConfetti();
    stopMic();
  }
}
$("candles").addEventListener("click", (e) => { const c = e.target.closest(".candle"); if (c) snuffCandle(c); });
$("candles").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const c = e.target.closest(".candle");
  if (!c) return;
  e.preventDefault();
  snuffCandle(c);
});

/* ---------- Letter page ---------- */
function renderLetterBody(message) {
  const body = $("letterBody");
  body.innerHTML = "";
  const text = (message || "").trim();
  const paras = text ? text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) : [""];
  for (const p of paras) { const el = document.createElement("p"); el.textContent = p; body.appendChild(el); }
  letterRevealed = false;
  body.classList.remove("revealed");
  $("letterNext").disabled = true;
  window.setTimeout(() => { body.classList.add("revealed"); $("letterNext").disabled = false; }, 180);
}
$("letterCard").addEventListener("click", () => { $("letterBody").classList.add("revealed"); $("letterNext").disabled = false; });
$("letterCard").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("letterBody").classList.add("revealed"); $("letterNext").disabled = false; }
});
$("letterNext").addEventListener("click", () => goStory(storyIndex + 1));

/* ---------- Swipe cards page ---------- */
function initSwipes(type) {
  swipeType = type === "friendship" ? "friendship" : "love";
  swipeIndex = 0;
  $("swipeKicker").textContent = swipeType === "love" ? "Little love notes" : "Friendship notes";
  $("swipeTitle").textContent = swipeType === "love" ? "Love swipes" : "Friendship swipes";
  const card = $("swipeCard");
  card.classList.toggle("friendship", swipeType === "friendship");
  const badge = card.querySelector(".swipe-badge");
  if (badge) badge.textContent = swipeType === "love" ? "♥" : "★";
  const sign = card.querySelector(".swipe-sign");
  if (sign) sign.textContent = swipeType === "love" ? "happy birthday · for you" : "happy birthday · best friend";
  renderSwipe(0);
}
function renderSwipe(dir) {
  const items = getSwipeItems();
  const total = items.length;
  const text = items[swipeIndex] || "";
  $("swipeNo").textContent = `${swipeIndex + 1} of ${total}`;
  $("swipeText").textContent = text;
  $("swipeBig").textContent = String(swipeIndex + 1);
  $("swipeDots").innerHTML = items.map((_, i) => `<i class="${i === swipeIndex ? "active" : ""}"></i>`).join("");
  const last = swipeIndex === total - 1;
  $("swipeHint").textContent = last ? "One more thing…" : "Tap for the next card";
  $("swipeNext").textContent = last ? "See the cake" : "Next card";
  $("swipeDeck").setAttribute("aria-label", `Card ${swipeIndex + 1} of ${total}. ${last ? "Tap for the cake." : "Tap for the next card."}`);
  const card = $("swipeCard");
  card.style.transform = ""; card.style.opacity = "";
  if (dir) {
    card.animate(
      [{ opacity: 0, transform: `translateX(${dir * 60}px) rotate(${dir * 4}deg)` }, { opacity: 1, transform: "translateX(0) rotate(0)" }],
      { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }
    );
  }
}
function swipeStep(dir) {
  const items = getSwipeItems();
  if (dir > 0) {
    if (swipeIndex < items.length - 1) { swipeIndex++; renderSwipe(1); }
    else { goStory(storyIndex + 1); }
  } else if (dir < 0 && swipeIndex > 0) {
    swipeIndex--; renderSwipe(-1);
  }
}
$("swipeNext").addEventListener("click", () => swipeStep(1));
$("swipeDeck").addEventListener("click", () => { if (pageDrag.suppress) { pageDrag.suppress = false; return; } swipeStep(1); });
$("swipeDeck").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); swipeStep(1); } });
// Swipe gestures for swipe cards
$("swipeDeck").addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  pageDrag.swipeActive = true; pageDrag.swipeX = e.clientX; pageDrag.swipeY = e.clientY; pageDrag.swipeDx = 0; pageDrag.suppress = false;
  try { $("swipeDeck").setPointerCapture(e.pointerId); } catch {}
});
$("swipeDeck").addEventListener("pointermove", (e) => {
  if (!pageDrag.swipeActive) return;
  const dx = e.clientX - pageDrag.swipeX;
  const dy = e.clientY - pageDrag.swipeY;
  if (Math.abs(dx) > 8) pageDrag.suppress = true;
  if (Math.abs(dx) > Math.abs(dy)) pageDrag.swipeDx = dx;
});
function endSwipeDrag(e) {
  if (!pageDrag.swipeActive) return;
  pageDrag.swipeActive = false;
  try { $("swipeDeck").releasePointerCapture(e.pointerId); } catch {}
  const dx = pageDrag.swipeDx || 0; pageDrag.swipeDx = 0;
  if (dx < -50) swipeStep(1); else if (dx > 50) swipeStep(-1);
}
$("swipeDeck").addEventListener("pointerup", endSwipeDrag);
$("swipeDeck").addEventListener("pointercancel", endSwipeDrag);

/* ---------- Story flow ---------- */
function initStory() {
  storyPages = ["letter", "swipes", "finale", "end"];
  storyIndex = 0;
  storyDir = 1;
  renderStory(false);
}
function pageEl(id) {
  return $("page" + (id === "letter" ? "Letter" : id === "swipes" ? "Swipes" : id === "finale" ? "Finale" : "End"));
}
function renderStory(animate) {
  const total = storyPages.length;
  storyPages.forEach((id, i) => {
    const el = pageEl(id);
    if (!el) return;
    const active = i === storyIndex;
    el.hidden = !active;
    el.classList.toggle("active", active);
    if (active && animate) {
      el.animate(
        [{ opacity: 0, transform: `translateX(${storyDir * 40}px)` }, { opacity: 1, transform: "translateX(0)" }],
        { duration: 350, easing: "cubic-bezier(.2,.8,.2,1)" }
      );
    }
  });
  const segbar = $("segbar");
  segbar.innerHTML = storyPages.map((_, i) => `<span class="seg"><i style="transform:scaleX(${i <= storyIndex ? 1 : 0})"></i></span>`).join("");
  segbar.setAttribute("aria-valuemax", String(total));
  segbar.setAttribute("aria-valuenow", String(storyIndex + 1));
  $("storyBack").hidden = storyIndex === 0;
  const stage = $("storyStage");
  if (stage) stage.scrollTop = 0;
}
function goStory(next) {
  const clamped = Math.max(0, Math.min(next, storyPages.length - 1));
  if (clamped === storyIndex) return;
  storyDir = clamped > storyIndex ? 1 : -1;
  storyIndex = clamped;
  renderStory(true);
}
$("storyBack").addEventListener("click", () => goStory(storyIndex - 1));
$("cakeNext").addEventListener("click", () => goStory(storyIndex + 1));
$("replayBtn").addEventListener("click", () => {
  initCandles();
  initSwipes(swipeType);
  $("letterBody").classList.remove("revealed");
  $("letterNext").disabled = true;
  window.setTimeout(() => { $("letterBody").classList.add("revealed"); $("letterNext").disabled = false; }, 180);
  goStory(0);
  if (storyIndex === 0) renderStory(true);
});

// Swipe pages (like the reference)
const storyStage = $("storyStage");
storyStage.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  if (e.target.closest("button,a,input,textarea,.candle,#musicBtn,.swipe-deck")) return;
  pageDrag.active = true; pageDrag.x = e.clientX; pageDrag.y = e.clientY; pageDrag.dx = 0; pageDrag.suppress = false;
  try { storyStage.setPointerCapture(e.pointerId); } catch {}
});
storyStage.addEventListener("pointermove", (e) => {
  if (!pageDrag.active) return;
  const dx = e.clientX - pageDrag.x;
  const dy = e.clientY - pageDrag.y;
  if (Math.abs(dx) > 8) pageDrag.suppress = true;
  if (Math.abs(dx) > Math.abs(dy)) pageDrag.dx = dx;
});
function endPageDrag(e) {
  if (!pageDrag.active) return;
  pageDrag.active = false;
  try { storyStage.releasePointerCapture(e.pointerId); } catch {}
  const dx = pageDrag.dx; pageDrag.dx = 0;
  if (dx < -50) goStory(storyIndex + 1);
  else if (dx > 50) goStory(storyIndex - 1);
}
storyStage.addEventListener("pointerup", endPageDrag);
storyStage.addEventListener("pointercancel", endPageDrag);

// Keyboard navigation
document.addEventListener("keydown", (e) => {
  if ($("openView").hidden || $("letterView").hidden) return;
  if (e.target.closest("input,textarea,button,[contenteditable='true']")) return;
  if (e.key === "ArrowRight") goStory(storyIndex + 1);
  if (e.key === "ArrowLeft") goStory(storyIndex - 1);
});

/* ---------- Blow candles with mic ---------- */
async function startMic() {
  if (micActive) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $("cakeHint").textContent = "Mic not available — just tap the flames instead.";
    return;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = ensureAudio();
    if (!ctx) throw new Error("no audio context");
    const source = ctx.createMediaStreamSource(micStream);
    micAnalyser = ctx.createAnalyser();
    micAnalyser.fftSize = 512;
    source.connect(micAnalyser);
    micData = new Uint8Array(micAnalyser.fftSize);
    micActive = true;
    lastSnuff = 0;
    $("micBtn").textContent = "🎤 Listening… blow!";
    $("cakeHint").textContent = "Blow toward your mic to put out the candles";
    listenForBlow();
  } catch (err) {
    stopMic();
    $("cakeHint").textContent = "Mic unavailable — tap the flames to blow them out.";
  }
}
function listenForBlow() {
  if (!micActive || !micAnalyser) return;
  micAnalyser.getByteTimeDomainData(micData);
  let sum = 0;
  for (let i = 0; i < micData.length; i++) { const v = (micData[i] - 128) / 128; sum += v * v; }
  const rms = Math.sqrt(sum / micData.length);
  const now = performance.now();
  if (rms > 0.16 && now - lastSnuff > 320) {
    lastSnuff = now;
    const next = document.querySelector(".candle:not(.out)");
    if (next) snuffCandle(next);
  }
  if (micActive && candlesLeft > 0) micRaf = requestAnimationFrame(listenForBlow);
}
function stopMic() {
  micActive = false;
  if (micRaf) { cancelAnimationFrame(micRaf); micRaf = null; }
  if (micStream) { micStream.getTracks().forEach((track) => track.stop()); micStream = null; }
  micAnalyser = null; micData = null;
  if ($("micBtn")) $("micBtn").textContent = "🎤 Blow with your mic";
}
$("micBtn").addEventListener("click", startMic);

/* ---------- Break the seal ---------- */
function openLetter() {
  if (opened || $("sealBtn").disabled) return;
  opened = true;
  $("envelope").classList.add("open");
  $("tapHint").textContent = "Opening…";
  fireConfetti();
  playSong();
  window.setTimeout(() => {
    $("envelopeScene").hidden = true;
    $("letterView").hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    fireConfetti();
  }, 1050);
}
$("sealBtn").addEventListener("click", openLetter);
document.querySelector(".envelope-wrap").addEventListener("click", openLetter);

/* ---------- Compose form ---------- */
const form = $("composeForm");
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const message = $("message").value.trim();
  if (!message) { $("message").focus(); return; }
  const openAtValue = $("openAt").value;
  if (!openAtValue) { $("openAt").focus(); return; }

  const swipeChoice = (document.querySelector('input[name="swipeType"]:checked') || {}).value || "love";
  const custom = Array.from(document.querySelectorAll(".swipe-custom")).map((input) => input.value.trim());
  while (custom.length && !custom[custom.length - 1]) custom.pop();

  const data = {
    to: $("to").value.trim(),
    from: $("from").value.trim(),
    message,
    swipeType: swipeChoice,
    openAt: new Date(openAtValue).toISOString(),
  };
  if (custom.length) data.swipes = custom;
  customSwipes = custom;

  const url = location.href.split("#")[0] + "#w=" + encodeData(data);
  $("shareLink").value = url;
  $("previewBtn").href = url;
  $("result").hidden = false;
  $("linkWarning").hidden = url.length <= 8000;
  $("result").scrollIntoView({ behavior: "smooth", block: "center" });
});

/* ---------- Live character counter ---------- */
const msgField = $("message");
const msgCount = $("msgCount");
function updateCount() { msgCount.textContent = `${msgField.value.length} / 600`; }
msgField.addEventListener("input", updateCount);
updateCount();

/* Show the built-in line as the placeholder for each optional custom card */
function updateSwipePlaceholders() {
  const type = (document.querySelector('input[name="swipeType"]:checked') || {}).value || "love";
  const fallback = SWIPES[type] || SWIPES.love;
  document.querySelectorAll(".swipe-custom").forEach((input, i) => {
    input.placeholder = `Default: ${fallback[i] || ""}`;
  });
}
document.querySelectorAll('input[name="swipeType"]').forEach((radio) => {
  radio.addEventListener("change", updateSwipePlaceholders);
});
updateSwipePlaceholders();

/* ---------- Copy link ---------- */
$("copyBtn").addEventListener("click", async () => {
  const input = $("shareLink");
  const btn = $("copyBtn");
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand("copy"); }
  btn.textContent = "Copied!";
  window.setTimeout(() => { btn.textContent = "Copy"; }, 1600);
});

/* ---------- Make another ---------- */
$("againBtn").addEventListener("click", () => {
  form.reset();
  const checked = document.querySelector('input[name="swipeType"][value="love"]');
  if (checked) checked.checked = true;
  customSwipes = [];
  updateCount();
  updateSwipePlaceholders();
  $("result").hidden = true;
  $("linkWarning").hidden = true;
  $("to").focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

/* ---------- Confetti ---------- */
const canvas = $("confetti");
const ctx = canvas.getContext("2d");
const COLORS = ["#ff6b8a", "#ff8a5b", "#f6c453", "#7b5cff", "#3ecf8e", "#ff4d6d", "#ffffff"];
let pieces = [];
let rafId = null;
function sizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", sizeCanvas);
sizeCanvas();
function fireConfetti() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (let i = 0; i < 150; i++) {
    pieces.push({
      x: w * 0.5 + (Math.random() - 0.5) * w * 0.55,
      y: h * 0.32,
      vx: (Math.random() - 0.5) * 11,
      vy: Math.random() * -11 - 3,
      size: 6 + Math.random() * 8,
      color: COLORS[(Math.random() * COLORS.length) | 0],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.35,
      life: 0,
      shape: Math.random() < 0.5 ? "rect" : "circle",
    });
  }
  if (!rafId) rafId = requestAnimationFrame(loop);
}
function loop() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);
  for (const p of pieces) {
    p.vy += 0.34; p.vx *= 0.995; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life++;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
    if (p.shape === "circle") { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66); }
    ctx.restore();
  }
  pieces = pieces.filter((p) => p.y < h + 40 && p.life < 360);
  if (pieces.length) rafId = requestAnimationFrame(loop);
  else { ctx.clearRect(0, 0, w, h); rafId = null; }
}

/* ---------- Boot ---------- */
function boot() {
  stopSong();
  stopMic();
  $("musicBtn").hidden = true;
  const raw = location.hash.startsWith("#w=") ? location.hash.slice(3) : "";
  if (!raw) { showCompose(); return; }
  try { showOpenView(decodeData(raw)); }
  catch (err) { console.warn("Could not read the letter from this link.", err); showCompose(); }
}
window.addEventListener("hashchange", boot);
boot();
