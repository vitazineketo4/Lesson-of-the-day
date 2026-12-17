import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RANDOM, fromDefaults, pool, pick, addTopic, updateTopic, deleteTopic, parseImport,
} from "../js/store.js";

const defaults = JSON.parse(readFileSync(new URL("../data/topics.json", import.meta.url)));

test("default data: 8 groups x 2 modes x 20 topics, unique ids and titles", () => {
  assert.equal(defaults.groups.length, 8);
  assert.equal(defaults.topics.length, 320);
  assert.equal(new Set(defaults.topics.map((t) => t.id)).size, 320);
  for (const g of defaults.groups) {
    for (const mode of ["quick", "deep"]) {
      const titles = defaults.topics.filter((t) => t.group === g.id && t.mode === mode).map((t) => t.title);
      assert.equal(titles.length, 20, `${g.id}/${mode}`);
      assert.equal(new Set(titles).size, 20, `${g.id}/${mode} duplicates`);
    }
  }
});

test("pool filters by mode, group and done; random covers all groups", () => {
  const s = fromDefaults(defaults);
  assert.equal(pool(s, "quick", "finance").length, 20);
  assert.equal(pool(s, "deep", RANDOM).length, 160);
  updateTopic(s, "finance-quick-01", { done: true });
  assert.equal(pool(s, "quick", "finance").length, 19);
  assert.equal(pool(s, "quick", RANDOM).length, 159);
});

test("pick never returns done topics and avoids repeating current", () => {
  const s = fromDefaults(defaults);
  s.topics.filter((t) => t.group === "vpn" && t.mode === "quick").slice(0, 18).forEach((t) => (t.done = true));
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
  assert.equal(s.topics.length, 320);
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
  assert.equal(fromArray.groups.length, 8);

  assert.throws(() => parseImport({}, defaults), /topics/);
  assert.throws(() => parseImport([{ title: "A", group: "zzz", mode: "deep" }], defaults), /unknown group/);
  assert.throws(() => parseImport([{ title: "A", group: "general", mode: "long" }], defaults), /unknown mode/);
});
