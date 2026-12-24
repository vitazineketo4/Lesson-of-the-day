import {
  RANDOM, fromDefaults, mergeDefaults, pool, pick, addTopic, updateTopic, deleteTopic, parseImport,
} from "./store.js";

const DATA_KEY = "lotd.data.v1";
const PREFS_KEY = "lotd.prefs.v1";

const MODE_INFO = {
  quick: { label: "Quick bite", time: "5–15 minutes", hint: "5–15 minutes. One idea you can grasp in a single sitting." },
  deep: { label: "Deep dive", time: "an evening or more", hint: "An evening or more. Read, take notes, go down the rabbit hole." },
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
    b.setAttribute("aria-pressed", String(b.dataset.mode === prefs.mode));
  });
  $("mode-hint").textContent = MODE_INFO[prefs.mode].hint;
}

function renderGroups() {
  if (prefs.group !== RANDOM && !groupById(prefs.group)) prefs.group = RANDOM;
  const focused = document.activeElement?.closest?.("#group-list button")?.dataset.id;
  const options = [{ id: RANDOM, name: "All groups" }, ...state.groups];
  $("group-list").replaceChildren(...options.map((opt) => {
    const b = el("button", { type: "button", className: "pick group" },
      el("span", { textContent: opt.name }),
      el("span", { className: "count", textContent: String(pool(state, prefs.mode, opt.id).length) }));
    b.dataset.id = opt.id;
    b.setAttribute("aria-pressed", String(opt.id === prefs.group));
    return b;
  }));
  if (focused) $("group-list").querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

/** On phones the groups are one scrolling row: bring the selected one into view. */
function revealGroup() {
  const list = $("group-list");
  const b = list.querySelector('[aria-pressed="true"]');
  if (b && list.scrollWidth > list.clientWidth) list.scrollLeft = b.offsetLeft - list.offsetLeft - 18;
}

function currentTopic() {
  return state.topics.find((t) => t.id === prefs.currentId) || null;
}

/** The current topic, if it belongs to the chosen depth and group. */
function shownTopic() {
  const t = currentTopic();
  return t && t.mode === prefs.mode && (prefs.group === RANDOM || t.group === prefs.group) ? t : null;
}

/* ---------- drum ---------- */

const SIDE = 4; // rows kept above and below the band
const SPIN_ROWS = 24; // topics that pass through the band in one spin
const SPIN_MS = 3000;

let rows = []; // titles on the strip, top to bottom
let position = SIDE; // which row is in the band; fractional while spinning

/** Random titles to go on the strip after `before`. A title never repeats among rows visible together, if there are enough. */
function sample(topics, count, before = []) {
  if (!topics.length) return Array(count).fill("");
  const out = [...before];
  for (let i = 0; i < count; i += 1) {
    const recent = new Set(out.slice(-SIDE * 2));
    const fresh = topics.filter((t) => !recent.has(t.title));
    const from = fresh.length ? fresh : topics;
    out.push(from[Math.floor(Math.random() * from.length)].title);
  }
  return out.slice(before.length);
}

/** Largest type size at which each title fits its row: one big line, or two lines for long titles. */
function fitRows() {
  const strips = document.querySelectorAll("[data-strip]");
  const first = strips[0].children;
  if (!first.length || !first[0].clientHeight) return;
  const style = getComputedStyle(first[0]);
  const width = first[0].clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = first[0].clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const max = Math.min(92, Math.floor(height / 1.04)); // 1.04 is the line height
  const spans = [...first].map((row) => row.firstElementChild);
  spans.forEach((span) => {
    span.style.fontSize = `${max}px`;
    span.style.whiteSpace = "nowrap";
  });
  const natural = spans.map((span) => span.offsetWidth);
  const sizes = natural.map((w) => Math.min(max, Math.floor((max * (width - 1)) / (w || 1))));
  const twoLines = Math.floor(height / 2 / 1.04);
  spans.forEach((span, i) => {
    if (sizes[i] >= twoLines) { span.style.fontSize = `${sizes[i]}px`; return; }
    span.style.whiteSpace = "";
    let size = twoLines;
    span.style.fontSize = `${size}px`;
    while (size > 12 && (span.offsetHeight > height || span.scrollWidth > width)) {
      size -= 1;
      span.style.fontSize = `${size}px`;
    }
    sizes[i] = size;
  });
  [...strips].slice(1).forEach((strip) => [...strip.children].forEach((row, i) => {
    row.firstElementChild.style.fontSize = `${sizes[i]}px`;
    row.firstElementChild.style.whiteSpace = spans[i].style.whiteSpace;
  }));
}

function moveDrum(to) {
  position = to;
  document.querySelectorAll("[data-strip]").forEach((strip) => {
    strip.style.transform = `translateY(calc(var(--row) * ${-to}))`;
  });
}

function setRows(titles, at) {
  rows = titles;
  document.querySelectorAll("[data-strip]").forEach((strip) => {
    strip.replaceChildren(...titles.map((t) => el("div", { className: "row" }, el("span", { textContent: t }))));
  });
  moveDrum(at);
  fitRows();
}

/** Put a title in the band. Neighbours are topics from the same selection, unless `keep` leaves them as they are. */
function showInBand(title, topics, keep) {
  if (keep && rows[position] === title) return;
  const around = sample(topics.filter((t) => t.title !== title), SIDE * 2);
  setRows([...around.slice(0, SIDE), title, ...around.slice(SIDE)], SIDE);
}

/** `keep` leaves the neighbouring rows alone when the topic in the band stays the same. */
function renderStage(keep = false) {
  if (spinning) return; // the spin owns the drum until it stops, then renders the result
  const t = shownTopic();
  const topics = pool(state, prefs.mode, prefs.group);
  const meta = $("topic-meta");
  let title;
  $("drum").classList.toggle("is-done", Boolean(t?.done));
  $("done-btn").disabled = !t || t.done;
  $("done-btn").textContent = t?.done ? "Learned" : "Mark as learned";

  if (t) {
    title = t.title;
    meta.textContent = `${groupById(t.group)?.name ?? t.group}, ${MODE_INFO[t.mode].time}`;
  } else if (topics.length === 0) {
    title = "All learned here";
    meta.replaceChildren("Pick another group or ", el("a", { href: "#edit", textContent: "edit topics" }), ".");
  } else {
    title = "Spin for a topic";
    meta.textContent = `${topics.length} ${topics.length === 1 ? "topic" : "topics"} on the drum`;
  }
  $("topic").textContent = title;
  showInBand(title, topics, keep);
}

function renderMain() {
  renderMode();
  renderGroups();
  renderStage();
  revealGroup();
}

/** Changing the depth or group only changes which topics are on the drum. It never spins by itself. */
function choose(patch) {
  if (spinning) return;
  Object.assign(prefs, patch);
  savePrefs();
  renderMode();
  renderGroups();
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
  const finish = () => {
    spinning = false;
    document.body.classList.remove("is-spinning");
    $("spin-btn").disabled = false;
    prefs.currentId = final.id;
    savePrefs();
    renderStage(true);
    landSound();
  };
  const candidates = pool(state, prefs.mode, prefs.group);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || candidates.length < 2) return finish();

  spinning = true;
  document.body.classList.add("is-spinning");
  $("drum").classList.remove("is-done"); // the previous topic may have been learned
  $("spin-btn").disabled = true;
  $("done-btn").disabled = true;

  // Start from the rows on screen, run past random topics and stop on the picked one.
  const others = candidates.filter((t) => t.id !== final.id);
  const visible = rows.slice(position - SIDE, position + SIDE + 1);
  const end = SIDE + SPIN_ROWS;
  const strip = [...visible, ...sample(others, end - visible.length, visible), final.title];
  strip.push(...sample(others, SIDE, strip));
  setRows(strip, SIDE);

  const startedAt = performance.now();
  let passed = SIDE;
  let lastTick = 0;
  const frame = (now) => {
    const p = Math.min(1, Math.max(0, (now - startedAt) / SPIN_MS));
    moveDrum(SIDE + SPIN_ROWS * (1 - (1 - p) ** 3));
    const inBand = Math.round(position);
    if (inBand !== passed) {
      passed = inBand;
      // The first rows fly by faster than separate clicks can be heard.
      if (now - lastTick > 55) { tickSound(); lastTick = now; }
    }
    if (p < 1) requestAnimationFrame(frame);
    else {
      setRows(rows.slice(end - SIDE, end + SIDE + 1), SIDE);
      finish();
    }
  };
  requestAnimationFrame(frame);
}

function markDone() {
  const t = shownTopic();
  if (!t || spinning) return;
  updateTopic(state, t.id, { done: true });
  save();
  renderGroups();
  renderStage(true);
  toast(`"${t.title}" marked as learned. It won't come up again.`);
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
  const box = $("timer");
  box.classList.toggle("is-stopwatch", !isTimer);
  document.querySelectorAll(".clock-tab").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.clock === prefs.clock));
  });
  document.querySelectorAll(".preset").forEach((b) => {
    b.setAttribute("aria-pressed", String(Number(b.dataset.min) === prefs.minutes));
    b.disabled = timer.running;
  });

  const total = prefs.minutes * 60000;
  const left = timerLeft();
  const elapsed = stopwatchElapsed();
  if (isTimer) {
    $("timer-display").textContent = fmt(Math.ceil(left / 1000));
    $("timer-progress").style.transform = `scaleX(${Math.max(0, left / total)})`; // the band drains as time runs
    $("timer-start").dataset.state = timer.running ? "pause" : left < total && left > 0 ? "resume" : "start";
  } else {
    $("timer-progress").style.transform = "";
    $("timer-display").textContent = fmt(Math.floor(elapsed / 1000));
    $("timer-start").dataset.state = stopwatch.running ? "pause" : elapsed > 0 ? "resume" : "start";
  }

  $("timer-display").classList.toggle("is-long", $("timer-display").textContent.length > 5); // 1:02:03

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
    $("timer").classList.add("finished");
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
      $("timer").classList.remove("finished");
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
  $("timer").classList.remove("finished");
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
    ...state.groups.map((g) => el("option", { value: g.id, textContent: g.name }))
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
    textContent: t.done ? "Restore" : "Mark learned",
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
    el("span", { className: "badge", textContent: `${g ? g.name : t.group}, ${MODE_INFO[t.mode].label.toLowerCase()}` }),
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

  document.querySelectorAll(".mode-btn").forEach((b) => b.addEventListener("click", () => choose({ mode: b.dataset.mode })));
  $("group-list").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) choose({ group: b.dataset.id });
  });
  $("spin-btn").addEventListener("click", spin);
  $("done-btn").addEventListener("click", markDone);
  bindClock();
  bindEditor();

  window.addEventListener("hashchange", route);
  window.addEventListener("resize", fitRows);
  document.fonts?.ready.then(fitRows);
  renderClock();
  route();
}

init().catch((err) => {
  console.error(err);
  $("topic").textContent = "Couldn't load topics";
  setRows(["Couldn't load topics"], 0);
  $("topic-meta").textContent = "Open the site through a web server (not as a local file).";
});
