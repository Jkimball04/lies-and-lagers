// Answers: what's typed in the boxes, and how it reads afterwards.
//
// Most questions have one box. A picture's has two ("What saint is this, and what are they the saint of?"), so its answers
// have two lines, one for each box: "St. Phanourios\nlost things". What the boxes are called comes with the question:
// ["Saint's name", "Patron saint of…"]. If the second one ends in "…" or ":", it's also how the second line starts.

import { esc, MAX_ANSWER } from "./common.js";

const MAX_FIRST = 45; // letters in the first of two boxes. The second has the rest of MAX_ANSWER

// How many letters fit in each box.
export const boxLimits = boxes => (boxes ? [MAX_FIRST, MAX_ANSWER - MAX_FIRST] : [MAX_ANSWER]);

const oneLine = text => text.replace(/\s+/g, " ").trim();
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const startsWith = (text, words) => text.toLowerCase().startsWith(`${words.toLowerCase()} `);

// Everything typed in the answer boxes on this part of a page, with a line for each box.
export const readBoxes = part =>
  Array.from(part.querySelectorAll("[data-box]"), box => box.value.replace(/\s*\n\s*/g, " ")).join("\n");

// An answer the way it's read out and shown. Every fake and the true answer go through here, so they're all set out the
// same way.
export function finishedAnswer(text, boxes) {
  if (!boxes) return oneLine(text);
  const [first, ...rest] = text.split("\n");
  const second = oneLine(rest.join(" ")).replace(/([^.])\.$/, "$1"); // (no full stop: the true ones don't have them)
  return [oneLine(first), second && secondLine(boxes[1], second)].filter(Boolean).join("\n");
}

function secondLine(label, typed) {
  if (label.endsWith(":")) return `${label} ${capital(typed)}`;
  return capital(label.endsWith("…") ? finishSentence(label.slice(0, -1), typed) : typed);
}

// "Patron saint of" + "lost things". People often type part of the label again, or put it their own way, so this makes
// sure it still reads properly.
function finishSentence(start, typed) {
  const words = start.split(" ");
  const bare = typed.replace(/^(?:(?:he|she|it|they)(?:['’]s|['’]re| is| was| are| were)? |the )*/i, "");
  const repeated = words.map((_, i) => words.slice(i).join(" ")).find(end => startsWith(bare, end));
  if (repeated) return `${start} ${bare.slice(repeated.length + 1)}`;                  // "he's the saint of lost things"
  if (startsWith(bare, words[0]) || /^(he|she|it|they)\b/i.test(typed)) return typed;  // "he finds your lost things"
  if (startsWith(typed, "to")) return `${start.replace(/ for$/, "")} ${typed}`;        // "Used for" + "to open beer"
  return `${start} ${typed}`;
}

// An answer on a page: the name big, with the second line smaller underneath.
export function linesHTML(text) {
  const [first, second] = text.split("\n");
  return second ? `<b class="line1">${esc(first)}</b><br><span class="line2">${esc(second)}</span>` : esc(first);
}
