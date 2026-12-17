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

/* Compose media (photos/videos with optional notes) */
let mediaData = [];
const MAX_MEDIA = 6;
const MAX_VIDEO_BYTES = 1500000; // videos are embedded in the URL, so keep them small

/* Story pages (opened letter) */
let storyPages = []; // ['letter','memories','finale']
let storyIndex = 0;
let storyDir = 1;
let memoryIndex = 0;
let letterRevealed = false;
let pageDrag = { active: false, x: 0, y: 0, dx: 0, suppress: false };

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

/* ---------- View switching ---------- */
function showCompose() {
  document.body.classList.remove("open-active");
  $("compose").hidden = false;
  $("openView").hidden = true;
}

function getMedia(data) {
  const list = Array.isArray(data.photos) && data.photos.length
    ? data.photos
    : (typeof data.photo === "string" && data.photo ? [data.photo] : []);
  return list
    .map((m) => (typeof m === "string" ? { src: m } : m))
    .filter((m) => m && typeof m.src === "string" && m.src)
    .map((m) => ({
      src: m.src,
      type: m.type === "video" || /^data:video\//.test(m.src) ? "video" : "image",
      note: (m.note || "").trim() || "US",
    }))
    .slice(0, MAX_MEDIA);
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
  const media = getMedia(data);

  $("letterTo").textContent = to ? `Dear ${to},` : "Dear friend,";
  renderLetterBody(message);

  const fromEl = $("letterFrom");
  fromEl.textContent = "";
  if (from) {
    const fromLead = document.createElement("span");
    fromLead.className = "from-lead";
    fromLead.textContent = "With all my love,";
    const fromName = document.createElement("span");
    fromName.className = "from-name";
    fromName.textContent = from;
    fromEl.append(fromLead, fromName);
  } else {
    const fromName = document.createElement("span");
    fromName.className = "from-name";
    fromName.textContent = "With love";
    fromEl.append(fromName);
  }
  fromEl.hidden = false;

  initCandles();
  initMemories(media);
  initStory(media);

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
      // Final 60 seconds: big, seconds-only countdown.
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
  // Happy Birthday to You
  [392, 0.35], [392, 0.15], [440, 0.5], [392, 0.5], [523.25, 0.5], [493.88, 0.9],
  // Happy Birthday to You
  [392, 0.35], [392, 0.15], [440, 0.5], [392, 0.5], [587.33, 0.5], [523.25, 0.9],
  // Happy Birthday dear ...
  [392, 0.35], [392, 0.15], [783.99, 0.5], [659.25, 0.5], [523.25, 0.5], [493.88, 0.5], [440, 0.9],
  // Happy Birthday to You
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
  if (musicTimer) {
    clearTimeout(musicTimer);
    musicTimer = null;
  }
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

  // When finished, show play state (allow replay).
  const totalMs = (t - ctx.currentTime) * 1000;
  musicTimer = setTimeout(() => {
    if (!musicPlaying) return;
    musicPlaying = false;
    musicNodes = [];
    btn.classList.remove("playing");
    btn.textContent = "♪";
    btn.setAttribute("aria-label", "Play music");
    btn.setAttribute("aria-pressed", "false");
  }, totalMs);
}

$("musicBtn").addEventListener("click", () => {
  if (musicPlaying) stopSong();
  else playSong();
});

/* ---------- Birthday cake + candles (SVG) ---------- */
const CANDLE_DATA = [
  { x: 70, color: "#ffd166" },
  { x: 95, color: "#8ecae6" },
  { x: 120, color: "#ffd166" },
  { x: 145, color: "#ff8fa3" },
  { x: 170, color: "#8ecae6" },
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

const candlesGroup = $("candles");
candlesGroup.addEventListener("click", (e) => {
  const candle = e.target.closest(".candle");
  if (candle) snuffCandle(candle);
});
candlesGroup.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const candle = e.target.closest(".candle");
  if (!candle) return;
  e.preventDefault();
  snuffCandle(candle);
});

/* ---------- Letter page ---------- */
function renderLetterBody(message) {
  const body = $("letterBody");
  body.innerHTML = "";
  const text = (message || "").trim();
  const paras = text ? text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) : [""];
  for (const p of paras) {
    const el = document.createElement("p");
    el.textContent = p;
    body.appendChild(el);
  }
  letterRevealed = false;
  body.classList.remove("revealed");
  $("letterNext").disabled = true;
  window.setTimeout(() => {
    body.classList.add("revealed");
    $("letterNext").disabled = false;
  }, 180);
}

$("letterCard").addEventListener("click", () => {
  $("letterBody").classList.add("revealed");
  $("letterNext").disabled = false;
});
$("letterCard").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    $("letterBody").classList.add("revealed");
    $("letterNext").disabled = false;
  }
});
$("letterNext").addEventListener("click", () => goStory(storyIndex + 1));

/* ---------- Memories page ---------- */
let memoryMedia = [];

function initMemories(media) {
  memoryMedia = media.slice(0, MAX_MEDIA);
  memoryIndex = 0;
  renderMemory(0);
}

function renderMemory(dir) {
  const deck = $("memoryDeck");
  const total = memoryMedia.length;
  if (!total) {
    deck.innerHTML = '<p class="memory-empty">No memories added — but the wish is still here.</p>';
    const title = $("memoryTitle");
    if (title) title.textContent = "US";
    $("memoryDots").innerHTML = "";
    $("memoryHint").textContent = "";
    $("memoryNext").textContent = "See the cake";
    return;
  }
  deck.innerHTML = "";
  memoryMedia.forEach((m, i) => {
    const rel = i - memoryIndex;
    const fig = document.createElement("figure");
    fig.className = "memory";
    const rot = (i % 2 ? 4 : -4) * Math.max(0, rel);
    let opacity = 0, x = 0, y = 0, scale = 1, rotate = rot;
    if (rel < 0) { opacity = 0; x = -120; rotate = -12; }
    else if (rel === 0) { opacity = 1; x = 0; y = 0; rotate = 0; scale = 1; }
    else if (rel === 1) { opacity = 0.92; y = 10; scale = 0.97; rotate = rot; }
    else if (rel === 2) { opacity = 0.82; y = 20; scale = 0.94; rotate = rot; }
    else { opacity = 0; y = 28; scale = 0.92; rotate = rot; }
    fig.style.zIndex = String(10 - Math.abs(rel));
    fig.style.opacity = String(opacity);
    fig.style.transform = `translate(${x}px, ${y}px) rotate(${rotate}deg) scale(${scale})`;

    const note = (m.note || "").trim() || "US";
    if (rel === 0 && $("memoryTitle")) $("memoryTitle").textContent = note;
    if (m.type === "video") {
      const video = document.createElement("video");
      video.src = m.src;
      video.controls = true;
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-label", note);
      video.addEventListener("click", (e) => e.stopPropagation());
      video.addEventListener("pointerdown", (e) => e.stopPropagation());
      fig.appendChild(video);
      if (rel === 0 && !reduceMotion()) video.play().catch(() => {});
    } else {
      const img = document.createElement("img");
      img.src = m.src;
      img.alt = note;
      img.loading = i > 1 ? "lazy" : "eager";
      img.draggable = false;
      fig.appendChild(img);
    }
    deck.appendChild(fig);
  });

  $("memoryDots").innerHTML = memoryMedia
    .map((_, i) => `<i class="${i === memoryIndex ? "active" : ""}"></i>`)
    .join("");
  const last = memoryIndex === total - 1;
  $("memoryHint").textContent = last ? "One more thing…" : "Tap for the next memory";
  $("memoryNext").textContent = last ? "See the cake" : "Next memory";
  deck.setAttribute("aria-label", `Memory ${memoryIndex + 1} of ${total}. ${last ? "Tap for the cake." : "Tap for the next memory."}`);

  if (dir) {
    const top = deck.children[memoryIndex];
    if (top) {
      top.animate(
        [{ opacity: 0, transform: `translateX(${dir * 50}px) scale(.96)` }, { opacity: 1, transform: "translateX(0) scale(1)" }],
        { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }
      );
    }
  }
}

function reduceMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function memoryStep(dir) {
  if (!memoryMedia.length) { goStory(storyIndex + 1); return; }
  if (dir > 0) {
    if (memoryIndex < memoryMedia.length - 1) { memoryIndex++; renderMemory(1); }
    else { goStory(storyIndex + 1); }
  } else if (dir < 0 && memoryIndex > 0) {
    memoryIndex--; renderMemory(-1);
  }
}

$("memoryNext").addEventListener("click", () => memoryStep(1));
$("memoryDeck").addEventListener("click", (e) => {
  if (e.target.closest("video")) return;
  if (pageDrag.suppress) { pageDrag.suppress = false; return; }
  memoryStep(1);
});
$("memoryDeck").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); memoryStep(1); } });

/* ---------- 3-page story flow ---------- */
function initStory(media) {
  storyPages = ["letter", "memories", "finale", "end"];
  storyIndex = 0;
  storyDir = 1;
  renderStory(false);
}

function pageEl(id) {
  return $("page" + (id === "letter" ? "Letter" : id === "memories" ? "Memories" : id === "finale" ? "Finale" : "End"));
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
        [
          { opacity: 0, transform: `translateX(${storyDir * 40}px)` },
          { opacity: 1, transform: "translateX(0)" },
        ],
        { duration: 350, easing: "cubic-bezier(.2,.8,.2,1)" }
      );
    }
  });

  const segbar = $("segbar");
  segbar.innerHTML = storyPages
    .map((_, i) => `<span class="seg"><i style="transform:scaleX(${i <= storyIndex ? 1 : 0})"></i></span>`)
    .join("");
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
  if (memoryMedia.length) { memoryIndex = 0; renderMemory(0); }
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
  if (e.target.closest("button,a,input,textarea,video,.candle,#musicBtn,.memory-deck")) return;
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
  const dx = pageDrag.dx;
  pageDrag.dx = 0;
  if (dx < -50) goStory(storyIndex + 1);
  else if (dx > 50) goStory(storyIndex - 1);
}
storyStage.addEventListener("pointerup", endPageDrag);
storyStage.addEventListener("pointercancel", endPageDrag);

// Swipe memory deck separately (stacked photos)
$("memoryDeck").addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  pageDrag.memActive = true; pageDrag.memX = e.clientX; pageDrag.memY = e.clientY; pageDrag.memDx = 0; pageDrag.suppress = false;
  try { $("memoryDeck").setPointerCapture(e.pointerId); } catch {}
});
$("memoryDeck").addEventListener("pointermove", (e) => {
  if (!pageDrag.memActive) return;
  const dx = e.clientX - pageDrag.memX;
  const dy = e.clientY - pageDrag.memY;
  if (Math.abs(dx) > 8) pageDrag.suppress = true;
  if (Math.abs(dx) > Math.abs(dy)) pageDrag.memDx = dx;
});
function endMemDrag(e) {
  if (!pageDrag.memActive) return;
  pageDrag.memActive = false;
  try { $("memoryDeck").releasePointerCapture(e.pointerId); } catch {}
  const dx = pageDrag.memDx || 0;
  pageDrag.memDx = 0;
  if (dx < -50) memoryStep(1);
  else if (dx > 50) memoryStep(-1);
}
$("memoryDeck").addEventListener("pointerup", endMemDrag);
$("memoryDeck").addEventListener("pointercancel", endMemDrag);

// Keyboard navigation
document.addEventListener("keydown", (e) => {
  if ($("openView").hidden || $("letterView").hidden) return;
  if (e.target.closest("input,textarea,button,[contenteditable='true']")) return;
  if (e.key === "ArrowRight") goStory(storyIndex + 1);
  if (e.key === "ArrowLeft") goStory(storyIndex - 1);
});

/* Optional: blow the candles out with your microphone. */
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
  for (let i = 0; i < micData.length; i++) {
    const v = (micData[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / micData.length);
  const now = performance.now();

  if (rms > 0.16 && now - lastSnuff > 320) {
    lastSnuff = now;
    const next = document.querySelector(".candle:not(.out)");
    if (next) snuffCandle(next);
  }

  if (micActive && candlesLeft > 0) {
    micRaf = requestAnimationFrame(listenForBlow);
  }
}

function stopMic() {
  micActive = false;
  if (micRaf) {
    cancelAnimationFrame(micRaf);
    micRaf = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((track) => track.stop());
    micStream = null;
  }
  micAnalyser = null;
  micData = null;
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

// The seal is the accessible control; tapping anywhere on the envelope works too.
$("sealBtn").addEventListener("click", openLetter);
document.querySelector(".envelope-wrap").addEventListener("click", openLetter);

/* ---------- Compose form ---------- */
const form = $("composeForm");

form.addEventListener("submit", (e) => {
  e.preventDefault();

  const message = $("message").value.trim();
  if (!message) {
    $("message").focus();
    return;
  }

  const openAtValue = $("openAt").value;
  if (!openAtValue) {
    $("openAt").focus();
    return;
  }

  const data = {
    to: $("to").value.trim(),
    from: $("from").value.trim(),
    message,
    photos: mediaData.slice(0, MAX_MEDIA),
    openAt: new Date(openAtValue).toISOString(),
  };

  const url = location.href.split("#")[0] + "#w=" + encodeData(data);

  $("shareLink").value = url;
  $("previewBtn").href = url;
  $("result").hidden = false;
  $("linkWarning").hidden = url.length <= 60000;
  $("result").scrollIntoView({ behavior: "smooth", block: "center" });
});

/* ---------- Live character counter ---------- */
const msgField = $("message");
const msgCount = $("msgCount");
function updateCount() {
  msgCount.textContent = `${msgField.value.length} / 600`;
}
msgField.addEventListener("input", updateCount);
updateCount();

/* ---------- Photo/video upload (embedded in the link) ---------- */
const photoInput = $("photo");
const photoPreview = $("photoPreview");
const photoHint = $("photoHint");

function renderPhotoPreviews() {
  photoPreview.innerHTML = "";
  photoPreview.hidden = mediaData.length === 0;
  mediaData.forEach((m, i) => {
    const card = document.createElement("div");
    card.className = "media-card";

    const thumb = document.createElement("div");
    thumb.className = "media-thumb";
    if (m.type === "video") {
      const video = document.createElement("video");
      video.src = m.src;
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      thumb.appendChild(video);
    } else {
      const img = document.createElement("img");
      img.src = m.src;
      img.alt = `Memory ${i + 1}`;
      thumb.appendChild(img);
    }

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "photo-remove";
    remove.setAttribute("aria-label", `Remove memory ${i + 1}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      mediaData.splice(i, 1);
      renderPhotoPreviews();
      syncPhotoHint();
    });
    thumb.appendChild(remove);

    const note = document.createElement("input");
    note.type = "text";
    note.className = "media-note";
    note.maxLength = 40;
    note.placeholder = "Note (optional) — blank = US";
    note.value = m.note === "US" ? "" : m.note;
    note.setAttribute("aria-label", `Optional note for memory ${i + 1}`);
    note.addEventListener("input", () => {
      mediaData[i].note = note.value.trim() || "US";
    });

    card.append(thumb, note);
    photoPreview.appendChild(card);
  });
}

function clearPhotos() {
  mediaData = [];
  photoInput.value = "";
  renderPhotoPreviews();
  syncPhotoHint();
}

function syncPhotoHint() {
  if (!mediaData.length) {
    photoHint.textContent = `Add up to ${MAX_MEDIA} photos or short videos — they become the memories page. Add an optional note for each one (otherwise it says “US”).`;
  } else {
    photoHint.textContent = `${mediaData.length} / ${MAX_MEDIA} memories added. Each one makes the link longer — keep videos short.`;
  }
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

photoInput.addEventListener("change", async () => {
  const files = Array.from(photoInput.files || []).filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
  if (!files.length) {
    syncPhotoHint();
    return;
  }
  const remaining = MAX_MEDIA - mediaData.length;
  const toAdd = files.slice(0, Math.max(0, remaining));
  if (!toAdd.length) {
    photoHint.textContent = `You can add up to ${MAX_MEDIA} memories. Remove one to add another.`;
    photoInput.value = "";
    return;
  }

  photoHint.textContent = "Processing memories…";
  let skippedVideo = false;
  try {
    for (const file of toAdd) {
      if (file.type.startsWith("video/")) {
        if (file.size > MAX_VIDEO_BYTES) {
          skippedVideo = true;
          continue;
        }
        const src = await readAsDataURL(file);
        mediaData.push({ src, type: "video", note: "US" });
      } else {
        // smaller size for multi-media links
        const src = await compressImage(file, 420, 0.58);
        mediaData.push({ src, type: "image", note: "US" });
      }
    }
    renderPhotoPreviews();
    syncPhotoHint();
    if (skippedVideo) {
      photoHint.textContent = "Some videos were too large to fit in a link (max 1.5 MB each). Try a shorter one.";
    }
  } catch (err) {
    console.error(err);
    photoHint.textContent = "Could not read one of those files. Try another.";
  } finally {
    photoInput.value = "";
  }
});

function compressImage(file, maxSize, quality) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let w = img.naturalWidth;
      let h = img.naturalHeight;
      const scale = Math.min(1, maxSize / Math.max(w, h));
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext("2d");
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, w, h);
      c.drawImage(img, 0, 0, w, h);

      let data = canvas.toDataURL("image/webp", quality);
      if (!data.startsWith("data:image/webp")) {
        data = canvas.toDataURL("image/jpeg", quality);
      }
      resolve(data);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load image"));
    };

    img.src = objectUrl;
  });
}

/* ---------- Copy link ---------- */
$("copyBtn").addEventListener("click", async () => {
  const input = $("shareLink");
  const btn = $("copyBtn");

  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand("copy");
  }

  btn.textContent = "Copied!";
  window.setTimeout(() => { btn.textContent = "Copy"; }, 1600);
});

/* ---------- Make another ---------- */
$("againBtn").addEventListener("click", () => {
  form.reset();
  clearPhotos();
  updateCount();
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
    p.vy += 0.34;
    p.vx *= 0.995;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    p.life++;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.shape === "circle") {
      ctx.beginPath();
      ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
    }
    ctx.restore();
  }

  pieces = pieces.filter((p) => p.y < h + 40 && p.life < 360);

  if (pieces.length) {
    rafId = requestAnimationFrame(loop);
  } else {
    ctx.clearRect(0, 0, w, h);
    rafId = null;
  }
}

/* ---------- Boot: decide compose vs open ---------- */
function boot() {
  stopSong();
  stopMic();
  $("musicBtn").hidden = true;
  const raw = location.hash.startsWith("#w=") ? location.hash.slice(3) : "";
  if (!raw) {
    showCompose();
    return;
  }
  try {
    showOpenView(decodeData(raw));
  } catch (err) {
    console.warn("Could not read the letter from this link.", err);
    showCompose();
  }
}

window.addEventListener("hashchange", boot);
boot();
