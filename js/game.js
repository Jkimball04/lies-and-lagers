// The game itself: who's playing, the rounds, the rules and the points. Nothing in here touches the page or the phones;
// host.js does that.

import { finishedAnswer } from "./answers.js";
import { joinUrl, LIE_POINTS, MAX_ANSWER, randomText, TRUTH_POINTS, uid } from "./common.js";
import { categoryById, deal, markSeen, promptById } from "./deck.js";

const FORMAT = 2;                              // goes up when the saved game below changes shape, so old ones aren't loaded
const RESUME_WITHIN = 12 * 60 * 60 * 1000;     // a saved game is offered again for 12 hours
const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";   // no vowels, so a room code never spells a word

export const MAX_PLAYERS = 16;

// The whole game is one plain object, so it can be saved and picked up again:
//
//   phase       which page everyone's on: "lobby", "rules", then for each round "pick", "writing", "reading", "voting",
//               "novotes", "reveal" and maybe "scores", and at the end "final"
//   players     player id (pid) -> { pid, name, score, connected, lastSeen }. Anyone the host removes stays in here,
//               because the round they were in may still need their name
//   order       the pids of everyone in the game, in the order they joined
//   roundNo     how many rounds have been started, out of `rounds`
//   next        id of the prompt dealt for the next round
//   used        ids of prompts played or swapped away this game
//   playedCats  the category of each round so far
//   round       null between rounds, otherwise:
//     id          a phone that's been asleep can tell from this that it's not the round it was typing for
//     prompt      { deckId, category, question, display, image, answer, say, boxes }, where boxes is what the two answer
//                 boxes are called, or null if there's only one
//     sitOut      pids sitting this one out;  inRound: everyone else who was here when it started
//     entries     pid -> { text, submitted, sentBack, correct }, what each player has written, with a line for each box
//     list        the answers as the host reads them out: [{ n, author, text, isTrue }], shuffled and numbered from 1
//     readIndex   which one is being read out
//     votes       pid -> { n, skipped }, where n is the number of the answer they picked
//     points      pid -> points won this round
export let game = null;

export function newGame(mode, rounds) {
  game = {
    v: FORMAT, mode, room: randomText(CODE_LETTERS, 4), phase: "lobby", players: {}, order: [],
    rounds, roundNo: 0, round: null, next: null, used: [], playedCats: [], updated: Date.now(),
  };
}

export const canResume = (saved, mode) => saved?.v === FORMAT && saved.mode === mode && saved.phase !== "final"
  && Date.now() - saved.updated < RESUME_WITHIN;

export function resumeGame(saved) {
  game = saved;
  for (const player of Object.values(game.players)) player.connected = false; // until their phones say hello again
}

// ---------------------------------------------------------------- players and scores

export const everyone = () => game.order.map(pid => game.players[pid]);
export const nameOf = pid => game.players[pid].name;

// These two return nothing if there's nobody like that in the game.
export const playerById = pid => everyone().find(p => p.pid === pid);
export const playerNamed = name => everyone().find(p => p.name.toLowerCase() === name.toLowerCase());

export function addPlayer(name) {
  const pid = `p${uid(8)}`;
  game.order.push(pid);
  return (game.players[pid] = { pid, name, score: 0, connected: false, lastSeen: 0 });
}

export function removePlayer(pid) {
  game.order = game.order.filter(x => x !== pid);
}

// Everyone, best score first: [{ pid, name, score, place }]. Players who are level share a place.
export function standings() {
  const sorted = everyone().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return sorted.map(({ pid, name, score }) => ({ pid, name, score, place: 1 + sorted.findIndex(p => p.score === score) }));
}

// Whoever has the most points: more than one name if it's a tie, and nobody if nobody scored.
export const winners = () => standings().filter(s => s.place === 1 && s.score > 0).map(s => s.name);

// ---------------------------------------------------------------- facts about the round

export const isLastRound = () => game.roundNo >= game.rounds;
export const roundIsOn = () => ["writing", "reading", "voting"].includes(game.phase);
export const categoryName = id => categoryById(id)?.name ?? "Custom";

const isIn = entry => entry.submitted || entry.correct;
export const hasAnswered = pid => isIn(game.round.entries[pid]);
export const allAnswered = () => game.round.inRound.every(hasAnswered);

// Anyone who wrote the true answer has their points already, so they don't vote.
export const voters = () => game.round.inRound.filter(pid => !game.round.entries[pid].correct);
export const nonVoters = () => game.round.inRound.filter(pid => game.round.entries[pid].correct);
export const hasVoted = pid => game.round.votes[pid].skipped || game.round.votes[pid].n !== null;

// Who picked this answer, and which answer did somebody pick?
export const pickersOf = answer => voters().filter(pid => game.round.votes[pid].n === answer.n);
const pickOf = pid => game.round.list.find(a => a.n === game.round.votes[pid]?.n);

// Fakes that nobody picked. The true answer is never one of them, so showing these gives nothing away.
export const unpickedFakes = () => game.round.list.filter(a => !a.isTrue && !pickersOf(a).length);

// This round's points, biggest first: [{ name, n }]
export const roundPoints = () => Object.entries(game.round.points)
  .sort((a, b) => b[1] - a[1])
  .map(([pid, n]) => ({ name: nameOf(pid), n }));

// ---------------------------------------------------------------- the game, step by step

export function goTo(phase) {
  game.phase = phase;
}

// The prompt for the next round. It stays the same until it's played or swapped, even if the page reloads.
export function dealtPrompt() {
  if (!promptById(game.next)) game.next = deal(game.used, game.playedCats);
  return promptById(game.next);
}

// Put a prompt aside for good: it won't be dealt again this game, or in later ones until everything's been seen.
function useUp(promptId) {
  if (!game.used.includes(promptId)) game.used.push(promptId);
  markSeen(promptId);
  if (promptId === game.next) game.next = null;
}

export function swapPrompt() {
  if (game.next) useUp(game.next);
}

export function startRound(prompt, sitOut) {
  if (prompt.deckId) useUp(prompt.deckId);
  const inRound = game.order.filter(pid => !sitOut.includes(pid));
  const entries = Object.fromEntries(inRound.map(pid =>
    [pid, { text: "", submitted: false, sentBack: false, correct: false }]));
  game.round = { id: uid(4), prompt, sitOut, inRound, entries, list: [], readIndex: 0, votes: {}, points: {} };
  game.playedCats.push(prompt.category);
  game.roundNo += 1;
  goTo("writing");
}

// Back to before the round. Its prompt is dealt again, for the host to start again or swap.
export function cancelRound() {
  const { deckId } = game.round.prompt;
  if (deckId) {
    game.used = game.used.filter(id => id !== deckId);
    game.next = deckId;
  }
  game.playedCats.pop();
  game.roundNo -= 1;
  game.round = null;
  goTo("pick");
}

// What a player has typed so far or, if it's final, their finished answer. Returns false if it's not wanted right now.
export function writeAnswer(pid, text, isFinal) {
  const entry = game.phase === "writing" && game.round.entries[pid];
  if (!entry || entry.submitted) return false;
  entry.text = String(text ?? "").slice(0, MAX_ANSWER + 1); // (1 more, for the line break between two boxes)
  if (isFinal && entry.text.trim()) Object.assign(entry, { submitted: true, sentBack: false });
  return true;
}

// Reopen somebody's answer box, with their answer still in it, so they can change it and send it again.
export function sendBack(pid) {
  Object.assign(game.round.entries[pid], { submitted: false, sentBack: true });
}

// The host decides whether what somebody wrote is the true answer.
export function toggleCorrect(pid) {
  const entry = game.round.entries[pid];
  entry.correct = !entry.correct;
}

export function startReading() {
  const { round } = game;
  const { answer, boxes } = round.prompt;
  const answers = voters()
    .map(pid => ({ author: pid, text: finishedAnswer(round.entries[pid].text, boxes), isTrue: false }))
    .filter(a => a.text);
  for (const a of answers) round.entries[a.author].submitted = true; // time's up: what's typed is their answer
  answers.push({ author: null, text: finishedAnswer(answer, boxes), isTrue: true });
  round.list = shuffle(answers).map((a, i) => ({ n: i + 1, ...a }));
  round.readIndex = 0;
  goTo("reading");
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function readAnswer(index) {
  game.round.readIndex = Math.max(0, Math.min(game.round.list.length - 1, index));
}

export function startVoting() {
  game.round.votes = Object.fromEntries(voters().map(pid => [pid, { n: null, skipped: false }]));
  goTo("voting");
}

// A vote is the number of an answer. Players can change theirs until the host confirms the votes.
export function castVote(pid, n) {
  const vote = game.phase === "voting" && game.round.votes[pid];
  const answer = game.round?.list.find(a => a.n === n);
  if (vote && !vote.skipped && answer && answer.author !== pid) vote.n = n;
}

// For anyone who can't vote, say because their phone died.
export function setSkipped(pid, skipped) {
  game.round.votes[pid] = { n: null, skipped };
}

export function confirmVotes() {
  const { round, players } = game;
  const give = (pid, points) => { round.points[pid] = (round.points[pid] || 0) + points; };
  for (const pid of nonVoters()) give(pid, TRUTH_POINTS); // they wrote the true answer
  for (const pid of voters()) {
    const pick = pickOf(pid);
    if (pick?.isTrue) give(pid, TRUTH_POINTS);
    else if (pick) give(pick.author, LIE_POINTS);
  }
  for (const [pid, points] of Object.entries(round.points)) players[pid].score += points;
  goTo("novotes");
}

export function nextRound() {
  game.round = null;
  goTo("pick");
}

export function finishGame() {
  game.round = null;
  goTo("final");
}

// Same people, back to zero. The prompts used so far are remembered, so there are no repeats tonight.
export function playAgain() {
  for (const player of everyone()) player.score = 0;
  Object.assign(game, { roundNo: 0, next: null, playedCats: [] });
  goTo("lobby");
}

// ---------------------------------------------------------------- what the phones and the TV are told

// Only what one player's phone may know. It never includes the question, the true answer or anybody else's answer.
export function playerView(pid) {
  const { phase, round } = game;
  const table = standings();
  const { score, place } = table.find(row => row.pid === pid);
  const tied = table.filter(row => row.place === place).length > 1;
  const view = { phase: phase === "pick" ? "between" : phase, round: game.roundNo, total: game.rounds, score, place, tied };
  if (!round) return view;

  view.roundId = round.id;
  view.category = categoryName(round.prompt.category);
  if (!round.inRound.includes(pid)) {
    if (roundIsOn()) view.phase = round.sitOut.includes(pid) ? "sitout" : "late";
    else if (phase !== "scores") view.phase = "between";
  } else if (phase === "writing") {
    const entry = round.entries[pid];
    view.answer = { text: entry.text, submitted: isIn(entry), sentBack: entry.sentBack, boxes: round.prompt.boxes ?? null };
  } else if (phase === "voting") {
    const vote = round.votes[pid];
    view.canVote = Boolean(vote) && !vote.skipped;
    if (view.canVote) {
      view.vote = { n: vote.n, count: round.list.length, mine: round.list.find(a => a.author === pid)?.n ?? null };
    }
  } else if (phase === "novotes") {
    view.score -= round.points[pid] || 0; // this round's points stay a surprise until the reveal
  } else if (phase === "reveal") {
    view.result = resultFor(pid);
  }
  return view;
}

function resultFor(pid) {
  const { list, points, entries } = game.round;
  const pick = pickOf(pid);
  const mine = list.find(a => a.author === pid);
  return {
    points: points[pid] || 0,
    wroteTrue: entries[pid].correct,
    pickedTrue: Boolean(pick?.isTrue),
    fooledBy: pick && !pick.isTrue ? nameOf(pick.author) : null,
    fooled: mine ? pickersOf(mine).map(nameOf) : [],
  };
}

// Only what everyone in the room may see. The answers aren't in here until the voting's over.
export function tvView() {
  const { phase, round } = game;
  const view = {
    phase, room: game.room, joinUrl: joinUrl(game.room), round: game.roundNo, total: game.rounds,
    players: everyone().map(({ name, connected }) => ({ name, connected })),
  };
  if (["pick", "scores", "final"].includes(phase)) {
    view.scores = standings().map(({ name, score, place }) => ({ name, score, place }));
  }
  if (phase === "final") view.winners = winners();
  if (!round || phase === "scores") return view;

  const { question, display, image, category } = round.prompt;
  const picture = image && { url: image.url, width: image.width, height: image.height };
  view.category = categoryName(category);
  view.prompt = { question, display, image: picture && { ...picture, covers: image.covers } };
  if (phase === "writing") {
    view.done = round.inRound.map(pid => ({ name: nameOf(pid), done: hasAnswered(pid) }));
  } else if (phase === "reading") {
    view.reading = { count: round.list.length, index: round.readIndex };
  } else if (phase === "voting") {
    view.choices = round.list.length;
    view.done = voters().map(pid => ({ name: nameOf(pid), done: hasVoted(pid) }));
  } else if (phase === "novotes") {
    view.flops = unpickedFakes().map(a => ({ n: a.n, text: a.text, author: nameOf(a.author) }));
  } else if (phase === "reveal") {
    view.reveal = {
      answers: round.list.map(a => ({ ...a, author: a.isTrue ? null : nameOf(a.author), pickers: pickersOf(a).map(nameOf) })),
      wroteTrue: nonVoters().map(nameOf),
      points: roundPoints(),
      // Who made the picture is only sent now, because it could give the answer away.
      image: picture && { ...picture, credit: image.credit, license: image.license },
    };
  }
  return view;
}
