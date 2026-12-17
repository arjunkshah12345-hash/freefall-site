import { createSky } from "./sky.js";

const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/* The fall: every section names an altitude (km), a camera pitch and how much cloud is in your face. */
const stops = [...document.querySelectorAll("[data-sky]")].map((el) => ({ el, views: [el.dataset.sky, el.dataset.skyTall ?? el.dataset.sky].map((s) => s.split(",").map(Number)) }));
let marks = [];
const measure = () => {
  marks = stops.map(({ el, views }) => {
    const v = views[+(innerWidth < 680)];
    const top = el.getBoundingClientRect().top + scrollY, h = el.offsetHeight, vh = innerHeight;
    // Hold the view while a section fills the screen; move only between sections.
    // Cloud has to arrive before its dark text does, and stay until that text has gone.
    const cloud = v[2] > 0;
    return { from: Math.max(0, top - vh * (cloud ? 0.45 : 0.2)), to: Math.max(0, top + h - vh * (cloud ? 0.6 : 0.88)), v };
  });
};
const viewAt = (y) => {
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i], n = marks[i + 1];
    if (y <= m.to || !n) return m.v;
    if (y < n.from) { let t = (y - m.to) / (n.from - m.to); t = t * t * (3 - 2 * t); return m.v.map((a, k) => a + (n.v[k] - a) * t); }
  }
};

const canvas = $("#sky"), altText = $("#alt");
let sky = null, gold = 0, goldTo = 0, cam = null, last = 0, clock = 12, travel = 0, lastDraw = 0;
let seenY = -1; const gust = { x: 0, y: 0, power: 0 };
let quality = 0.5, slow = 0, quick = 0;
try { sky = createSky(canvas); } catch (e) { console.warn("Sky unavailable, showing the still picture.", e); }
canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); sky = null; root.classList.remove("gl"); });

const fit = () => {
  const d = Math.min(devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(innerWidth * d); canvas.height = Math.round(innerHeight * d);
  measure();
  resizeSky();
};
// Render at most ~0.45 megapixels of cloud and let the screen scale it up; clouds are soft.
let words = [];
const shapeWords = () => { for (const w of words) { w.cloud.shape(); w.width = w.el.offsetWidth; } };
const resizeSky = () => { const k = Math.min(1, Math.sqrt((900000 * quality) / (innerWidth * innerHeight))); sky?.size(innerWidth * k, innerHeight * k); };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const rolled = scrollY !== seenY; seenY = scrollY;
  gust.power *= Math.exp(-dt * 1.4);
  const want = viewAt(scrollY);
  if (!want) return;
  cam ??= [...want];
  const ease = calm.matches ? 1 : 1 - Math.exp(-dt * 6);
  let moved = 0;
  cam = cam.map((a, k) => { const d = (want[k] - a) * ease; moved += Math.abs(d); return a + d; });
  const g = (goldTo - gold) * (calm.matches ? 1 : 1 - Math.exp(-dt * 1.6)); gold += g; moved += Math.abs(g);
  altText.textContent = (Math.round(cam[0] * 100) * 10).toLocaleString("en-US");
  const busy = moved > 0.0006 || rolled;
  if (!sky || document.hidden) return;
  if (!busy && (calm.matches ? lastDraw && now - lastDraw < 1000 : now - lastDraw < 30)) return;
  const gap = now - lastDraw; lastDraw = now;
  if (!calm.matches) { clock += dt * 1; travel += dt * 0.006; }
  sky.draw({ time: clock * 2, alt: cam[0], pitch: cam[1], gold, fog: cam[2], travel, still: calm.matches ? 0 : busy ? clamp(0.72 - moved * 14, 0, 0.72) : 0.88 });
  for (const w of words) {
    const rect = w.el.getBoundingClientRect(), vh = innerHeight;
    if (rect.bottom < -60 || rect.top > vh + 60) { if (!calm.matches) w.gone = 1; continue; }
    // Words gather out of mist as they arrive, and thin out again as you fall past them.
    const aim = root.classList.contains("gone") ? 1 : calm.matches ? 0 : Math.max(clamp((rect.top - vh * 0.72) / (vh * 0.25)), clamp((vh * 0.10 - rect.top - rect.height * 0.5) / (vh * 0.18)));
    w.gone += (aim - w.gone) * (calm.matches ? 1 : 1 - Math.exp(-Math.min(gap, 100) / 1000 * 2.4));
    w.cloud.draw({ rect, sharp: clamp(quality * 1.6, 0.35, 0.8), time: clock * 2, gold, gone: w.gone, gust: gust.power, wind: gust });
  }
  if (!root.classList.contains("gl")) root.classList.add("gl");
  // Trade sharpness for smoothness on slow machines.
  if (busy && gap < 250) { gap > 26 ? slow++ : quick++; }
  if (slow > 14 && slow > quick && quality > 0.12) { quality *= 0.65; slow = quick = 0; resizeSky(); }
  if (quick > 200) slow = quick = 0;
}
let job = null;
addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  const speed = Math.hypot(e.movementX, e.movementY);
  gust.x += (e.clientX - gust.x) * 0.5; gust.y += (e.clientY - gust.y) * 0.5;
  gust.power = Math.min(0.3, gust.power + speed * 0.004);
}, { passive: true });
addEventListener("resize", () => { fit(); if (words.some((w) => w.width !== w.el.offsetWidth)) shapeWords(); });
new ResizeObserver(measure).observe($("#page"));
document.fonts.ready.then(measure);


const sunset = $("#sunset");
const setGold = (on) => { goldTo = on ? 1 : 0; root.classList.toggle("gold", on); sunset.setAttribute("aria-pressed", on); sunset.textContent = on ? "Daylight" : "Sunset"; };
sunset.addEventListener("click", () => setGold(!goldTo));
if (new URLSearchParams(location.search).has("sunset")) { setGold(true); gold = 1; }

/* Entrances */
if (!calm.matches && "IntersectionObserver" in window) {
  root.classList.add("anim");
  const io = new IntersectionObserver((list) => {
    let i = 0;
    for (const e of list) if (e.isIntersecting || e.boundingClientRect.top < 0) {
      e.target.style.setProperty("--d", `${Math.min(i++, 6) * 0.07}s`); e.target.classList.add("in"); io.unobserve(e.target);
    }
  }, { rootMargin: "0px 0px -8% 0px" });
  document.querySelectorAll(".rise").forEach((e) => io.observe(e));
}

/* The demo: the same pill as the app, working this page. */
const pill = $("#pill"), row = $("#top-row"), say = $("#say"), runBtn = $("#run"), stopBtn = $("#stop"), cur = $("#cursor"), slot = $(".slot");
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const note = (text) => { const n = h("div", "note"); n.append(h("p", "", text)); row.replaceChildren(n); };
class Stopped extends Error {}
let at = { x: innerWidth / 2, y: innerHeight - 80 }, escAt = 0, tidy = 0;

const wait = (ms, j) => new Promise((ok, no) => { const t = setTimeout(ok, ms); j.cancel.push(() => { clearTimeout(t); no(new Stopped()); }); });
const place = () => { cur.style.transform = `translate(${at.x}px, ${at.y}px)`; };
async function glide(el, j) {
  const r = el.getBoundingClientRect(), to = { x: r.left + r.width * 0.55, y: r.top + r.height * 0.5 }, from = { ...at };
  cur.classList.add("on");
  const ms = calm.matches ? 0 : 750, t0 = performance.now();
  for (let t = 0; t < 1;) {
    t = ms ? clamp((performance.now() - t0) / ms) : 1;
    const e = 1 - (1 - t) ** 3, arc = Math.sin(t * Math.PI) * 40;
    at = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - arc }; place();
    await wait(16, j);
  }
}
async function press(el, j) {
  await glide(el, j);
  cur.classList.remove("tap"); void cur.offsetWidth; cur.classList.add("tap");
  await wait(140, j);
}
async function scrollToEl(el, ms, j) {
  const from = scrollY, t0 = performance.now();
  const goal = () => Math.min(root.scrollHeight - innerHeight, el.getBoundingClientRect().top + scrollY - (innerHeight - el.offsetHeight) / 2);
  if (calm.matches) return scrollTo({ top: goal(), behavior: "instant" });
  for (let t = 0; t < 1;) {
    t = clamp((performance.now() - t0) / ms);
    const e = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
    scrollTo({ top: from + (goal() - from) * e, behavior: "instant" });
    await wait(16, j);
  }
}
const permission = (question, detail, j) => new Promise((ok, no) => {
  const card = h("div", "approval"); card.setAttribute("role", "alertdialog"); card.setAttribute("aria-label", question);
  const deny = h("button", "", "Don’t allow"), allow = h("button", "primary", "Allow"), btns = h("div");
  deny.type = allow.type = "button"; deny.onclick = () => ok(false); allow.onclick = () => ok(true);
  btns.append(deny, allow); card.append(h("p", "q", question), h("p", "", detail), btns); row.replaceChildren(card);
  deny.focus({ preventScroll: true });
  j.cancel.push(() => no(new Stopped()));
});

const tricks = [
  [/sun ?set|sunrise|dusk|evening|golden|orange/i, async (j) => {
    if (goldTo) return "It’s already sunset.";
    note("Click “Sunset” in the menu"); await press(sunset, j); sunset.click(); await wait(1500, j); return "Done. It’s evening.";
  }],
  [/day ?light|day ?time|morning|noon|blue sky/i, async (j) => {
    if (!goldTo) return "It’s already daytime.";
    note("Click “Daylight” in the menu"); await press(sunset, j); sunset.click(); await wait(1500, j); return "Done. It’s daytime.";
  }],
  [/download|install|get freefall|bottom|land|ground/i, async (j) => {
    note("Click “Get Freefall”"); await press($("#nav-get"), j); note("Falling 4,000 metres");
    cur.classList.remove("on"); await scrollToEl($(".pack"), 9000, j); return "Landed.";
  }],
  [/delete|remove|destroy|erase|wipe/i, async (j) => {
    note("Find everything on this page"); await glide($("h1"), j); await wait(350, j);
    if (!(await permission("Allow deleting a website?", "Delete everything on this page", j))) return "Okay, I left it alone.";
    note("Deleting this website"); root.classList.add("gone"); await wait(calm.matches ? 600 : 2100, j);
    note("Gone. Putting it back, because you’ll want the rest."); await wait(1900, j); root.classList.remove("gone"); return "All back.";
  }],
];

const dock = () => {
  const r = slot.getBoundingClientRect(), away = r.bottom < 70 || r.top > innerHeight - 20;
  const on = away && (job || Date.now() < tidy);
  if (on !== pill.classList.contains("dock")) { slot.style.minHeight = on ? `${56}px` : ""; pill.classList.toggle("dock", !!on); }
};
addEventListener("scroll", dock, { passive: true });

async function run(text) {
  text = text.trim();
  if (!text) return say.focus();
  job?.stop();
  const j = { cancel: [], stop() { this.cancel.splice(0).forEach((f) => f()); } };
  const r = pill.getBoundingClientRect();
  job = j; at = { x: r.left + r.width / 2, y: r.top - 10 }; place();
  say.value = text; pill.classList.add("busy"); runBtn.hidden = true; stopBtn.hidden = false;
  const focusBack = document.activeElement === say || pill.contains(document.activeElement);
  let end;
  try {
    const trick = tricks.find(([re]) => re.test(text));
    note("Reading the page"); await wait(500, j);
    end = trick ? await trick[1](j) : "This demo only knows its three requests. The app sends yours to a real model.";
  } catch (e) {
    if (!(e instanceof Stopped)) throw e;
    root.classList.remove("gone"); end = "Stopped.";
  }
  if (job !== j) return;
  job = null; cur.classList.remove("on"); pill.classList.remove("busy"); runBtn.hidden = false; stopBtn.hidden = true;
  note(end); say.value = ""; tidy = Date.now() + 5000; dock(); setTimeout(dock, 5100);
  if (focusBack && !pill.classList.contains("dock")) say.focus({ preventScroll: true });
}
$("#ask").addEventListener("submit", (e) => { e.preventDefault(); run(say.value); });
stopBtn.addEventListener("click", () => job?.stop());
document.querySelectorAll(".tricks button").forEach((b) => b.addEventListener("click", () => run(b.textContent)));
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const now = Date.now();
  if (now - escAt < 600) { job?.stop(); escAt = 0; } else escAt = now;
});
// As in the app: take the wheel and it lets go.
for (const type of ["wheel", "touchmove"]) addEventListener(type, () => { if (job && !row.querySelector(".approval")) job.stop(); }, { passive: true });
/* Downloads: show the visitor's own system first, with the others one click away. */
{
  const ua = navigator.userAgent, phone = /iPhone|iPad|Android/i.test(ua);
  const mine = /Windows/i.test(ua) ? "win" : /Linux|X11/i.test(ua) && !phone ? "linux" : "mac";
  const picks = [...document.querySelectorAll(".picks button")];
  const pick = (os) => picks.forEach((b) => { const on = b.dataset.os === os; b.setAttribute("aria-pressed", on); $("#os-" + b.dataset.os).hidden = !on; });
  $(".picks").hidden = false; $(".builds").classList.add("one"); pick(mine);
  picks.forEach((b) => b.addEventListener("click", () => pick(b.dataset.os)));
  if (navigator.clipboard) document.querySelectorAll(".cmd button").forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(b.previousElementSibling.textContent); b.textContent = "Copied"; } catch { getSelection().selectAllChildren(b.previousElementSibling); b.textContent = "Selected"; }
      setTimeout(() => { b.textContent = "Copy"; }, 1600);
    });
  });
}

/* The dialog figure plays while you can see it, and rests finished. */
const stage = $("#stage"), typed = $("#typed"), field = $(".field"), ok = $("#ok"), figCur = $("#fig-cur"), steps = [...$("#steps").children];
const phrase = typed.textContent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const figTo = (el, fx, fy) => {
  const a = stage.querySelector(".win").getBoundingClientRect(), b = el.getBoundingClientRect();
  figCur.style.transition = "transform .7s cubic-bezier(.2,.8,.2,1)";
  figCur.style.transform = `translate(${b.left - a.left + b.width * fx}px, ${b.top - a.top + b.height * fy}px)`;
};
const step = (n) => steps.forEach((s, i) => { s.className = i === n ? "now" : i > n ? "wait" : ""; });
let playing = false, seen = false;
async function play() {
  if (playing) return; playing = true;
  while (seen) {
    typed.textContent = ""; field.classList.remove("on"); step(0); await sleep(500);
    figTo(field, 0.4, 0.4); await sleep(800); field.classList.add("on"); await sleep(350);
    step(1); for (let i = 1; i <= phrase.length; i++) { typed.textContent = phrase.slice(0, i); await sleep(38); }
    await sleep(300); step(2); figTo(ok, 0.55, 0.5); await sleep(800);
    ok.classList.add("hit"); await sleep(170); ok.classList.remove("hit"); field.classList.remove("on"); await sleep(250);
    steps.forEach((s) => (s.className = "")); await sleep(2600);
  }
  playing = false;
}
figTo(ok, 0.55, 0.5);
if (!calm.matches) new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) play(); }, { threshold: 0.4 }).observe(stage);

fit();
document.fonts.load("900 expanded 100px Archivo").catch(() => {}).then(() => {
  if (sky) { words = [...document.querySelectorAll(".cloud")].map((el, i) => ({ el, gone: calm.matches ? 0 : 1, cloud: sky.letters(el, i * 0.37) })); shapeWords(); }
  requestAnimationFrame(frame);
});
