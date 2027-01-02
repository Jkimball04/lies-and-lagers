// The deck of prompts: loading it, and dealing from it.

import { storage } from "./common.js";

// Ids of the prompts dealt on this laptop so far, in any game, so the same group doesn't get repeats next time.
const SEEN_KEY = "ll-seen";

// For prompts the host makes up about somebody in the room. There are none of these in the deck.
export const FRIENDS = { id: "friends", name: "Friends & Family", type: "text", question: "" };

const categories = new Map(); // id -> { id, name, type: "text" or "picture", question, boxes }
const prompts = new Map();    // id -> { id, category, prompt, answer, boxes, say, image, source }

export async function loadDeck() {
  const response = await fetch("deck/deck.json", { cache: "no-cache" });
  if (!response.ok) throw new Error(`The deck didn't load (${response.status})`);
  const deck = await response.json();
  for (const category of [...deck.categories, FRIENDS]) categories.set(category.id, category);
  for (const prompt of deck.prompts) prompts.set(prompt.id, prompt);
}

export const allCategories = () => [...categories.values()];
export const categoryById = id => categories.get(id);
export const promptById = id => prompts.get(id);
export const promptsLeft = used => prompts.size - used.filter(id => prompts.has(id)).length;

export function markSeen(id) {
  const seen = storage.get(SEEN_KEY, []);
  if (!seen.includes(id)) storage.set(SEEN_KEY, [...seen, id]);
}

const anyOf = list => list[Math.floor(Math.random() * list.length)];
const firstWithSome = (...lists) => lists.find(list => list.length) || [];

// Deals a prompt at random and returns its id, or null if every prompt has been used. It picks the category first, from
// those that haven't come up yet this game, and then a prompt in it. That way a category with hundreds of prompts comes
// up no more often than a small one.
export function deal(used, playedCats) {
  const usedIds = new Set(used);
  const seenIds = new Set(storage.get(SEEN_KEY, []));
  const unused = [...prompts.values()].filter(p => !usedIds.has(p.id));
  const pool = firstWithSome(unused.filter(p => !seenIds.has(p.id)), unused); // all seen before? Then repeats are fine
  if (!pool.length) return null;

  const inPool = [...new Set(pool.map(p => p.category))];
  const lastCat = playedCats[playedCats.length - 1];
  const category = anyOf(firstWithSome(
    inPool.filter(c => !playedCats.includes(c)),
    inPool.filter(c => c !== lastCat), // every category has come up, so just not the same one twice in a row
    inPool,
  ));
  return anyOf(pool.filter(p => p.category === category)).id;
}
