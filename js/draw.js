// Core Secret Santa logic: drawing assignments and encoding per-person tickets.
// Pure functions, no DOM — shared by the browser app and the Node tests.

/** Cryptographically strong random integer in [0, max). */
function randomInt(max) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max; // avoid modulo bias
  let x;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % max;
}

function shuffle(list, rand = randomInt) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const key = (name) => name.trim().toLocaleLowerCase();

/** Turn raw textarea input into a clean list of names. Throws on duplicates. */
export function parseNames(text) {
  const names = text
    .split(/\r?\n/)
    .map((n) => n.trim())
    .filter(Boolean);
  const seen = new Set();
  for (const n of names) {
    if (seen.has(key(n))) throw new Error(`"${n}" is listed more than once.`);
    seen.add(key(n));
  }
  return names;
}

/**
 * Parse exclusion lines like "Alice, Bob" (these two won't draw each other).
 * Each line may list 2+ names, e.g. a team or household: "Ann, Ben, Cara".
 * Returns a list of groups (arrays of names). Unknown names throw.
 */
export function parseExclusions(text, names) {
  const known = new Map(names.map((n) => [key(n), n]));
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const group = line.split(/[,;]/).map((n) => n.trim()).filter(Boolean);
      if (group.length < 2) {
        throw new Error(`Exclusion "${line}" needs at least two names separated by commas.`);
      }
      return group.map((n) => {
        const match = known.get(key(n));
        if (!match) throw new Error(`Exclusion mentions "${n}", who isn't in the participant list.`);
        return match;
      });
    });
}

/**
 * Randomly assign each person someone else to give a gift to.
 * Every person gives exactly once and receives exactly once, nobody draws
 * themselves, and nobody draws someone they share an exclusion group with.
 *
 * Uses rejection sampling over random permutations, so every valid
 * assignment is equally likely.
 *
 * @returns {Array<{giver: string, receiver: string}>}
 */
export function draw(names, exclusions = [], { maxAttempts = 200000, rand = randomInt } = {}) {
  if (names.length < 2) throw new Error("You need at least 2 people for a Secret Santa.");

  const blocked = new Map(names.map((n) => [n, new Set([n])]));
  for (const group of exclusions) {
    for (const a of group) for (const b of group) blocked.get(a)?.add(b);
  }
  for (const n of names) {
    if (blocked.get(n).size >= names.length) {
      throw new Error(`"${n}" is excluded from everyone, so they can't be matched.`);
    }
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const receivers = shuffle(names, rand);
    if (names.every((giver, i) => !blocked.get(giver).has(receivers[i]))) {
      return names.map((giver, i) => ({ giver, receiver: receivers[i] }));
    }
  }
  throw new Error("Couldn't find a valid draw with these exclusions. Try removing some.");
}

// --- Tickets -----------------------------------------------------------------
// A ticket is the data behind one person's private link. It's lightly scrambled
// (XOR with a random key, then base64url) so that the organizer doesn't
// accidentally read who-got-whom just by glancing at a URL. It is NOT
// encryption: anyone determined can decode a link they have.

function toBase64Url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const KEY_LEN = 8;

export function encodeTicket(ticket) {
  const data = new TextEncoder().encode(JSON.stringify({ v: 1, ...ticket }));
  const k = crypto.getRandomValues(new Uint8Array(KEY_LEN));
  const out = new Uint8Array(KEY_LEN + data.length);
  out.set(k);
  data.forEach((b, i) => (out[KEY_LEN + i] = b ^ k[i % KEY_LEN]));
  return toBase64Url(out);
}

export function decodeTicket(token) {
  try {
    const raw = fromBase64Url(token);
    const k = raw.slice(0, KEY_LEN);
    const data = raw.slice(KEY_LEN).map((b, i) => b ^ k[i % KEY_LEN]);
    const ticket = JSON.parse(new TextDecoder().decode(data));
    if (ticket?.v !== 1 || typeof ticket.giver !== "string" || typeof ticket.receiver !== "string") {
      return null;
    }
    return ticket;
  } catch {
    return null;
  }
}
