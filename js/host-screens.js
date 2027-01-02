// What the host sees: the header, the list of players, and one function for each page of the game. They only read the
// game and return HTML. host.js puts it on the page and does what the buttons (data-act) say.
//
// `ui` is what's open on the host's page but isn't part of the game: see host.js.

import { finishedAnswer, linesHTML } from "./answers.js";
import {
  esc, joinUrl, listNames, logoHTML, markerHTML, pictureHTML, plural, qrSVG, rulesHTML, TRUTH_POINTS,
} from "./common.js";
import { allCategories, promptsLeft } from "./deck.js";
import {
  allAnswered, categoryName, everyone, game, hasAnswered, hasVoted, isLastRound, nameOf, nonVoters, pickersOf, roundIsOn,
  roundPoints, standings, unpickedFakes, voters, winners,
} from "./game.js";

const STEPS = {
  lobby: "Lobby", rules: "How to play", pick: "Next prompt", writing: "Writing", reading: "Reading", voting: "Voting",
  novotes: "No votes", reveal: "Reveal", scores: "Scores",
};

const NET_LABELS = {
  starting: "Starting…",
  online: "Ready for players",
  reconnecting: "Reconnecting…",
  "waiting-for-code": "Getting the room ready…",
  "no-library": "Can't connect. Reload this page.",
};

// ---------------------------------------------------------------- around the edge

export function headerHTML(ui) {
  const step = game.phase === "final" ? "scores" : game.phase;
  return `${logoHTML()}
    <div class="steps">${Object.entries(STEPS).map(([phase, label]) =>
      `<span class="${phase === step ? "on" : ""}">${label}</span>`).join("")}</div>
    <div class="roundlbl">${roundLabel()}</div>
    <div class="roomcode">Room <b>${game.room}</b></div>
    <div class="netstat ${ui.netStatus}">${NET_LABELS[ui.netStatus]}${game.mode === "local" ? " · test mode" : ""}</div>
    <button class="btn small ghost" data-act="open-tv">Open TV screen</button>`;
}

function roundLabel() {
  if (["lobby", "rules"].includes(game.phase)) return plural(game.rounds, "round");
  return `Round <b>${game.phase === "pick" ? game.roundNo + 1 : game.roundNo}</b> of ${game.rounds}`;
}

export function sideHTML() {
  const rows = everyone().map(({ pid, name, score, connected }) => {
    const remove = `<button class="x" data-act="remove" data-pid="${pid}" title="Remove ${esc(name)}">×</button>`;
    return `<li class="${connected ? "" : "off"}" title="${connected ? "Connected" : "Not connected"}"><span class="dot"></span>
      <span class="nm">${esc(name)}</span><span class="sc">${score}</span>
      ${roundIsOn() ? "" : remove}</li>`;
  }).join("");
  const url = joinUrl(game.room);
  return `<h3>Players (${game.order.length})</h3>
    <ul class="players">${rows || `<li class="empty">Nobody yet</li>`}</ul>
    <div class="joininfo"><div class="qr">${qrSVG(url)}</div>
    <div>Players join at<br><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a></div></div>`;
}

export function resumeHTML(saved) {
  const names = saved.order.map(pid => saved.players[pid].name);
  return `<section class="resume panel"><h2>Pick up where you left off?</h2>
    <p>Game <b>${esc(saved.room)}</b>${saved.roundNo ? `, round ${saved.roundNo}` : ""}${
      names.length ? `, with ${esc(listNames(names))}` : ""}.</p>
    <div class="actions"><button class="btn ghost" data-act="fresh">Start a new game</button>
    <button class="btn big" data-act="resume">Resume this game</button></div></section>`;
}

// ---------------------------------------------------------------- pieces used on several pages

// How to say tricky words in the question or the true answer. Only the host sees this.
function sayHTML(say) {
  if (!say.length) return "";
  return `<div class="sayit"><p class="label">How to say it <span>· capitals = say it louder</span></p>
    ${say.map(([word, how]) => `<p><b>${esc(word)}</b><span>${esc(how)}</span></p>`).join("")}</div>`;
}

// The question (and picture) at the top of the reading, voting and "nobody fell for" pages.
function questionBar() {
  const { category, question, say, image } = game.round.prompt;
  return `<div class="panel qbar"><div><p class="label">${esc(categoryName(category))} · the question</p>
    <p class="read">${esc(question)}</p>${sayHTML(say)}</div>
    ${image ? pictureHTML(image, { cls: "thumb" }) : ""}</div>`;
}

// The true answer, in its TOP SECRET folder.
const trueAnswerHTML = ({ answer, boxes }) => `<p class="answer">${linesHTML(finishedAnswer(answer, boxes))}</p>`;

// An answer's number, what it says, and who wrote it (or that it's the true one).
const answerHTML = ({ n, text, isTrue, author }, truth = "★ TRUE") => `${markerHTML(n)}<span class="txt">${linesHTML(text)}</span>
  <span class="who">${isTrue ? `<b class="true">${truth}</b>` : esc(nameOf(author))}</span>`;

const pickerTags = answer => pickersOf(answer)
  .map(pid => `<span class="vname ${answer.isTrue ? "good" : ""}">${esc(nameOf(pid))}</span>`).join("");

const scoreboard = () => `<ol class="board">${standings().map(({ place, name, score }) =>
  `<li class="${place === 1 && score ? "top" : ""}"><span>${place}. ${esc(name)}</span><b>${score}</b></li>`).join("")}</ol>`;

// ---------------------------------------------------------------- before the game

function lobby() {
  const count = game.order.length;
  return `<section class="lobby"><h2>Get everyone in</h2>
    <ol class="steps-list">
      <li><b>Open the TV screen</b> (button above), drag that window onto the TV and make it full screen.</li>
      <li><b>Players scan the QR code</b> on the TV, or open the link, then type their name.</li>
      <li>When everyone's in, <b>start the game</b>. The TV explains how to play first, and people can still join between rounds.</li>
    </ol>
    <div class="actions"><span class="muted">${count ? `${plural(count, "player")} in` : "Waiting for players…"} · ${
      plural(game.rounds, "round")}</span>
      <button class="btn ghost" data-act="open-tv">Open TV screen</button>
      <button class="btn big" data-act="start-game" ${count ? "" : "disabled"}>Start the game →</button></div>
    ${game.mode === "local" ? `<p class="small muted">Test mode: players have to be tabs in this same browser.</p>` : ""}</section>`;
}

// The same five steps the TV and phones show, so the host can talk everyone through them.
function rules() {
  return `<section class="rules"><h2>How to play <span class="muted small">(showing on the TV now)</span></h2>
    <p class="muted">Talk everyone through the steps on the TV. Their phones show them too.</p>
    ${rulesHTML()}
    <p class="rules-total">${plural(game.rounds, "round")}. Most points wins.</p>
    <div class="panel"><p class="label">Also worth saying</p>
      <ul class="tips">
        <li>Picture questions have two boxes to fill in, like a saint's name <i>and</i> what they're the patron saint of.</li>
        <li>Spelling doesn't matter. Answers never go up on the screen before the vote, and you read them all out in your own words.</li>
        <li>Anyone who writes the real answer gets ${plural(TRUTH_POINTS, "point")} and skips the vote.
          You mark it correct while they're writing.</li>
        <li>Phones only show the answer box and, for voting, the answer numbers. Everything else is on the TV.</li>
      </ul></div>
    <div class="actions"><button class="btn ghost" data-act="back-lobby">◀ Back to the lobby</button>
      <button class="btn big" data-act="lets-play">Let's play →</button></div></section>`;
}

// ---------------------------------------------------------------- choosing the next prompt

function pick(ui) {
  const title = `<h2>Round ${game.roundNo + 1} of ${game.rounds}</h2>`;
  if (!ui.draft) {
    return `<section class="pick">${title}<div class="draft"><div class="panel"><p class="read">That's every prompt in the deck!</p>
      <p class="muted">Make your own to keep playing.</p>
      <div class="actions"><button class="btn big" data-act="custom">✎ Make your own</button></div></div></div></section>`;
  }
  if (!ui.draft.deckId) return `<section class="pick">${title}<div class="draft">${ownPrompt(ui)}</div></section>`;
  const left = promptsLeft(game.used).toLocaleString("en-US");
  return `<section class="pick">${title}
    <p class="muted pick-note">Dealt at random (${left} prompts left in the deck).
      Seen it before, or does someone already know the answer? Swap it.</p>
    <div class="draft">${dealtPrompt(ui)}</div></section>`;
}

const startButton = () => `<button class="btn big" data-act="start-round">Start round ${game.roundNo + 1} →</button>`;

function pictureEditor({ draft, editCovers }) {
  const count = draft.image.covers.length;
  const hint = editCovers ? "Drag across the picture to cover a name or title. Tap × to remove one."
    : count ? `${plural(count, "cover")}: they stay on until the reveal.` : "";
  return `${pictureHTML(draft.image, { editing: editCovers, cls: "big" })}
    <div class="cover-tools"><button class="btn tiny ghost" data-act="edit-covers">${
      editCovers ? "Done covering" : "Cover something up"}</button>
    <span class="small muted">${hint}</span></div>`;
}

function dealtPrompt(ui) {
  const { category, image, question, say, source } = ui.draft;
  return `<div class="panel"><p class="label">${esc(categoryName(category))}</p>
    ${image ? pictureEditor(ui) : ""}
    <p class="label">Read this out</p><p class="read">${esc(question)}</p>
    ${sayHTML(say)}
    <p class="label">True answer</p>${trueAnswerHTML(ui.draft)}
    <p class="small muted">Source: <a href="${esc(source.url)}" target="_blank" rel="noopener">${esc(source.title)}</a></p>
    <div class="actions"><button class="btn ghost" data-act="swap">↻ Swap it</button>
      <button class="btn small ghost" data-act="custom">✎ Make your own</button>
      ${startButton()}</div></div>`;
}

function ownPrompt(ui) {
  const { category, image, question, display, sitOut } = ui.draft;
  const options = allCategories().map(({ id, name }) =>
    `<option value="${id}" ${id === category ? "selected" : ""}>${esc(name)}</option>`).join("");
  const players = everyone().map(({ pid, name }) => `<label class="inline"><input type="checkbox" data-sitout="${pid}" ${
    sitOut.includes(pid) ? "checked" : ""}> ${esc(name)}</label>`).join("");
  return `<div class="panel custom"><h3>Make your own prompt</h3>
    <label>Category<select data-field="category">${options}</select></label>
    ${wikipediaSearch(ui.wiki)}
    ${image ? `${pictureEditor(ui)}<button class="btn tiny ghost" data-act="no-picture">Don't use a picture</button>` : ""}
    <label>Question to read out<textarea data-field="question" rows="2" placeholder="e.g. What does “snollygoster” mean?">${
      esc(question)}</textarea></label>
    ${image ? "" : `<label>What the TV shows <span class="muted">(leave blank to show the question)</span><textarea data-field="display" rows="2">${
      esc(display)}</textarea></label>`}
    ${trueAnswerBoxes(ui.draft)}
    ${players ? `<p class="label" style="margin-top:1em">Sitting this round out <span class="muted">(like the person it's about)</span></p>
      <div class="sitout">${players}</div>` : ""}
    <div class="actions"><button class="btn ghost" data-act="back-to-dealt">◀ Use the dealt prompt</button>
      ${startButton()}</div></div>`;
}

// The host gets the same boxes as the players.
function trueAnswerBoxes({ answer, boxes }) {
  if (!boxes) {
    return `<label>True answer<textarea data-box rows="2" placeholder="Short and plain, the way a player would write it">${
      esc(answer)}</textarea></label>`;
  }
  const [first, second = ""] = answer.split("\n");
  return `<label>True answer: ${esc(boxes[0])}<input data-box value="${esc(first)}"></label>
    <label>${esc(boxes[1])} <span class="muted">(leave this blank to give players just one box)</span><textarea data-box rows="2">${
      esc(second)}</textarea></label>`;
}

function wikipediaSearch({ words, searching, error, results, reading, page }) {
  let found = "";
  if (searching) found = `<p class="small muted">Searching…</p>`;
  else if (error) found = `<p class="small err">${esc(error)}</p>`;
  else if (results && !results.length) found = `<p class="small muted">Nothing found.</p>`;
  else if (results) {
    found = `<ul class="wikires">${results.map(({ title, snippet }) => `<li><button data-act="wiki-pick" data-title="${
      esc(title)}"><b>${esc(title)}</b><br><span class="small muted">${esc(snippet)}</span></button></li>`).join("")}</ul>`;
  }
  return `<form><label for="wq">Find a picture or facts on Wikipedia <span class="muted">(optional)</span></label>
      <div class="row"><input id="wq" name="q" placeholder="e.g. Axolotl" value="${
        esc(words)}"><button class="btn small">Search</button></div></form>
    ${found}
    ${reading ? `<p class="small muted">Loading the page…</p>` : ""}
    ${page ? `<details><summary class="small">What Wikipedia says about ${esc(page.title)}</summary><p class="extract">${
      esc(page.extract)}</p></details>` : ""}`;
}

// ---------------------------------------------------------------- the round

function writing() {
  const { prompt, sitOut, inRound } = game.round;
  return `<section class="writing">
    <div class="panel readout"><div>
      <p class="label">${esc(categoryName(prompt.category))} · read this out</p><p class="read big">${esc(prompt.question)}</p>
      ${sayHTML(prompt.say)}
      <p class="label">True answer <span class="muted">(keep it to yourself)</span></p>${trueAnswerHTML(prompt)}
      ${sitOut.length ? `<p class="small muted">Sitting out: ${esc(listNames(sitOut.map(nameOf)))}</p>` : ""}</div>
      ${prompt.image ? pictureHTML(prompt.image, { cls: "thumb" }) : ""}</div>
    <div class="cards">${inRound.map(writingCard).join("")}</div>
    <div class="actions"><span class="muted">${inRound.filter(hasAnswered).length} of ${inRound.length} answers sent</span>
      <button class="btn small ghost" data-act="cancel-round">Cancel round</button>
      <button class="btn big" data-act="start-reading">Start reading the answers →</button></div>
    ${allAnswered() ? ""
      : `<p class="small muted right">Anyone who hasn't sent yet will be stuck with whatever they've typed so far.</p>`}</section>`;
}

function writingCard(pid) {
  const { submitted, correct } = game.round.entries[pid];
  const name = esc(nameOf(pid));
  return `<div class="card wcard ${correct ? "correct" : ""}" data-pid="${pid}">
    <div class="wtop"><b>${name}</b>${writingTag(pid)}</div>
    <p class="draft-text">${typedHTML(pid)}</p>
    <div class="wbtns"><button class="btn tiny ${correct ? "" : "ghost"}" data-act="mark-correct" data-pid="${pid}">${
      correct ? "Undo “correct”" : "Mark as correct"}</button>
      ${submitted && !correct ? `<button class="btn tiny ghost" data-act="send-back-answer" data-pid="${
        pid}" aria-label="Send back ${name}'s answer">↩ Send back</button>` : ""}</div></div>`;
}

// What they've typed so far, set out the way it'll be read.
export const typedHTML = pid => linesHTML(finishedAnswer(game.round.entries[pid].text, game.round.prompt.boxes));

export function writingTag(pid) {
  const { text, submitted, sentBack, correct } = game.round.entries[pid];
  if (correct) return `<span class="tag good">Marked correct · won't be read out</span>`;
  if (submitted) return `<span class="tag ok">✓ Sent</span>`;
  if (sentBack) return `<span class="tag warn">Sent back</span>`;
  if (text.trim()) return `<span class="tag">typing…</span>`;
  return `<span class="tag">${game.players[pid].connected ? "nothing yet" : "not connected"}</span>`;
}

function reading() {
  const { list, readIndex } = game.round;
  const rows = list.map((answer, i) => `<li class="ans ${i === readIndex ? "now" : ""} ${i < readIndex ? "done" : ""}">
    ${answerHTML(answer, "★ TRUE ANSWER")}</li>`).join("");
  const next = readIndex < list.length - 1 ? `<button class="btn big" data-act="read-next">Next answer ▶</button>`
    : `<button class="btn ghost" data-act="read-restart">Read them all again</button>
      <button class="btn big" data-act="start-voting">Start voting →</button>`;
  return `<section class="reading">${questionBar()}<h2>Read these out, in order</h2>
    <p class="muted">Say the number, then the answer. Word them so they all sound alike. The TV lights up each number as you go.</p>
    <ol class="answers">${rows}</ol>
    <div class="actions"><button class="btn ghost" data-act="read-prev" ${readIndex ? "" : "disabled"}>◀ Back</button>
      ${next}</div></section>`;
}

// Players vote by tapping an answer's number on their phone. Their name shows up under that answer as it comes in.
function voting() {
  const { list, votes } = game.round;
  const answers = list.map(answer => `<div class="vans ${answer.isTrue ? "is-true" : ""}">
    <div class="vhead">${answerHTML(answer)}</div>
    <div class="placed">${pickerTags(answer) || `<span class="small muted">No votes yet</span>`}</div></div>`).join("");
  const waiting = voters().filter(pid => !hasVoted(pid));
  const skipped = voters().filter(pid => votes[pid].skipped);
  const done = voters().length - waiting.length;
  const row = (pid, act, label, title = "") => `<li><span>${esc(nameOf(pid))}</span>
    <button class="btn tiny ghost" data-act="${act}" data-pid="${pid}"${title}>${label}</button></li>`;
  return `<section class="voting">${questionBar()}
    <div class="vcols">
    <div><h2>The votes</h2>
      <p class="muted">Players tap a number on their phone, and their name shows up under that answer.
        They can change their vote until you confirm.</p>${answers}</div>
    <aside class="tray"><h3>Still voting</h3>
      ${waiting.length ? `<ul class="still">${waiting.map(pid =>
        row(pid, "skip", "Skip", ` title="Leave ${esc(nameOf(pid))} out of this vote"`)).join("")}</ul>`
        : `<p class="small muted">Everyone's voted.</p>`}
      ${skipped.length ? `<h3>Skipped</h3><ul class="still">${skipped.map(pid => row(pid, "unskip", "Undo")).join("")}</ul>` : ""}
      ${nonVoters().length ? `<p class="small muted">Not voting (wrote the true answer): ${
        esc(listNames(nonVoters().map(nameOf)))}</p>` : ""}
    </aside></div>
    <div class="actions"><span class="muted">${done} of ${voters().length} votes in</span>
      <button class="btn big" data-act="confirm-votes" ${waiting.length ? "disabled" : ""}>Confirm votes ✓</button></div></section>`;
}

function novotes() {
  const rows = unpickedFakes().map(({ n, text, author }) => `<li class="ans">${markerHTML(n)}<span class="txt">${linesHTML(text)}</span>
    <span class="who"><b class="vname">${esc(nameOf(author))}</b></span></li>`).join("");
  return `<section class="novotes">${questionBar()}<h2>Nobody fell for… <span class="muted small">(showing on the TV)</span></h2>
    ${rows ? `<p class="muted">Read out whose answers these were. Nobody voted for them, so they score nothing for their fakes this round.</p>
      <ol class="answers">${rows}</ol>` : `<p class="read big">Every fake fooled somebody!</p>`}
    <div class="actions"><button class="btn big" data-act="show-reveal">Reveal the answers →</button></div></section>`;
}

function reveal() {
  const rows = game.round.list.map(answer => {
    const tags = pickerTags(answer);
    const label = answer.isTrue ? (tags ? "Found by" : "Nobody found it") : (tags ? "Fooled" : "Fooled nobody");
    return `<li class="ans ${answer.isTrue ? "is-true" : ""}">${answerHTML(answer)}
      <span class="picks"><span class="lbl">${label}</span>${tags}</span></li>`;
  }).join("");
  const points = roundPoints().map(({ name, n }) => `<li>${esc(name)} <b>+${n}</b></li>`).join("");
  return `<section class="reveal"><h2>Round ${game.roundNo} results <span class="muted small">(showing on the TV)</span></h2>
    <ol class="answers">${rows}</ol>
    <h3>Points this round</h3><ul class="pts">${points || `<li class="muted">Nobody scored this round</li>`}</ul>
    <div class="actions">${isLastRound() ? `<span class="muted">That was the last round!</span>
      <button class="btn big" data-act="finish">See the final scores →</button>`
      : `<button class="btn ghost" data-act="show-scores">Show the scoreboard on the TV</button>
      <button class="btn big" data-act="next-round">Next round →</button>`}</div></section>`;
}

// ---------------------------------------------------------------- scores and the end

function scores() {
  return `<section><h2>Scores after round ${game.roundNo} of ${game.rounds}</h2>${scoreboard()}
    <div class="actions"><button class="btn ghost" data-act="end-game">End the game early</button>
      <button class="btn big" data-act="next-round">Next round →</button></div></section>`;
}

function final() {
  const names = winners();
  const result = !names.length ? "" : names.length === 1 ? `: ${names[0]} wins!` : `: ${listNames(names)} tie!`;
  return `<section><h2>Game over${esc(result)}</h2>${scoreboard()}
    <div class="actions"><button class="btn big" data-act="play-again">Play again with the same people</button></div></section>`;
}

export const PAGES = { lobby, rules, pick, writing, reading, voting, novotes, reveal, scores, final };
