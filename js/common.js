// Helpers shared by the host, TV and phone pages.

export const MAX_NAME = 16;    // letters in a player's name
export const MAX_ANSWER = 160; // letters in an answer
export const TRUTH_POINTS = 2; // for picking the true answer, or writing it yourself
export const LIE_POINTS = 1;   // for each player your fake fools

// ---------------------------------------------------------------- words

const HTML_CODES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

// Everything a player types goes through esc() before it goes on a page, so it can't be read as code.
export const esc = text => String(text ?? "").replace(/[&<>"']/g, c => HTML_CODES[c]);

export const cleanName = text => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim();

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// "Ava", "Ava and Ben", "Ava, Ben and Cleo"
export function listNames(names) {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// 1st, 2nd, 3rd, 4th, 11th, 21st…
export function ordinal(n) {
  const endings = ["th", "st", "nd", "rd"];
  const lastTwo = n % 100;
  return n + (endings[(lastTwo - 20) % 10] || endings[lastTwo] || "th");
}

export const randomText = (letters, length) =>
  Array.from(crypto.getRandomValues(new Uint32Array(length)), n => letters[n % letters.length]).join("");

export const uid = (length = 10) => randomText("abcdefghijkmnpqrstuvwxyz23456789", length);

// ---------------------------------------------------------------- lists and timing

export const oneTo = n => Array.from({ length: n }, (_, i) => i + 1);

// Wraps a job so that however often it's asked for, it runs at most once every `ms` milliseconds.
export function throttled(job, ms) {
  let timer = null;
  return () => {
    timer ??= setTimeout(() => {
      timer = null;
      job();
    }, ms);
  };
}

// ---------------------------------------------------------------- web addresses

export const param = name => new URLSearchParams(location.search).get(name);

// ?net=local is a test mode: every page is a tab in the same browser, and they talk to each other directly.
export const netMode = () => (param("net") === "local" ? "local" : "peer");

// The address of one of the game's own pages. Test mode carries over from page to page.
export function pageUrl(page, room = "") {
  const url = new URL(page, location.href);
  if (room) url.searchParams.set("room", room);
  if (netMode() === "local") url.searchParams.set("net", "local");
  return url.href;
}

// Where players join. The TV shows it, and the QR code opens it.
export const joinUrl = room => pageUrl("./", room);

// ---------------------------------------------------------------- remembering things

// Browser storage that never throws. (It can be full, or switched off in a private window.)
const safeStorage = getStore => ({
  get(key, fallback = null) {
    try {
      return JSON.parse(getStore().getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { getStore().setItem(key, JSON.stringify(value)); } catch { /* it just won't be remembered */ }
  },
  del(key) {
    try { getStore().removeItem(key); } catch { /* nothing to forget */ }
  },
});

export const storage = safeStorage(() => localStorage);   // kept until it's cleared
export const session = safeStorage(() => sessionStorage); // kept until the tab is closed, even if the page reloads

// ---------------------------------------------------------------- staying awake

let wakeLock = null;

async function holdWakeLock() {
  if (document.visibilityState !== "visible" || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await navigator.wakeLock.request("screen"); } catch { /* not allowed yet: the next tap tries again */ }
}

// Keep the screen from going to sleep, where the browser allows it. The browser lets go whenever the page is hidden, so
// ask again when it comes back.
export function keepAwake() {
  if (!navigator.wakeLock) return;
  document.addEventListener("visibilitychange", holdWakeLock); // (adding the same listener again does nothing)
  document.addEventListener("click", holdWakeLock);
  holdWakeLock();
}

// ---------------------------------------------------------------- drawing

// Fills part of the page with HTML, unless that's what it has already. Leaving it alone saves work, keeps buttons still
// while somebody's reaching for one, and doesn't disturb anyone who's typing. Returns whether it changed anything.
const drawn = new WeakMap();
export function draw(part, html) {
  if (drawn.get(part) === html) return false;
  drawn.set(part, html);
  part.innerHTML = html;
  return true;
}

// ---------------------------------------------------------------- pieces of page

// Where a cover sits on its picture. Covers are measured in shares of the picture (0 to 1), so they fit at any size.
export const coverStyle = ({ x, y, w, h }) => `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`;

const coverHTML = (cover, i, editing) => `<span class="cover" style="${coverStyle(cover)}">${editing
  ? `<button class="cover-x" data-act="cover-x" data-i="${i}" title="Remove this cover">×</button>` : ""}</span>`;

// A picture, with its covers on unless told otherwise. The TV uses its real size (--w and --h) to work out how big to go.
export function pictureHTML({ url, width, height, covers = [] }, { covered = true, editing = false, cls = "" } = {}) {
  const size = width && height ? ` style="--w:${Number(width)};--h:${Number(height)}"` : "";
  const image = `<img src="${esc(url)}" alt="" draggable="false">`;
  const boxes = covered ? covers.map((cover, i) => coverHTML(cover, i, editing)).join("") : "";
  return `<div class="pic ${cls}"><div class="pic-frame${editing ? " editing" : ""}"${size}>${image}${boxes}</div></div>`;
}

// A QR code for a web address. The same one is shown over and over, so it's only worked out once.
const qrCodes = new Map();
export function qrSVG(text) {
  if (!window.qrcode) return "";
  if (!qrCodes.has(text)) {
    const code = window.qrcode(0, "M");
    code.addData(text);
    code.make();
    qrCodes.set(text, code.createSvgTag({ cellSize: 4, margin: 2, scalable: true }));
  }
  return qrCodes.get(text);
}

// An evidence marker: the yellow numbered tent that stands for an answer, everywhere.
export const markerHTML = (n, cls = "") => `<span class="mk ${cls}">${n}</span>`;

// "How to play": the TV, the host's laptop and the phones all show these same five steps before round 1.
const RULES = [
  ["A question goes up on the TV", "A weird word, an odd fact or a mystery picture."],
  ["Make up an answer that sounds true", "Type it on your phone. The goal is to fool everyone."],
  ["The host reads out every answer", "Everyone's fakes plus the real one, all mixed up."],
  ["Vote for the one you think is true", "Tap its number on your phone."],
  ["Score points", `${TRUTH_POINTS} for picking the true answer, and ${LIE_POINTS} for every player who falls for your fake.`],
];

export const rulesHTML = (cls = "rules-list") => `<ol class="${cls}">${RULES.map(([step, detail], i) =>
  `<li>${markerHTML(i + 1)}<span class="txt"><b>${step}.</b> ${detail}</span></li>`).join("")}</ol>`;

// The logo: "LIES & LAGERS" in cut-out ransom-note letters. The number after each letter picks its scrap of paper.
const LOGO = [["L1", "I2", "E3", "S4"], ["L5", "A6", "G2", "E4", "R1", "S3"]]
  .map(word => `<span class="w">${word.map(([letter, scrap]) => `<span class="r r${scrap}">${letter}</span>`).join("")}</span>`)
  .join(`<span class="amp">&amp;</span>`);

export const logoHTML = (cls = "") => `<div class="ransom ${cls}" role="img" aria-label="Lies &amp; Lagers">${LOGO}</div>`;
