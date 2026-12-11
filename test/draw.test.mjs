import { test } from "node:test";
import assert from "node:assert/strict";
import { draw, parseNames, parseExclusions, encodeTicket, decodeTicket } from "../js/draw.js";

const team = ["Amina", "Brian", "Chen", "Dalia", "Eli", "Fatuma", "Gus"];

test("everyone gives once, receives once, never to themselves", () => {
  for (let run = 0; run < 500; run++) {
    const pairs = draw(team);
    assert.equal(pairs.length, team.length);
    assert.deepEqual(pairs.map((p) => p.giver).sort(), [...team].sort());
    assert.deepEqual(pairs.map((p) => p.receiver).sort(), [...team].sort());
    for (const { giver, receiver } of pairs) assert.notEqual(giver, receiver);
  }
});

test("works with just two people", () => {
  const pairs = draw(["A", "B"]);
  assert.deepEqual(pairs, [
    { giver: "A", receiver: "B" },
    { giver: "B", receiver: "A" },
  ]);
});

test("rejects fewer than two people", () => {
  assert.throws(() => draw(["Solo"]), /at least 2/);
});

test("respects exclusion groups", () => {
  const exclusions = [["Amina", "Brian"], ["Chen", "Dalia", "Eli"]];
  for (let run = 0; run < 500; run++) {
    for (const { giver, receiver } of draw(team, exclusions)) {
      for (const group of exclusions) {
        assert.ok(!(group.includes(giver) && group.includes(receiver)), `${giver} -> ${receiver}`);
      }
    }
  }
});

test("impossible exclusions fail clearly", () => {
  assert.throws(() => draw(["A", "B", "C"], [["A", "B", "C"]]), /excluded from everyone/);
  assert.throws(() => draw(["A", "B", "C"], [["A", "B"]], { maxAttempts: 1000 }), /Couldn't find/);
});

test("draws are random (all derangements of 4 appear)", () => {
  const seen = new Set();
  for (let run = 0; run < 2000; run++) {
    seen.add(draw(["A", "B", "C", "D"]).map((p) => p.receiver).join(""));
  }
  assert.equal(seen.size, 9); // there are exactly 9 derangements of 4 items
});

test("parseNames trims, skips blanks, catches duplicates", () => {
  assert.deepEqual(parseNames("  Amina \n\nBrian\r\n"), ["Amina", "Brian"]);
  assert.throws(() => parseNames("Amina\namina"), /more than once/);
});

test("parseExclusions matches names case-insensitively", () => {
  assert.deepEqual(parseExclusions("amina, BRIAN\n", team), [["Amina", "Brian"]]);
  assert.throws(() => parseExclusions("Amina, Zed", team), /isn't in the participant list/);
  assert.throws(() => parseExclusions("Amina", team), /at least two/);
});

test("tickets round-trip and hide names from a casual glance", () => {
  const ticket = { giver: "Zoë", receiver: "Wanjiku 🎄", event: "Office party", budget: "KES 1,500" };
  const token = encodeTicket(ticket);
  assert.ok(!token.includes("Wanjiku"));
  assert.deepEqual(decodeTicket(token), { v: 1, ...ticket });
  assert.equal(decodeTicket("not-a-ticket"), null);
});
