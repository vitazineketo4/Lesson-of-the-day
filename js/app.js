import {
  RANDOM, fromDefaults, mergeDefaults, pool, pick, addTopic, updateTopic, deleteTopic, parseImport,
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
let spinning = false;
let prefs = { mode: "quick", group: RANDOM, minutes: 4, clock: "timer", currentId: null };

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

/** Set the big title and shrink it until it fits the fixed two-line box. */
function setTopicText(text) {
  const topicEl = $("topic");
  topicEl.textContent = text;
  topicEl.style.fontSize = "";
  const box = $("topic-box");
  let size = parseFloat(getComputedStyle(topicEl).fontSize);
  while (topicEl.offsetHeight > box.clientHeight && size > 18) {
    size -= 2;
    topicEl.style.fontSize = `${size}px`;
  }
}

function currentTopic() {
  return state.topics.find((t) => t.id === prefs.currentId) || null;
}

function renderStage() {
  if (spinning) return; // the spin owns the stage until it stops, then renders the result
  const t = currentTopic();
  const fits = t && t.mode === prefs.mode && (prefs.group === RANDOM || t.group === prefs.group);
  const topicEl = $("topic");
  const meta = $("topic-meta");
  topicEl.classList.remove("done");
  meta.replaceChildren();

  if (fits) {
    $("stage-label").textContent = t.done ? "Learned" : "Today's lesson";
    setTopicText(t.title);
    topicEl.classList.toggle("done", t.done);
    const g = groupById(t.group);
    meta.textContent = `${g ? `${g.emoji} ${g.name}` : t.group} · ${MODE_INFO[t.mode].label}`;
    $("done-btn").disabled = t.done;
    return;
  }

  $("done-btn").disabled = true;
  if (pool(state, prefs.mode, prefs.group).length === 0) {
    $("stage-label").textContent = "All done";
    setTopicText("You've learned everything here 🎉");
    meta.append("Pick another group or ", el("a", { href: "#edit", textContent: "edit topics" }), ".");
  } else {
    $("stage-label").textContent = "Ready";
    setTopicText("Spin for a topic");
  }
}

function renderMain() {
  renderMode();
  renderGroup();
  renderStage();
}

function spin() {
  if (spinning) return;
  unlockAudio();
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
    landSound();
  };
  const candidates = pool(state, prefs.mode, prefs.group);
  if (reduce || candidates.length < 2) return finish();

  spinning = true;
  $("spin-btn").disabled = true;
  $("done-btn").disabled = true;
  $("stage-label").textContent = "Spinning…";
  $("topic-meta").textContent = "";
  $("topic").classList.remove("done"); // the previous topic may have been learned
  $("topic").classList.add("spinning");
  let step = 0;
  const steps = 14;
  const tick = () => {
    if (step >= steps) return finish();
    const t = candidates[Math.floor(Math.random() * candidates.length)];
    setTopicText(t.title);
    tickSound();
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

/* ---------- timer & stopwatch ---------- */

const timer = { endAt: 0, remaining: 0, running: false };
const stopwatch = { startAt: 0, elapsed: 0, running: false, beepedMinutes: 0 };
let clockInterval = null;
let audioCtx;

function fmt(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Same as fmt, but without leading zeros (4:59, 0:07, 1:02:03): used in the tab title. */
function fmtShort(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

const timerLeft = () => (timer.running ? timer.endAt - Date.now() : timer.remaining);
const stopwatchElapsed = () => stopwatch.elapsed + (stopwatch.running ? Date.now() - stopwatch.startAt : 0);

function renderClock() {
  const isTimer = prefs.clock !== "stopwatch";
  const box = $("timer-display").closest(".timer");
  box.classList.toggle("is-stopwatch", !isTimer);
  document.querySelectorAll(".clock-tab").forEach((b) => {
    b.setAttribute("aria-selected", String(b.dataset.clock === prefs.clock));
  });
  document.querySelectorAll(".preset").forEach((b) => {
    b.setAttribute("aria-checked", String(Number(b.dataset.min) === prefs.minutes));
    b.disabled = timer.running;
  });

  const total = prefs.minutes * 60000;
  const left = timerLeft();
  const elapsed = stopwatchElapsed();
  if (isTimer) {
    $("timer-display").textContent = fmt(Math.ceil(left / 1000));
    $("timer-progress").style.width = `${(1 - left / total) * 100}%`;
    $("timer-start").dataset.state = timer.running ? "pause" : left < total && left > 0 ? "resume" : "start";
  } else {
    $("timer-display").textContent = fmt(Math.floor(elapsed / 1000));
    $("timer-start").dataset.state = stopwatch.running ? "pause" : elapsed > 0 ? "resume" : "start";
  }

  // Show whichever clock is running in the tab title, the selected one first.
  if (isTimer && timer.running) document.title = `${fmtShort(Math.ceil(left / 1000))} · Lesson of the Day`;
  else if (stopwatch.running) document.title = `${fmtShort(Math.floor(elapsed / 1000))} · Lesson of the Day`;
  else if (timer.running) document.title = `${fmtShort(Math.ceil(left / 1000))} · Lesson of the Day`;
  else document.title = "Lesson of the Day";
}

/** Play one note with a quick attack and a fade-out. `delay` and `length` are in seconds. */
function note(freq, { delay = 0, attack = 0.01, length, volume, type = "sine" }) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const at = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + length + 0.05);
  } catch { /* audio not available */ }
}

/** Timer finished: a three-note chime played twice (about 2.6 s in total). */
function chime() {
  [0, 1.3].forEach((round) => {
    [880, 1046.5, 1318.5].forEach((freq, i) => {
      note(freq, { delay: round + i * 0.35, attack: 0.02, length: 0.6, volume: 0.3 });
    });
  });
}

/** A short single beep: marks each full minute on the stopwatch. */
function beep() {
  note(1046.5, { length: 0.18, volume: 0.25 });
}

/** A dry click for every topic that flashes by during a spin, like a prize wheel. */
function tickSound() {
  note(720, { attack: 0.002, length: 0.045, volume: 0.15, type: "triangle" });
}

/** Two soft rising notes when the spin stops on a topic. */
function landSound() {
  note(523.25, { length: 0.22, volume: 0.16 });
  note(783.99, { delay: 0.1, length: 0.4, volume: 0.16 });
}

function syncInterval() {
  const needed = timer.running || stopwatch.running;
  if (needed && !clockInterval) clockInterval = setInterval(tick, 250);
  if (!needed && clockInterval) { clearInterval(clockInterval); clockInterval = null; }
}

function tick() {
  if (timer.running && timer.endAt - Date.now() <= 0) {
    timer.running = false;
    timer.remaining = 0;
    $("timer-display").closest(".timer").classList.add("finished");
    chime();
    toast("Time's up!");
    syncInterval();
  }
  if (stopwatch.running) {
    const minutes = Math.floor(stopwatchElapsed() / 60000);
    if (minutes > stopwatch.beepedMinutes) {
      stopwatch.beepedMinutes = minutes;
      beep();
    }
  }
  renderClock();
}

function unlockAudio() {
  // Create/resume the audio context on a user gesture so later sounds are allowed to play.
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch { /* audio not available */ }
}

function startPause() {
  unlockAudio();
  if (prefs.clock === "stopwatch") {
    if (stopwatch.running) {
      stopwatch.elapsed += Date.now() - stopwatch.startAt;
      stopwatch.running = false;
    } else {
      stopwatch.startAt = Date.now();
      stopwatch.running = true;
    }
  } else {
    if (timer.running) {
      timer.remaining = timer.endAt - Date.now();
      timer.running = false;
    } else {
      if (timer.remaining <= 0) timer.remaining = prefs.minutes * 60000;
      $("timer-display").closest(".timer").classList.remove("finished");
      timer.endAt = Date.now() + timer.remaining;
      timer.running = true;
    }
  }
  syncInterval();
  renderClock();
}

function resetTimer() {
  timer.running = false;
  timer.remaining = prefs.minutes * 60000;
  $("timer-display").closest(".timer").classList.remove("finished");
}

function reset() {
  if (prefs.clock === "stopwatch") {
    stopwatch.running = false;
    stopwatch.elapsed = 0;
    stopwatch.beepedMinutes = 0;
  } else {
    resetTimer();
  }
  syncInterval();
  renderClock();
}

function bindClock() {
  document.querySelectorAll(".clock-tab").forEach((b) => b.addEventListener("click", () => {
    prefs.clock = b.dataset.clock;
    savePrefs();
    renderClock();
  }));
  document.querySelectorAll(".preset").forEach((b) => b.addEventListener("click", () => {
    prefs.minutes = Number(b.dataset.min);
    savePrefs();
    resetTimer();
    syncInterval();
    renderClock();
  }));
  $("timer-start").addEventListener("click", startPause);
  $("timer-reset").addEventListener("click", reset);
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
  const added = mergeDefaults(state, defaults);
  if (added) {
    save();
    toast(`${added} new topics added`);
  }
  if (![4, 10, 15].includes(prefs.minutes)) prefs.minutes = 4;
  if (!["timer", "stopwatch"].includes(prefs.clock)) prefs.clock = "timer";
  timer.remaining = prefs.minutes * 60000;

  document.querySelectorAll(".mode-btn").forEach((b) => b.addEventListener("click", () => {
    prefs.mode = b.dataset.mode;
    savePrefs();
    renderMain();
  }));
  $("spin-btn").addEventListener("click", spin);
  $("done-btn").addEventListener("click", markDone);
  bindGroupSelect();
  bindClock();
  bindEditor();

  window.addEventListener("hashchange", route);
  const refit = () => setTopicText($("topic").textContent);
  window.addEventListener("resize", refit);
  document.fonts?.ready.then(refit);
  renderClock();
  route();
}

init().catch((err) => {
  console.error(err);
  setTopicText("Couldn't load topics");
  $("topic-meta").textContent = "Open the site through a web server (not as a local file).";
});
