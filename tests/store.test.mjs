import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RANDOM, fromDefaults, mergeDefaults, pool, pick, addTopic, updateTopic, deleteTopic, parseImport,
} from "../js/store.js";

const defaults = JSON.parse(readFileSync(new URL("../data/topics.json", import.meta.url)));

test("default data: 10 groups, at least 20 topics per group and mode, unique ids and titles", () => {
  assert.equal(defaults.groups.length, 10);
  const n = defaults.topics.length;
  assert.equal(new Set(defaults.topics.map((t) => t.id)).size, n);
  assert.equal(new Set(defaults.topics.map((t) => t.title.toLowerCase())).size, n, "duplicate titles");
  for (const g of defaults.groups) {
    for (const mode of ["quick", "deep"]) {
      const count = defaults.topics.filter((t) => t.group === g.id && t.mode === mode).length;
      assert.ok(count >= 20, `${g.id}/${mode}: ${count}`);
    }
  }
});

test("mergeDefaults adds new default topics but not deleted ones, keeps learned marks", () => {
  const older = { ...defaults, topics: defaults.topics.filter((t) => !t.id.endsWith("-46") && !t.id.endsWith("-50")) };
  const s = fromDefaults(older);
  updateTopic(s, "finance-quick-01", { done: true });
  const before = s.topics.length;
  const newIds = defaults.topics.filter((t) => !older.topics.includes(t)).map((t) => t.id);
  deleteTopic(s, "finance-quick-02");
  assert.equal(mergeDefaults(s, defaults), newIds.length);
  assert.equal(s.topics.length, before - 1 + newIds.length);
  assert.equal(s.topics.find((t) => t.id === "finance-quick-01").done, true);
  assert.ok(!s.topics.some((t) => t.id === "finance-quick-02"), "deleted topic stays deleted");
  assert.equal(mergeDefaults(s, defaults), 0, "idempotent");
  delete s.deleted;
  assert.equal(mergeDefaults(s, defaults), 1, "old saves without a deleted list get it back");
});

test("pool filters by mode, group and done; random covers all groups", () => {
  const s = fromDefaults(defaults);
  assert.equal(pool(s, "quick", "finance").length, 20);
  assert.equal(pool(s, "deep", RANDOM).length, defaults.topics.filter((t) => t.mode === "deep").length);
  updateTopic(s, "finance-quick-01", { done: true });
  assert.equal(pool(s, "quick", "finance").length, 19);
  assert.equal(pool(s, "quick", RANDOM).length, defaults.topics.filter((t) => t.mode === "quick").length - 1);
});

test("pick never returns done topics and avoids repeating current", () => {
  const s = fromDefaults(defaults);
  const vq = s.topics.filter((t) => t.group === "vpn" && t.mode === "quick");
  vq.slice(0, vq.length - 2).forEach((t) => (t.done = true));
  const left = pool(s, "quick", "vpn").map((t) => t.id);
  assert.equal(left.length, 2);
  for (let i = 0; i < 50; i++) {
    const t = pick(s, "quick", "vpn", left[0]);
    assert.equal(t.id, left[1]);
  }
  s.topics.forEach((t) => (t.done = true));
  assert.equal(pick(s, "quick", "vpn", null), null);
});

test("add, edit, restore and delete", () => {
  const s = fromDefaults(defaults);
  const t = addTopic(s, { title: "  Bayes' theorem ", group: "science", mode: "quick" });
  assert.equal(t.title, "Bayes' theorem");
  assert.equal(pool(s, "quick", "science").length, 21);
  updateTopic(s, t.id, { title: "Bayes theorem" });
  assert.equal(t.title, "Bayes theorem");
  updateTopic(s, t.id, { title: "   " });
  assert.equal(t.title, "Bayes theorem", "blank title is ignored");
  updateTopic(s, t.id, { done: true });
  updateTopic(s, t.id, { done: false });
  assert.equal(t.done, false);
  assert.ok(deleteTopic(s, t.id));
  assert.equal(s.topics.length, defaults.topics.length);
  assert.throws(() => addTopic(s, { title: "x", group: "nope", mode: "quick" }));
  assert.throws(() => addTopic(s, { title: "", group: "science", mode: "quick" }));
});

test("import round-trips an export and rejects bad files", () => {
  const s = fromDefaults(defaults);
  updateTopic(s, "history-deep-03", { done: true });
  const back = parseImport(JSON.parse(JSON.stringify(s)), defaults);
  assert.deepEqual(back, s);

  const fromArray = parseImport([{ title: "A", group: "general", mode: "deep" }], defaults);
  assert.equal(fromArray.topics.length, 1);
  assert.equal(fromArray.deleted.length, defaults.topics.length);
  assert.equal(mergeDefaults(fromArray, defaults), 0, "imported list is not refilled with defaults");
  assert.equal(fromArray.groups.length, 10);

  assert.throws(() => parseImport({}, defaults), /topics/);
  assert.throws(() => parseImport([{ title: "A", group: "zzz", mode: "deep" }], defaults), /unknown group/);
  assert.throws(() => parseImport([{ title: "A", group: "general", mode: "long" }], defaults), /unknown mode/);
});
