// A player's phone: join, type an answer, tap a number to vote. Each time something changes, the host sends a `view` (made
// by playerView in game.js) and this page shows it. Questions, pictures and other people's answers are never on the phones:
// those are for the TV and the host.

import { boxLimits, finishedAnswer, linesHTML, readBoxes } from "./answers.js";
import {
  cleanName, draw, esc, keepAwake, LIE_POINTS, listNames, logoHTML, MAX_NAME, netMode, oneTo, ordinal, pageUrl, param, plural,
  rulesHTML, session, storage, throttled, TRUTH_POINTS,
} from "./common.js";
import { clientNet } from "./net.js";

const NAME_KEY = "ll-name";
const pidKey = code => `ll-pid-${code}`; // their player id in that room, so they're still themselves if the page reloads

const cleanCode = text => String(text ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

const app = document.getElementById("app");
let room = cleanCode(param("room"));
let name = storage.get(NAME_KEY, "");
let pid = session.get(pidKey(room));
let net = null;    // the connection to the host, and how it's doing: see net.js
let status = "";
let view = null;   // what the host last said to show, once they're in the game
let typed = null;  // what they've typed on this phone this round, if anything, with a line for each box

// ---------------------------------------------------------------- joining

function joinPage(alert = "") {
  net?.close();
  net = null;
  view = null;
  draw(app, `<div class="join">${logoHTML("stack")}<p class="tagline">the game of believable lies</p>
    <form class="intake"><div class="head"><span>Suspect intake</span><span>Form LL-13</span></div>
      <label>Room code<input name="room" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${
        esc(room)}" required></label>
      <label>Your name<input name="name" maxlength="${MAX_NAME}" autocomplete="nickname" value="${esc(name)}" required></label>
      <button class="btn big">Join the lineup →</button></form>
    ${alert ? `<p class="alert">${esc(alert)}</p>` : ""}
    <p class="phnote">Hosting? Open <a href="${esc(pageUrl("host.html"))}">the host screen</a> on your laptop.</p></div>`);
}

function onJoin(event) {
  event.preventDefault();
  const { elements } = event.target;
  room = cleanCode(elements.room.value);
  name = cleanName(elements.name.value);
  if (room.length !== 4) return joinPage("Room codes are 4 letters. Check the TV.");
  if (!name) return joinPage("Type your name so everyone knows who's who.");
  storage.set(NAME_KEY, name);
  pid = session.get(pidKey(room));
  connect("Joining…");
}

function connect(title) {
  status = "";
  drawPage(`<p class="phbig">${title}</p><p class="muted">Looking for room ${room}.</p>
    <button class="btn ghost" id="back" type="button">◀ Change the code</button>`); // (hidden unless there's trouble)
  net = clientNet(room, netMode(), {
    onMessage,
    onOpen: () => net.send({ t: "hello", pid, name }),
    onStatus(now) {
      status = now;
      showTrouble();
    },
  });
}

function onMessage(message) {
  switch (message?.t) {
    case "ping":
      net.send({ t: "pong" });
      break;
    case "welcome":
      ({ pid, name } = message);
      session.set(pidKey(room), pid);
      keepAwake();
      break;
    case "view":
      showView(message.view);
      break;
    case "bye":
      session.del(pidKey(room));
      joinPage(message.reason);
      break;
  }
}

// ---------------------------------------------------------------- drawing

function showView(next) {
  const newPage = next.phase !== view?.phase;
  if (next.roundId !== view?.roundId) typed = null;
  view = next;

  const redrawn = drawPage(PAGES[view.phase]());
  if (answerBoxes().length) {
    if (redrawn) fillBoxes(typed ?? view.answer.text);
    if (readBoxes(app) !== view.answer.text) sendTyping(); // typed while the connection was down, so the host never got it
  }
  if (newPage) scrollTo(0, 0);
}

// Every page but the first has a name badge and their score at the top, and room for messages.
function drawPage(body) {
  const redrawn = draw(app, `<div class="banner" id="banner"></div>
    <div class="phtop">${logoHTML()}
      <div class="phme"><div class="hello"><span>HELLO</span><small>my name is</small><b>${esc(name)}</b></div>
        ${view ? `<div class="phpts">${plural(view.score, "pt")}</div>` : ""}</div></div>
    <div id="flash"></div>
    <div class="phbody">${body}</div>`);
  if (redrawn) showTrouble();
  return redrawn;
}

function showTrouble() {
  const banner = document.getElementById("banner");
  if (banner) banner.textContent = troubleText();
}

function troubleText() {
  switch (status) {
    case "no-library": return "This page didn't load properly. Check your internet connection, then reload it.";
    case "no-host": return `Can't find room ${room} right now. Is the host's screen open? Trying again…`;
    case "reconnecting": return "Reconnecting…";
    default: return "";
  }
}

let flashTimer = null;
function flash(text) {
  const box = document.getElementById("flash");
  box.innerHTML = `<p class="alert">${esc(text)}</p>`;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { box.innerHTML = ""; }, 3500);
}

// ---------------------------------------------------------------- the pages

const caseTab = () => `<div class="phcat"><span>Case</span><b>${esc(view.category)}</b></div>`;

function standing() {
  const place = view.tied ? `You're <b>tied for ${ordinal(view.place)}</b>` : `You're in <b>${ordinal(view.place)}</b> place`;
  return `<p class="phstand">${place} with <b>${view.score}</b> point${view.score === 1 ? "" : "s"}.</p>`;
}

// One for each `phase` that playerView can send.
const PAGES = {
  lobby: () => `<p class="phbig">You're in<br><em>the lineup.</em></p>
    <div class="placard"><span class="no">Suspect</span><b>${esc(name)}</b></div>
    <p class="muted">Keep an eye on the TV. The game starts when the host is ready.</p>`,

  rules: () => `<p class="phbig">How to play</p>${rulesHTML()}
    <p class="rules-total">${plural(view.total, "round")} · most points wins</p>`,

  between() {
    if (!view.round) return `<p class="phbig">Get ready!</p><p class="muted">Eyes on the TV.</p>`;
    const next = view.round < view.total ? `Round ${view.round + 1} of ${view.total}` : "Final scores";
    return `<p class="phbig">${next}<br><em>coming up</em></p><p class="muted">Eyes on the TV.</p>${standing()}`;
  },

  late: () => `<p class="phbig">You're in from<br>the next round</p>
    <p class="muted">This round started before you joined. Sit tight!</p>`,

  sitout: () => `${caseTab()}<p class="phbig">You're sitting<br>this one out</p>
    <p class="muted">No answering or voting this round. Enjoy the show.</p>`,

  writing() {
    const { text, submitted, sentBack, boxes } = view.answer;
    if (submitted) {
      return `${caseTab()}<p class="phbig">Locked in.</p><p class="muted">Now look innocent.</p>
        <div class="phsent">${linesHTML(finishedAnswer(text, boxes))}<span class="stamp">Submitted</span></div>`;
    }
    return `${caseTab()}${sentBack ? `<p class="alert">The host sent your answer back. Change it, then send it again.</p>` : ""}
      <p class="phbig">Make up an answer<br>that <em>sounds true</em></p><p class="muted">Listen to the host for the question.</p>
      ${answerBoxesHTML(boxes)}
      <button class="btn big" id="send" type="button">Submit your lie →</button>
      <p class="phnote">The host can see your answer as you type it.</p>`;
  },

  reading: () => `${caseTab()}<p class="phbig">Listen up.</p>
    <p class="muted">Remember the number of the one you think is true.</p>`,

  voting() {
    if (!view.canVote) {
      return `${caseTab()}<p class="phbig">Sit tight</p><p class="muted">You're not voting this round. Watch the TV for the reveal.</p>`;
    }
    const picked = view.vote.n;
    return `${caseTab()}<p class="phbig">${picked ? `You picked <em>${picked}</em>` : "Which one's<br>true?"}</p>
      <p class="muted">${picked ? "Changed your mind? Tap a different number before the host locks in the votes."
        : "Tap the number of the answer you think is true."}</p>
      <div class="numgrid">${oneTo(view.vote.count).map(numberButton).join("")}</div>`;
  },

  novotes: () => `${caseTab()}<p class="phbig">Eyes on<br>the TV.</p>
    <p class="muted">The votes are in. The reveal is coming up.</p>`,

  reveal() {
    const { points, wroteTrue, pickedTrue, fooledBy, fooled } = view.result;
    const lines = [
      wroteTrue && `You wrote the true answer! <b>+${TRUTH_POINTS}</b>`,
      pickedTrue && `You picked the true answer! <b>+${TRUTH_POINTS}</b>`,
      fooledBy && `You fell for ${esc(fooledBy)}'s answer.`,
      fooled.length && `You fooled ${esc(listNames(fooled))}! <b>+${fooled.length * LIE_POINTS}</b>`,
    ].filter(Boolean);
    return `${caseTab()}<div class="phdelta ${points ? "" : "zero"}">${points ? `+${points}` : 0}</div>
      <p class="label">Points this round</p>
      ${lines.length ? `<ul class="phlines">${lines.map(line => `<li>${line}</li>`).join("")}</ul>` : ""}${standing()}`;
  },

  scores: () => `<p class="phbig">Scores are<br>on the TV</p>${standing()}`,

  final: () => `<p class="phbig">Game over.</p>
    ${view.place === 1 && view.score ? `<span class="stamp">Most wanted</span><p class="muted">You won!</p>` : ""}${standing()}`,
};

// Somewhere to type an answer: one box or, for a picture, two with names.
function answerBoxesHTML(names) {
  const [first, second] = boxLimits(names);
  if (!names) {
    return `<textarea class="notepad" data-box maxlength="${first}" placeholder="Type your answer…" autocomplete="off"></textarea>`;
  }
  const capitals = names[1].endsWith("…") ? "none" : "sentences"; // (no capital to start with if it finishes a sentence)
  return `<div class="intake">
    <label>${esc(names[0])}<input data-box maxlength="${first}" autocomplete="off" enterkeyhint="next"></label>
    <label>${esc(names[1])}<textarea data-box maxlength="${second}" rows="3" autocomplete="off"
      autocapitalize="${capitals}"></textarea></label></div>`;
}

// One button for each answer the host read out. Their own is greyed out.
function numberButton(n) {
  const { n: picked, mine } = view.vote;
  const note = n === mine ? "yours" : n === picked ? "my pick" : "";
  return `<button class="numbtn ${n === picked ? "on" : ""}" type="button" data-n="${n}" ${n === mine ? "disabled" : ""}
    aria-label="${n === mine ? `Answer ${n} is yours` : `Vote for answer ${n}`}">${n}${note ? `<small>${note}</small>` : ""}</button>`;
}

// ---------------------------------------------------------------- typing and voting

const NOT_CONNECTED = "Not connected yet. Try again in a moment.";

const answerBoxes = () => [...app.querySelectorAll("[data-box]")];

// Puts an answer back in its boxes, a line in each.
function fillBoxes(text) {
  const lines = text.split("\n");
  const boxes = answerBoxes();
  boxes.forEach((box, i) => { box.value = i < boxes.length - 1 ? lines.shift() : lines.join(" "); });
}

// The host sees answers as they're typed.
const sendTyping = throttled(() => { if (typed !== null) net?.send({ t: "draft", text: typed }); }, 250);

function submitAnswer(button) {
  const boxes = answerBoxes();
  const empty = boxes.find(box => !box.value.trim());
  if (empty) {
    if (boxes.length > 1) flash("Fill in both boxes first.");
    return empty.focus();
  }
  if (!net.send({ t: "submit", text: readBoxes(app) })) return flash(NOT_CONNECTED);
  button.disabled = true; // until the host says it's arrived, or for a few seconds in case it never does
  setTimeout(() => { button.disabled = false; }, 5000);
}

function vote(button) {
  if (!net.send({ t: "vote", n: Number(button.dataset.n) })) return flash(NOT_CONNECTED);
  for (const other of app.querySelectorAll(".numbtn")) other.classList.toggle("on", other === button); // light it up straight away
}

app.addEventListener("submit", onJoin);
app.addEventListener("input", ({ target }) => {
  if (!target.matches("[data-box]")) return;
  typed = readBoxes(app);
  sendTyping();
});
app.addEventListener("keydown", event => { // the keyboard's "next" key goes from the first box to the second
  if (event.key !== "Enter" || !event.target.matches("input[data-box]")) return;
  event.preventDefault();
  answerBoxes()[1].focus();
});
app.addEventListener("click", ({ target }) => {
  const button = target.closest("button");
  if (button?.dataset.n) vote(button);
  else if (button?.id === "send") submitAnswer(button);
  else if (button?.id === "back") joinPage();
});

if (room && pid && name) connect("Rejoining…");
else joinPage();
