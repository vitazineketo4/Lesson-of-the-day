// Pure data helpers: no DOM, so they can be tested with Node.

export const MODES = ["quick", "deep"];
export const RANDOM = "random";

/** Make a fresh, mutable copy of the default topics. */
export function fromDefaults(defaults) {
  return {
    version: 1,
    groups: defaults.groups.map((g) => ({ ...g })),
    topics: defaults.topics.map((t) => ({ ...t, done: false })),
    deleted: [],
  };
}

/**
 * Add default topics (and groups) that appeared after this browser saved its copy.
 * Topics the user deleted are remembered in state.deleted and never come back.
 * Returns the number of topics added.
 */
export function mergeDefaults(state, defaults) {
  if (!Array.isArray(state.deleted)) state.deleted = [];
  for (const g of defaults.groups) {
    if (!state.groups.some((x) => x.id === g.id)) state.groups.push({ ...g });
  }
  const have = new Set(state.topics.map((t) => t.id));
  const gone = new Set(state.deleted);
  let added = 0;
  for (const t of defaults.topics) {
    if (have.has(t.id) || gone.has(t.id)) continue;
    state.topics.push({ ...t, done: false });
    added += 1;
  }
  return added;
}

/** Topics that can still come up for this mode and group. */
export function pool(state, mode, group) {
  return state.topics.filter(
    (t) => t.mode === mode && !t.done && (group === RANDOM || t.group === group)
  );
}

/** Pick a random topic, avoiding the current one when there is a choice. */
export function pick(state, mode, group, currentId, rand = Math.random) {
  const all = pool(state, mode, group);
  if (all.length === 0) return null;
  const candidates = all.length > 1 ? all.filter((t) => t.id !== currentId) : all;
  return candidates[Math.floor(rand() * candidates.length)];
}

export function newId(state, group, mode) {
  let id;
  do {
    id = `${group}-${mode}-c${Math.random().toString(36).slice(2, 8)}`;
  } while (state.topics.some((t) => t.id === id));
  return id;
}

export function addTopic(state, { title, group, mode }) {
  const clean = String(title || "").trim();
  if (!clean) throw new Error("Title is empty");
  if (!state.groups.some((g) => g.id === group)) throw new Error("Unknown group");
  if (!MODES.includes(mode)) throw new Error("Unknown mode");
  const topic = { id: newId(state, group, mode), group, mode, title: clean, done: false };
  state.topics.push(topic);
  return topic;
}

export function updateTopic(state, id, patch) {
  const t = state.topics.find((x) => x.id === id);
  if (!t) return null;
  if ("title" in patch) {
    const clean = String(patch.title).trim();
    if (clean) t.title = clean;
  }
  if ("done" in patch) t.done = Boolean(patch.done);
  return t;
}

export function deleteTopic(state, id) {
  const before = state.topics.length;
  state.topics = state.topics.filter((t) => t.id !== id);
  if (state.topics.length === before) return false;
  if (!Array.isArray(state.deleted)) state.deleted = [];
  if (!state.deleted.includes(id)) state.deleted.push(id);
  return true;
}

/** Validate an imported file. Returns a new state or throws with a readable message. */
export function parseImport(data, defaults) {
  const raw = Array.isArray(data) ? { topics: data } : data;
  if (!raw || !Array.isArray(raw.topics)) throw new Error("File has no \"topics\" list");

  const groups = Array.isArray(raw.groups) && raw.groups.length
    ? raw.groups
        .filter((g) => g && typeof g.id === "string" && typeof g.name === "string")
        .map((g) => ({ id: g.id, name: g.name, emoji: typeof g.emoji === "string" ? g.emoji : "•" }))
    : defaults.groups.map((g) => ({ ...g }));
  if (!groups.length) throw new Error("File has no valid groups");

  const deleted = Array.isArray(raw.deleted) ? raw.deleted.filter((id) => typeof id === "string") : [];
  const state = { version: 1, groups, topics: [], deleted };
  const seen = new Set();
  raw.topics.forEach((t, i) => {
    if (!t || typeof t.title !== "string" || !t.title.trim()) throw new Error(`Topic #${i + 1} has no title`);
    if (!groups.some((g) => g.id === t.group)) throw new Error(`Topic "${t.title}" has unknown group "${t.group}"`);
    if (!MODES.includes(t.mode)) throw new Error(`Topic "${t.title}" has unknown mode "${t.mode}"`);
    let id = typeof t.id === "string" && t.id && !seen.has(t.id) ? t.id : null;
    if (!id) id = newId(state, t.group, t.mode);
    seen.add(id);
    state.topics.push({ id, group: t.group, mode: t.mode, title: t.title.trim(), done: Boolean(t.done) });
  });
  // The imported list is authoritative: default topics missing from it count as deleted,
  // so they are not merged back on the next load. Newer defaults still arrive later.
  for (const t of defaults.topics) {
    if (!seen.has(t.id) && !state.deleted.includes(t.id)) state.deleted.push(t.id);
  }
  return state;
}
