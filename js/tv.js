// The TV screen. It only shows what everyone in the room may see. Each time something changes, the host's window (on the
// same laptop) sends a `view`, made by tvView in game.js, and this page shows it.

import { linesHTML } from "./answers.js";
import {
  draw, esc, keepAwake, listNames, logoHTML, markerHTML, oneTo, param, pictureHTML, plural, qrSVG, rulesHTML, TRUTH_POINTS,
} from "./common.js";
import { tvChannel } from "./net.js";

const app = document.getElementById("tv");
const fullScreenButton = document.getElementById("fs");

// ---------------------------------------------------------------- pieces used on several pages

const crowding = n => (n > 12 ? "lots" : n > 8 ? "many" : ""); // the more there are, the smaller they're drawn

const topBar = (view, middle = "<span></span>") => `<div class="tvtop">${logoHTML()}${middle}
  <div class="tvround">${view.round ? `<span>Round</span><b>${view.round}</b><i>/${view.total}</i>` : ""}</div></div>`;

const caseBar = view => topBar(view, `<div class="tvcase"><span>Case file</span><b>${esc(view.category)}</b></div>`);

const tape = (words, cls = "") => `<div class="caution ${cls}">${esc(words.repeat(10))}</div>`;

const placards = players => players.map(({ name, connected }, i) => `<div class="placard ${connected ? "" : "off"}">
  <span class="no">No. ${String(i + 1).padStart(2, "0")}</span><b>${esc(name)}</b></div>`).join("");

const nameTags = list => list.map(({ name, done }) =>
  `<span class="tvchip ${done ? "done" : ""}">${done ? "✓ " : ""}${esc(name)}</span>`).join("");

const joinFoot = (view, words) => `<div class="tvfoot"><div class="tvwait"><div class="qrmini">${qrSVG(view.joinUrl)}</div>
  <p class="tvsub">${words} · room <b>${view.room}</b></p></div></div>`;

const notice = (title, text) => `<div class="tvbody col"><div class="tvh md">${title}</div><p class="tvsub">${text}</p></div>`;

// The standings, as a typed-up police record. Long lists go to two columns.
function rapSheet(scores, title) {
  const twoColumns = scores.length > 8;
  const rows = twoColumns ? Math.ceil(scores.length / 2) : scores.length;
  return `<div class="rapsheet ${twoColumns ? "two" : ""}" data-size="${rows <= 4 ? 1 : rows <= 6 ? .82 : .68}">
    <div class="head"><span>Rap sheet</span><span>${title}</span></div>
    <ol>${scores.map(({ place, name, score }) => `<li class="${place === 1 && score ? "top" : ""}"><span class="rk">${place}</span>
      <span class="nm">${esc(name)}</span><span class="sc">${score}</span></li>`).join("")}</ol></div>`;
}

// The question. Word prompts go on a big card. Pictures have the question above them, and so does the card if the host
// typed something different for it to say.
function questionHTML({ question, display, image }, size = "") {
  const above = question === display ? "" : `<div class="tvq">${esc(question)}</div>`;
  return above + (image ? `<div class="tvpic ${size || "withq"}">${pictureHTML(image)}</div>` : card(display, size));
}

const card = (text, size = "") => `<div class="tvprompt ${size}"><span class="exhibit">Exhibit A</span>${esc(text)}</div>`;

// ---------------------------------------------------------------- before the game

// The ransom-note logo, how to join, and everyone who's in, lined up for a mugshot.
function lobby({ joinUrl, room, players }) {
  const { host, pathname } = new URL(joinUrl);
  const heights = ["5′0″", "5′6″", "6′0″", "6′6″"].map((height, i) =>
    `<span style="bottom:calc(${i + 1} * 4.2vh + 3px)">${height}</span>`).join("");
  return `<div class="tvbody"><div class="tvlobby">
      <div>${logoHTML("stack")}
        <p class="tagline">the game of believable lies</p>
        <p class="joinline">Join at <b>${esc(host + pathname.replace(/\/$/, ""))}</b></p>
        <div class="codeline"><span class="lab">Room<br>code</span>
          <div class="code">${Array.from(room, letter => `<span class="ch">${letter}</span>`).join("")}</div></div></div>
      <div class="qrcard taped">${qrSVG(joinUrl)}<p>Scan to join</p></div></div></div>
    <div class="lineup ${crowding(players.length)}" data-size="1">${tape("Lies & Lagers  •  Suspects only beyond this point  •  ")}
      <div class="heights">${heights}</div>
      ${placards(players) || `<p class="empty">Waiting for suspects…</p>`}</div>`;
}

// How to play, on five cards pinned up in a crooked row.
function rules(view) {
  return `${topBar(view)}<div class="tvbody col tvrulesbody"><div class="tvh xl">How to play<span class="scribble">it's easy</span></div>
      ${rulesHTML("steps5")}
      <p class="tvsub"><span class="hl">${plural(view.total, "round")}</span>&ensp;Most points wins</p></div>
    ${joinFoot(view, "Just got here? Scan to join")}`;
}

// Between rounds, while the host looks at the next prompt: the standings or, before round 1, who's playing.
function pick(view) {
  const { round, total, scores, players } = view;
  return `${topBar(view)}<div class="tvbody col"><div class="kicker">${round ? "Next case" : "First case"}</div>
      <div class="tvh lg">Round ${round + 1}<em> of ${total}</em><span class="scribble">coming up…</span></div>
      ${round ? rapSheet(scores, `After round ${round}`)
        : `<div class="placards ${crowding(players.length)}">${placards(players)}</div>`}</div>
    ${joinFoot(view, "New suspects can join now")}`;
}

// ---------------------------------------------------------------- the round

const writing = view => `${caseBar(view)}<div class="tvbody col">${questionHTML(view.prompt)}</div>
  <div class="tvfoot">${nameTags(view.done)}</div>`;

// One evidence marker for each answer. The one being read out sits up front, with a scribbled "this one".
function reading(view) {
  const { count, index } = view.reading;
  const markers = oneTo(count).map(n => `<div class="mkwrap ${n === index + 1 ? "now" : ""}"><span class="scribble">this one</span>${
    markerHTML(n, n > index + 1 ? "dim" : "")}</div>`).join("");
  return `${caseBar(view)}<div class="tvbody col">${questionHTML(view.prompt, "small")}
    <div class="tvmarkers ${crowding(count)}" data-size="1">${markers}</div>
    <p class="tvsub"><b>Listen up.</b> Remember the number of the one you think is true.</p></div>`;
}

function voting(view) {
  const { choices, done } = view;
  return `${caseBar(view)}<div class="tvbody col">${questionHTML(view.prompt, "small")}
    <div class="tvmarkers vote ${crowding(choices)}" data-size="1">${oneTo(choices).map(n => markerHTML(n)).join("")}</div>
    <div class="tvh md">Which one's the truth?</div>
    <p class="tvsub">Tap its number on your phone · <b>${done.filter(p => p.done).length} of ${done.length}</b> in</p></div>
    <div class="tvfoot">${nameTags(done)}</div>`;
}

// Whose fakes fooled nobody. The true answer never gets listed, so this gives nothing away.
function novotes(view) {
  const { flops, prompt } = view;
  const cards = flops.map(({ n, text, author }) => `<div class="flop">${markerHTML(n)}
    <span class="who">${esc(author)}</span><span class="t">${text.includes("\n") ? linesHTML(text) : `“${esc(text)}”`}</span>
    <span class="stamp">Not buying it</span></div>`).join("");
  return `${caseBar(view)}<div class="tvbody col"><div class="tvq small">${esc(prompt.question)}</div>
    ${cards ? `<div class="tvh lg">Nobody fell for…</div>
      <div class="flops" data-size="${flops.length <= 2 ? 1.36 : flops.length <= 6 ? 1 : .78}">${cards}</div>`
      : `<div class="tvh xl">Every fake fooled<br><em>somebody.</em></div><p class="tvsub"><span class="scribble">sneaky.</span></p>`}</div>`;
}

// Every answer, who made it up and who fell for it, with the truth stamped TRUE. Big games go to two columns, and so do
// middling ones if it's a picture, because those answers take two lines each.
function reveal(view) {
  const { answers, wroteTrue, points, image } = view.reveal;
  const count = answers.length;
  const twoColumns = count > (image ? 6 : 9);
  const exhibit = image ? `<div><div class="tvpic">${pictureHTML(image, { covered: false })}</div>
      <p class="tvcredit">Picture: ${esc(image.credit || "unknown")}${image.license ? ` · ${esc(image.license)}` : ""} · via Wikipedia</p></div>`
    : card(view.prompt.display, "small");
  const rows = answers.map(({ n, text, isTrue, author, pickers }) => {
    const label = isTrue ? (pickers.length ? "Found by" : "Nobody found it") : (pickers.length ? "Fooled" : "Fooled nobody");
    return `<li class="${isTrue ? "true" : ""}">${markerHTML(n)}<div><span class="t">${linesHTML(text)}</span>
      <div class="m">${isTrue ? "" : `<span class="by"><span class="lbl lie">Lie by</span><b>${esc(author)}</b></span>`}
        <span class="lbl">${label}</span>${pickers.map(name => `<span class="tvvote">${esc(name)}</span>`).join("")}</div></div>
      ${isTrue ? `<span class="stamp green">True</span>` : ""}</li>`;
  }).join("");
  return `${caseBar(view)}<div class="tvbody"><div class="tvreveal ${twoColumns ? "two" : ""}">${exhibit}
    <div data-size="${count <= 5 ? 1 : count <= 7 || twoColumns ? .88 : .76}"><ol class="verdict">${rows}</ol><div class="tvrevfoot">
      ${wroteTrue.length ? `<p class="tvsub">${esc(listNames(wroteTrue))} wrote the true answer! +${TRUTH_POINTS}</p>` : ""}
      ${points.map(({ name, n }) => `<span class="ptsticker"><b>+${n}</b>${esc(name)}</span>`).join("")}</div></div></div></div>`;
}

// ---------------------------------------------------------------- scores and the end

const scores = view => `${topBar(view)}<div class="tvbody col"><div class="kicker">After round ${view.round} of ${view.total}</div>
  <div class="tvh lg">The rap sheet</div>${rapSheet(view.scores, "Standings")}</div>`;

// The winner's WANTED poster. If it's a tie, they're all on it.
function final(view) {
  const { winners, scores: standings } = view;
  if (!winners.length) {
    return `${topBar(view)}<div class="tvbody col"><div class="tvh lg">Game over</div>${rapSheet(standings, "Final standings")}</div>`;
  }
  const tie = winners.length > 1;
  return `${topBar(view)}<div class="tvbody"><div class="final">
      <div class="wanted taped"><div class="w1">Wanted</div><div class="w2">For crimes against the truth</div>
        <div class="w3 ${winners.length > 4 ? "lots" : tie ? "tie" : ""}">${esc(listNames(winners))}</div>
        <div class="w4">${plural(standings[0].score, "point")}${tie ? " each" : ""}</div>
        <div class="w5">Reward: bragging rights</div><span class="stamp">Winner${tie ? "s" : ""}</span></div>
      ${rapSheet(standings, "Final standings")}</div></div>
    <div class="tvfoot"></div>${tape("Case closed  •  ", "finaltape")}`;
}

const PAGES = { lobby, rules, pick, writing, reading, voting, novotes, reveal, scores, final };

// ---------------------------------------------------------------- putting it on the screen

function show(html) {
  const before = app.querySelector("img");
  if (!draw(app, html)) return;
  const after = app.querySelector("img");
  if (before && before.src === after?.src) after.replaceWith(before); // it's still the same picture, so don't let it blink
  fit();
}

// Makes sure it all fits, whatever's in it.
function fit() {
  app.querySelectorAll(".tvprompt").forEach(fitWidth);
  app.querySelectorAll("[data-size]").forEach(fitHeight);
}

// A question with a very long name in it gets smaller words.
function fitWidth(prompt) {
  prompt.style.cssText = "";
  const css = getComputedStyle(prompt);
  const sides = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight);
  const space = prompt.clientWidth - sides;
  prompt.style.width = "min-content"; // squeezed until only the longest word holds it open
  const longestWord = prompt.clientWidth - sides;
  prompt.style.width = "";
  if (longestWord <= space) return;
  const least = prompt.classList.contains("small") ? .75 : .5; // any smaller and nobody could read it from the sofa
  const size = parseFloat(css.getPropertyValue("--fs")) * Math.max(least, space / longestWord * .985);
  prompt.style.setProperty("--fs", `${size}vw`);
  prompt.style.overflowWrap = "anywhere"; // if it's still too long, it can run on to the next line
}

// Parts that grow with the number of players say how big to draw them in data-size, where 1 is normal. If that makes the
// page too tall, they shrink until it fits. (app.css knows the size as --k.)
function fitHeight(part) {
  const body = app.querySelector(".tvbody");
  let size = Number(part.dataset.size);
  part.style.setProperty("--k", size);
  while (size > .4 && body.scrollHeight > body.clientHeight) part.style.setProperty("--k", size -= .02);
}

const goFullScreen = () => document.documentElement.requestFullscreen?.();

function start() {
  document.fonts.addEventListener("loadingdone", fit); // words change size when their font arrives
  addEventListener("resize", fit);
  fullScreenButton.addEventListener("click", goFullScreen);
  document.addEventListener("dblclick", () => (document.fullscreenElement ? document.exitFullscreen() : goFullScreen()));
  document.addEventListener("fullscreenchange", () => fullScreenButton.classList.toggle("hide", Boolean(document.fullscreenElement)));
  keepAwake();

  const room = param("room");
  if (!room) return show(notice("No room yet", "Open the TV screen from the host's laptop (the “Open TV screen” button)."));

  let lastHeard = 0;
  const channel = tvChannel(room.toUpperCase());
  const checkIn = () => channel.postMessage({ k: "hello" }); // the host answers with a view
  channel.onmessage = ({ data }) => {
    if (data.k !== "view") return;
    lastHeard = Date.now();
    show(PAGES[data.view.phase](data.view));
  };
  checkIn();
  setInterval(() => {
    const silence = Date.now() - lastHeard;
    if (silence > 9000) checkIn();
    if (silence > 25000 && lastHeard) show(notice("Lost the host's window", "Is the host page still open on the laptop?"));
  }, 3000);
}

start();
