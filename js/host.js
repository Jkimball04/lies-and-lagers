// The host's laptop, which runs the whole game. game.js has the rules and host-screens.js has the pages; this file joins
// them up with the players' phones, the TV and the host's clicks. The game is saved after every change, so if this page
// reloads, it picks up right where it left off.

import { readBoxes } from "./answers.js";
import { cleanName, draw, keepAwake, logoHTML, netMode, pageUrl, param, storage, throttled } from "./common.js";
import { watchForCovers } from "./covers.js";
import { categoryById, FRIENDS, loadDeck } from "./deck.js";
import {
  addPlayer, cancelRound, canResume, castVote, confirmVotes, dealtPrompt, finishGame, game, goTo, MAX_PLAYERS, nameOf, newGame,
  nextRound, playAgain, playerById, playerNamed, playerView, readAnswer, removePlayer, resumeGame, sendBack, setSkipped,
  startReading, startRound, startVoting, swapPrompt, toggleCorrect, tvView, writeAnswer,
} from "./game.js";
import { headerHTML, PAGES, resumeHTML, sideHTML, typedHTML, writingTag } from "./host-screens.js";
import { hostNet, tvChannel } from "./net.js";
import { readPage, searchPages } from "./wiki.js";

const GAME_ROUNDS = 13;     // ?rounds= in the web address changes it, for a quick test
const PING_EVERY = 4000;
const GONE_AFTER = 15000;   // a phone that hasn't answered for this long has dropped off
const SAVE_KEY = "ll-host";

const mode = netMode();
const lastGame = storage.get(SAVE_KEY);
const phones = new Map();   // connection id (cid) -> player id (pid)
let net = null;             // the connection to the phones: see net.js
let tv = null;              // and to the TV's window

// What's open on the host's page that isn't part of the game. The pages in host-screens.js are drawn from this and `game`.
const ui = {
  netStatus: "starting",
  draft: null,              // the next round's prompt: the dealt one, or the host's own as far as they've got with it
  editCovers: false,        // whether the host is covering up parts of its picture
  wiki: {},                 // their Wikipedia search: { words, searching, error, results, reading, page }
};

const $ = selector => document.querySelector(selector);

// ---------------------------------------------------------------- starting up

async function start() {
  draw($("#hdr"), logoHTML());
  try {
    await loadDeck();
  } catch {
    draw($("#main"), `<p class="panel err">Sorry, the prompts didn't load. Check the internet connection, then reload this page.</p>`);
    return;
  }
  document.addEventListener("click", onClick);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onInput); // some browsers leave out "input" for menus and tick boxes
  document.addEventListener("submit", onSubmit);
  document.addEventListener("error", onPictureError, true); // (errors don't bubble up, so catch them on the way down)
  watchForCovers($("#main"), addCover);

  if (param("new") === null && canResume(lastGame, mode)) draw($("#main"), resumeHTML(lastGame));
  else begin();
}

function begin(saved = null) {
  if (saved) resumeGame(saved);
  else newGame(mode, Math.min(50, Math.max(1, parseInt(param("rounds"), 10) || GAME_ROUNDS)));

  net = hostNet(game.room, mode, {
    onMessage,
    onDisconnect,
    onStatus(status) {
      ui.netStatus = status;
      drawHeader();
    },
  });
  tv = tvChannel(game.room);
  tv.onmessage = ({ data }) => { if (data.k === "hello") tellTV(); };
  setInterval(heartbeat, PING_EVERY);
  addEventListener("pagehide", save);
  keepAwake();
  turnPage();
}

// ---------------------------------------------------------------- keeping every screen up to date

// Something has changed: redraw whatever looks different now, tell the TV and these players' phones, and save.
function refresh(pids = [], { mainToo = true } = {}) {
  drawHeader();
  draw($("#side"), sideHTML());
  if (mainToo) drawMain();
  tellPhones(pids);
  tellTVSoon();
  saveSoon();
}

const drawHeader = () => draw($("#hdr"), headerHTML(ui));
const drawMain = () => draw($("#main"), PAGES[game.phase](ui));

// Everyone moves on to another page.
function turnPage() {
  setDraft(game.phase === "pick" ? dealtDraft() : null);
  refresh(game.order);
  scrollTo(0, 0);
}

// Somebody's phone has joined, come back or dropped off. The host may be in the middle of typing their own prompt, so that
// page is left alone.
const phonesChanged = () => refresh([], { mainToo: game.phase !== "pick" });

// Somebody's typing. Only their words are updated, so the buttons on their card stay put for the host to press.
function showTyping(pid) {
  const card = $(`.wcard[data-pid="${pid}"]`);
  card.querySelector(".draft-text").innerHTML = typedHTML(pid);
  card.querySelector(".tag").outerHTML = writingTag(pid);
}

function tellPhones(pids) {
  for (const [cid, pid] of phones) {
    if (pids.includes(pid)) net.send(cid, { t: "view", view: playerView(pid) });
  }
}

const tellTV = () => tv.postMessage({ k: "view", view: tvView() });
const tellTVSoon = throttled(tellTV, 60);

function save() {
  game.updated = Date.now();
  storage.set(SAVE_KEY, game);
}
const saveSoon = throttled(save, 300);

let toastTimer = null;
function toast(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("#toast").textContent = ""; }, 5000);
}

// ---------------------------------------------------------------- phones

function onMessage(cid, message) {
  if (!message || typeof message !== "object") return;
  if (message.t === "hello") return hello(cid, message);
  const pid = phones.get(cid);
  if (!pid) return;
  heardFrom(pid);
  if (message.t === "draft") {
    if (writeAnswer(pid, message.text, false)) {
      showTyping(pid);
      saveSoon();
    }
  } else if (message.t === "submit") {
    writeAnswer(pid, message.text, true);
    refresh([pid]);
  } else if (message.t === "vote") {
    castVote(pid, message.n);
    refresh([pid]);
  }
}

// A phone says who it is: somebody new, or somebody whose phone lost touch, reloaded or was swapped for another.
function hello(cid, message) {
  const name = cleanName(message.name);
  if (!name) return sendOff(cid, "Please type your name.");

  let player = playerById(message.pid);
  if (!player) {
    player = playerNamed(name); // on another phone or in a new tab? Let them back in, with their score
    if (player && isHere(player)) return sendOff(cid, `Someone called ${player.name} is already playing. Try a different name.`);
    if (!player && game.order.length >= MAX_PLAYERS) return sendOff(cid, "Sorry, this game is full.");
    player ??= addPlayer(name);
  }

  // One phone each. Any other one is told why it's been cut off, so it doesn't keep trying to get back in.
  for (const [other, pid] of phones) {
    if (pid === player.pid && other !== cid) sendOff(other, "You're playing on another phone now, so this one has left the game.");
  }
  phones.set(cid, player.pid);
  net.send(cid, { t: "welcome", pid: player.pid, name: player.name });
  heardFrom(player.pid);
  tellPhones([player.pid]);
}

const isHere = ({ pid, lastSeen }) => [...phones.values()].includes(pid) && Date.now() - lastSeen < 8000;

function heardFrom(pid) {
  const player = playerById(pid);
  player.lastSeen = Date.now();
  if (player.connected) return;
  player.connected = true;
  phonesChanged();
}

// Tells a phone why it can't play, then hangs up once that's had time to get there.
function sendOff(cid, reason) {
  phones.delete(cid);
  net.send(cid, { t: "bye", reason });
  setTimeout(() => net.drop(cid), 400);
}

function onDisconnect(cid) {
  const player = playerById(phones.get(cid));
  phones.delete(cid);
  if (!player) return;
  player.connected = false;
  phonesChanged();
}

// A phone can vanish without a word, so check on them all every few seconds.
function heartbeat() {
  let lostSomeone = false;
  for (const [cid, pid] of phones) {
    net.send(cid, { t: "ping" });
    const player = playerById(pid);
    if (player.connected && Date.now() - player.lastSeen > GONE_AFTER) {
      player.connected = false;
      lostSomeone = true;
    }
  }
  if (lostSomeone) phonesChanged();
}

// ---------------------------------------------------------------- the next prompt

const setDraft = draft => Object.assign(ui, { draft, editCovers: false, wiki: {} });

function showDraft(draft) {
  setDraft(draft);
  refresh();
}

// The dealt prompt. It's a copy, so covering up part of its picture doesn't change the deck.
function dealtDraft() {
  const dealt = dealtPrompt();
  if (!dealt) return null; // they've all been played
  const { id, category, prompt, answer, boxes = boxesFor(category), say = [], source, image } = dealt;
  return {
    deckId: id, category, question: prompt, display: image ? "" : prompt, answer, boxes, say, source, sitOut: [],
    image: image ? { ...image, covers: [...image.covers] } : null,
  };
}

const blankDraft = () => ({
  deckId: null, category: FRIENDS.id, question: "", display: "", answer: "", boxes: null, say: [], source: null, sitOut: [],
  image: null,
});

// What a picture category's two answer boxes are called. The others only have one box.
const boxesFor = category => categoryById(category).boxes ?? null;

function startDraft() {
  const { deckId, category, answer, say, image, sitOut } = ui.draft;
  const [question, display] = [ui.draft.question, ui.draft.display].map(text => text.trim());
  const [first, second] = answer.split("\n").map(text => text.trim());
  if (!question || !first) return toast("Fill in the question and the true answer first.");
  const boxes = second ? ui.draft.boxes : null; // if the host leaves the second one blank, the players don't get it either
  const prompt = { deckId, category, question, display: image ? "" : display || question, answer, boxes, say, image };
  startRound(prompt, sitOut.filter(playerById)); // (one of them may have left since)
  turnPage();
}

// Picture categories come with their own question. It goes in for the host, unless they've already written one.
function chooseCategory(id) {
  const { draft } = ui;
  const written = draft.question.trim();
  if (!written || written === categoryById(draft.category).question) draft.question = categoryById(id).question;
  draft.category = id;
  draft.boxes = boxesFor(id);
  drawMain();
}

function addCover(cover) {
  ui.draft.image.covers.push(cover);
  drawMain();
}

function setPicture(image) {
  ui.draft.image = image;
  ui.editCovers = false;
}

// Both of these wait for Wikipedia, and by the time it answers the host may have gone back, searched again or started the
// round. Every one of those changes ui.wiki, so if it isn't the same any more, the answer isn't wanted.
async function searchWikipedia(words) {
  const asked = ui.wiki = { words, searching: true };
  drawMain();
  let found;
  try {
    found = { results: await searchPages(words) };
  } catch {
    found = { error: "Couldn't reach Wikipedia. Check the internet connection." };
  }
  if (ui.wiki !== asked) return;
  ui.wiki = { words, ...found };
  drawMain();
}

async function openWikipediaPage(title) {
  const { words, results } = ui.wiki;
  const asked = ui.wiki = { words, results, reading: true };
  drawMain();
  const page = await readPage(title).catch(() => null);
  if (ui.wiki !== asked) return;
  ui.wiki = page ? { words, page } : { words, results }; // with a page open, the results make way for its picture
  if (!page) toast("Couldn't load that page from Wikipedia.");
  else if (page.image) setPicture(page.image);
  else toast("That page has no picture, but its summary is below to help with the true answer.");
  drawMain();
}

// ---------------------------------------------------------------- the host's clicks and typing

function openTV() {
  const opened = window.open(pageUrl("tv.html", game.room), "lieslagers-tv", "popup,width=1280,height=720");
  if (!opened) toast("Your browser blocked the TV window. Allow pop-ups for this page, then try again.");
}

function kickOut(pid) {
  if (!confirm(`Remove ${nameOf(pid)} from the game?`)) return;
  for (const [cid, owner] of phones) if (owner === pid) sendOff(cid, "The host took you out of the game.");
  removePlayer(pid);
  refresh(game.order); // everybody else may have moved up a place
}

function readOut(index) {
  readAnswer(index);
  refresh();
}

// A button that does one step of the game and takes everyone on to the next page. Some ask first.
const step = (play, question = "") => () => {
  if (question && !confirm(question)) return;
  play();
  turnPage();
};

// A button about one player, which changes what their phone shows.
const about = change => ({ pid }) => {
  change(pid);
  refresh([pid]);
};

// Every button on the host's page, by its data-act. Each is given the button's other data- settings.
const ACTIONS = {
  // any time
  "open-tv": openTV,
  remove: ({ pid }) => kickOut(pid),

  // before the game
  resume: () => begin(lastGame),
  fresh: () => begin(),
  "start-game": step(() => goTo("rules")),
  "back-lobby": step(() => goTo("lobby")),
  "lets-play": step(() => goTo("pick")),

  // the next prompt
  swap() { swapPrompt(); showDraft(dealtDraft()); },
  custom: () => showDraft(blankDraft()),
  "back-to-dealt": () => showDraft(dealtDraft()),
  "edit-covers"() { ui.editCovers = !ui.editCovers; drawMain(); },
  "cover-x"({ i }) { ui.draft.image.covers.splice(Number(i), 1); drawMain(); },
  "wiki-pick": ({ title }) => openWikipediaPage(title),
  "no-picture"() { setPicture(null); drawMain(); },
  "start-round": startDraft,

  // the round
  "mark-correct": about(toggleCorrect),
  "send-back-answer": about(sendBack),
  "cancel-round": step(cancelRound, "Cancel this round? Nobody scores, and you go back to picking a prompt."),
  "start-reading": step(startReading),
  "read-prev": () => readOut(game.round.readIndex - 1),
  "read-next": () => readOut(game.round.readIndex + 1),
  "read-restart": () => readOut(0),
  "start-voting": step(startVoting),
  skip: about(pid => setSkipped(pid, true)),
  unskip: about(pid => setSkipped(pid, false)),
  "confirm-votes": step(confirmVotes),
  "show-reveal": step(() => goTo("reveal")),

  // after the round
  "show-scores": step(() => goTo("scores")),
  "next-round": step(nextRound),
  "end-game": step(finishGame, "End the game early and show the final scores?"),
  finish: step(finishGame),
  "play-again": step(playAgain, "Start a new game with the same players? Everyone's score goes back to zero."),
};

let lastAct = null;
function onClick({ target, detail }) {
  const button = target.closest("[data-act]:enabled");
  if (!button) return;
  const { act } = button.dataset;
  if (detail > 1 && act !== lastAct) return; // the second click of a double-click, on a button that has only just appeared
  lastAct = act;
  ACTIONS[act](button.dataset);
}

// The form for the host's own prompt. What they type is kept in ui.draft, so it's still there if the page is redrawn.
function onInput({ target }) {
  const { field, sitout } = target.dataset;
  if (sitout) ui.draft.sitOut = Array.from(document.querySelectorAll("[data-sitout]:checked"), box => box.dataset.sitout);
  else if (target.matches("[data-box]")) ui.draft.answer = readBoxes($("#main"));
  else if (field === "category") chooseCategory(target.value);
  else if (field) ui.draft[field] = target.value;
}

// Wikimedia can take a picture down at any time. When the dealt prompt's picture won't load, deal another in its place.
function onPictureError({ target }) {
  if (!ui.draft?.deckId || !target.matches(".draft img")) return;
  ACTIONS.swap();
  toast("That picture wouldn't load, so here's a different prompt.");
}

// The only form on the page is the Wikipedia search.
function onSubmit(event) {
  event.preventDefault();
  const words = event.target.elements.q.value.trim();
  if (words) searchWikipedia(words);
}

start();
