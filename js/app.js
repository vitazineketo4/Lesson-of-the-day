import {
  RANDOM, fromDefaults, pool, pick, addTopic, updateTopic, deleteTopic, parseImport,
} from "./store.js";

const DATA_KEY = "lotd.data.v1";
const PREFS_KEY = "lotd.prefs.v1";

const MODE_INFO = {
  quick: { label: "Quick bite", hint: "5–15 minutes. One idea you can grasp in a single sitting." },
  deep: { label: "Deep dive", hint: "An evening or more. Read, take notes, go down the rabbit hole." },
};

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  children.forEach((c) => node.append(c));
  return node;
};

let defaults;
let state;
let prefs = { mode: "quick", group: RANDOM, minutes: 5, currentId: null };

/* ---------- storage ---------- */

function load() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY));
    if (p) prefs = { ...prefs, ...p };
  } catch { /* ignore broken prefs */ }
  try {
    const d = JSON.parse(localStorage.getItem(DATA_KEY));
    if (d && Array.isArray(d.topics) && Array.isArray(d.groups)) return d;
  } catch { /* fall back to defaults */ }
  return fromDefaults(defaults);
}

function save() {
  localStorage.setItem(DATA_KEY, JSON.stringify(state));
}

function savePrefs() {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

function groupById(id) {
  return state.groups.find((g) => g.id === id);
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- main view ---------- */

function renderMode() {
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.setAttribute("aria-checked", String(b.dataset.mode === prefs.mode));
  });
  $("mode-hint").textContent = MODE_INFO[prefs.mode].hint;
}

function groupOptions() {
  return [{ id: RANDOM, name: "Random", emoji: "🎲" }, ...state.groups];
}

function renderGroup() {
  if (prefs.group !== RANDOM && !groupById(prefs.group)) prefs.group = RANDOM;
  const g = groupOptions().find((x) => x.id === prefs.group);
  $("group-emoji").textContent = g.emoji;
  $("group-label").textContent = g.id === RANDOM ? "Random (all groups)" : g.name;

  const list = $("group-list");
  list.replaceChildren(
    ...groupOptions().map((opt) => {
      const left = pool(state, prefs.mode, opt.id).length;
      const li = el("li", { role: "option", tabIndex: -1 },
        el("span", { textContent: opt.emoji }),
        el("span", { textContent: opt.id === RANDOM ? "Random (all groups)" : opt.name }),
        el("span", { className: "count", textContent: String(left) }));
      li.dataset.id = opt.id;
      li.setAttribute("aria-selected", String(opt.id === prefs.group));
      return li;
    })
  );
}

function currentTopic() {
  return state.topics.find((t) => t.id === prefs.currentId) || null;
}

function renderStage() {
  const t = currentTopic();
  const fits = t && t.mode === prefs.mode && (prefs.group === RANDOM || t.group === prefs.group);
  const topicEl = $("topic");
  const meta = $("topic-meta");
  topicEl.classList.remove("done");
  meta.replaceChildren();

  if (fits) {
    $("stage-label").textContent = t.done ? "Learned" : "Today's lesson";
    topicEl.textContent = t.title;
    topicEl.classList.toggle("done", t.done);
    const g = groupById(t.group);
    meta.textContent = `${g ? `${g.emoji} ${g.name}` : t.group} · ${MODE_INFO[t.mode].label}`;
    $("done-btn").disabled = t.done;
    return;
  }

  $("done-btn").disabled = true;
  if (pool(state, prefs.mode, prefs.group).length === 0) {
    $("stage-label").textContent = "All done";
    topicEl.textContent = "You've learned everything here 🎉";
    meta.append("Pick another group, or ", el("a", { href: "#edit", textContent: "restore or add topics" }), ".");
  } else {
    $("stage-label").textContent = "Ready";
    topicEl.textContent = "Spin for a topic";
  }
}

function renderMain() {
  renderMode();
  renderGroup();
  renderStage();
}

let spinning = false;
function spin() {
  if (spinning) return;
  const final = pick(state, prefs.mode, prefs.group, prefs.currentId);
  if (!final) {
    prefs.currentId = null;
    savePrefs();
    renderStage();
    return;
  }
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finish = () => {
    spinning = false;
    $("topic").classList.remove("spinning");
    $("spin-btn").disabled = false;
    prefs.currentId = final.id;
    savePrefs();
    renderStage();
  };
  const candidates = pool(state, prefs.mode, prefs.group);
  if (reduce || candidates.length < 2) return finish();

  spinning = true;
  $("spin-btn").disabled = true;
  $("done-btn").disabled = true;
  $("stage-label").textContent = "Spinning…";
  $("topic-meta").textContent = "";
  $("topic").classList.add("spinning");
  let step = 0;
  const steps = 14;
  const tick = () => {
    if (step >= steps) return finish();
    const t = candidates[Math.floor(Math.random() * candidates.length)];
    $("topic").textContent = t.title;
    step += 1;
    setTimeout(tick, 40 + step * step * 1.6);
  };
  tick();
}

function markDone() {
  const t = currentTopic();
  if (!t) return;
  updateTopic(state, t.id, { done: true });
  save();
  renderMain();
  toast(`"${t.title}" marked as learned. It won't come up again.`);
}

/* ---------- group dropdown ---------- */

function openList(open) {
  $("group-list").hidden = !open;
  $("group-btn").setAttribute("aria-expanded", String(open));
  if (open) {
    const sel = $("group-list").querySelector('[aria-selected="true"]');
    (sel || $("group-list").firstElementChild)?.focus();
  }
}

function chooseGroup(id) {
  prefs.group = id;
  savePrefs();
  openList(false);
  renderMain();
  $("group-btn").focus();
}

function bindGroupSelect() {
  $("group-btn").addEventListener("click", () => openList($("group-list").hidden));
  $("group-list").addEventListener("click", (e) => {
    const li = e.target.closest("li");
    if (li) chooseGroup(li.dataset.id);
  });
  $("group-list").addEventListener("keydown", (e) => {
    const items = [...$("group-list").children];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(i + 1, items.length - 1)].focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); items[Math.max(i - 1, 0)].focus(); }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (items[i]) chooseGroup(items[i].dataset.id); }
    if (e.key === "Escape") { openList(false); $("group-btn").focus(); }
  });
  document.addEventListener("click", (e) => {
    if (!$("group-select").contains(e.target)) openList(false);
  });
}

/* ---------- timer ---------- */

const timer = { endAt: 0, remaining: 0, running: false, interval: null };
let audioCtx;

function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function renderTimer() {
  const total = prefs.minutes * 60000;
  const left = timer.running ? timer.endAt - Date.now() : timer.remaining;
  $("timer-display").textContent = fmt(left);
  $("timer-progress").style.width = `${(1 - left / total) * 100}%`;
  $("timer-start").textContent = timer.running ? "Pause" : left < total && left > 0 ? "Resume" : "Start";
  document.querySelectorAll(".preset").forEach((b) => {
    b.setAttribute("aria-checked", String(Number(b.dataset.min) === prefs.minutes));
    b.disabled = timer.running;
  });
  document.title = timer.running ? `${fmt(left)} · Lesson of the Day` : "Lesson of the Day";
}

function chime() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    [0, 0.35, 0.7].forEach((offset, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = [880, 1046.5, 1318.5][i];
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.6);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.65);
    });
  } catch { /* audio not available */ }
}

function tickTimer() {
  if (timer.endAt - Date.now() <= 0) {
    clearInterval(timer.interval);
    timer.running = false;
    timer.remaining = 0;
    $("timer-display").closest(".timer").classList.add("finished");
    chime();
    toast("Time's up!");
  }
  renderTimer();
}

function startPause() {
  // Create/resume the audio context on a user gesture so the end sound is allowed to play.
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();

  if (timer.running) {
    timer.remaining = timer.endAt - Date.now();
    timer.running = false;
    clearInterval(timer.interval);
  } else {
    if (timer.remaining <= 0) timer.remaining = prefs.minutes * 60000;
    $("timer-display").closest(".timer").classList.remove("finished");
    timer.endAt = Date.now() + timer.remaining;
    timer.running = true;
    timer.interval = setInterval(tickTimer, 250);
  }
  renderTimer();
}

function resetTimer() {
  clearInterval(timer.interval);
  timer.running = false;
  timer.remaining = prefs.minutes * 60000;
  $("timer-display").closest(".timer").classList.remove("finished");
  renderTimer();
}

function bindTimer() {
  document.querySelectorAll(".preset").forEach((b) => b.addEventListener("click", () => {
    prefs.minutes = Number(b.dataset.min);
    savePrefs();
    resetTimer();
  }));
  $("timer-start").addEventListener("click", startPause);
  $("timer-reset").addEventListener("click", resetTimer);
}

/* ---------- editor ---------- */

function fillGroupSelect(select, withAll) {
  const prev = select.value;
  select.replaceChildren(
    ...(withAll ? [el("option", { value: "all", textContent: "All groups" })] : []),
    ...state.groups.map((g) => el("option", { value: g.id, textContent: `${g.emoji} ${g.name}` }))
  );
  if ([...select.options].some((o) => o.value === prev)) select.value = prev;
}

function renderEditor() {
  fillGroupSelect($("add-group"), false);
  fillGroupSelect($("f-group"), true);

  const fg = $("f-group").value;
  const fm = $("f-mode").value;
  const fs = $("f-status").value;
  const q = $("f-search").value.trim().toLowerCase();

  const rows = state.topics.filter((t) =>
    (fg === "all" || t.group === fg) &&
    (fm === "all" || t.mode === fm) &&
    (fs === "all" || (fs === "done" ? t.done : !t.done)) &&
    (!q || t.title.toLowerCase().includes(q))
  );

  $("topic-list").replaceChildren(...rows.map(topicRow));
  $("list-empty").hidden = rows.length > 0;

  const done = state.topics.filter((t) => t.done).length;
  $("editor-stats").textContent =
    `${state.topics.length} topics · ${done} learned · showing ${rows.length}`;
}

function topicRow(t) {
  const g = groupById(t.group);
  const li = el("li", { className: `topic-row${t.done ? " is-done" : ""}` });
  li.dataset.id = t.id;

  const title = el("input", { className: "title", type: "text", value: t.title, maxLength: 200 });
  title.setAttribute("aria-label", "Topic title");
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter") title.blur();
    if (e.key === "Escape") { title.value = t.title; title.blur(); }
  });
  title.addEventListener("change", () => {
    if (!title.value.trim()) { title.value = t.title; return; }
    updateTopic(state, t.id, { title: title.value });
    save();
    toast("Saved");
  });

  const toggle = el("button", {
    type: "button", className: "row-btn",
    textContent: t.done ? "↺ Restore" : "✓ Mark learned",
    title: t.done ? "Put back into rotation" : "Mark as learned",
  });
  toggle.addEventListener("click", () => {
    updateTopic(state, t.id, { done: !t.done });
    save();
    renderEditor();
  });

  const del = el("button", { type: "button", className: "row-btn del", textContent: "Delete", title: "Delete permanently" });
  del.addEventListener("click", () => {
    if (!confirm(`Delete "${t.title}" permanently?\nThis can't be undone (except by Reset to defaults).`)) return;
    deleteTopic(state, t.id);
    if (prefs.currentId === t.id) { prefs.currentId = null; savePrefs(); }
    save();
    renderEditor();
  });

  li.append(
    title,
    ...(t.done ? [el("span", { className: "badge learned", textContent: "Learned" })] : []),
    el("span", { className: "badge", textContent: `${g ? g.emoji : ""} ${MODE_INFO[t.mode].label}` }),
    toggle,
    del,
  );
  return li;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindEditor() {
  ["f-group", "f-mode", "f-status"].forEach((id) => $(id).addEventListener("change", renderEditor));
  $("f-search").addEventListener("input", renderEditor);

  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      const t = addTopic(state, { title: $("add-title").value, group: $("add-group").value, mode: $("add-mode").value });
      save();
      $("add-title").value = "";
      renderEditor();
      toast(`Added "${t.title}"`);
    } catch (err) {
      toast(err.message);
    }
  });

  $("export-btn").addEventListener("click", () => {
    const date = new Date().toISOString().slice(0, 10);
    download(`lesson-of-the-day-topics-${date}.json`, JSON.stringify(state, null, 2));
  });

  $("import-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const next = parseImport(JSON.parse(await file.text()), defaults);
      if (!confirm(`Replace your current ${state.topics.length} topics with ${next.topics.length} topics from "${file.name}"?`)) return;
      state = next;
      save();
      renderEditor();
      toast(`Imported ${next.topics.length} topics`);
    } catch (err) {
      toast(`Import failed: ${err.message}`);
    }
  });

  $("reset-btn").addEventListener("click", () => {
    if (!confirm("Reset to the default topics?\nYour edits, added topics and learned marks will be lost. Export first if you want a backup.")) return;
    state = fromDefaults(defaults);
    prefs.currentId = null;
    save();
    savePrefs();
    renderEditor();
    toast("Topics reset to defaults");
  });
}

/* ---------- routing ---------- */

function route() {
  const edit = location.hash === "#edit";
  $("view-main").hidden = edit;
  $("view-edit").hidden = !edit;
  if (edit) renderEditor();
  else renderMain();
  window.scrollTo(0, 0);
}

/* ---------- init ---------- */

async function init() {
  const res = await fetch("data/topics.json");
  defaults = await res.json();
  state = load();
  if (![5, 10, 15].includes(prefs.minutes)) prefs.minutes = 5;
  timer.remaining = prefs.minutes * 60000;

  document.querySelectorAll(".mode-btn").forEach((b) => b.addEventListener("click", () => {
    prefs.mode = b.dataset.mode;
    savePrefs();
    renderMain();
  }));
  $("spin-btn").addEventListener("click", spin);
  $("done-btn").addEventListener("click", markDone);
  bindGroupSelect();
  bindTimer();
  bindEditor();

  window.addEventListener("hashchange", route);
  renderTimer();
  route();
}

init().catch((err) => {
  console.error(err);
  $("topic").textContent = "Couldn't load topics";
  $("topic-meta").textContent = "Open the site through a web server (not as a local file).";
});
