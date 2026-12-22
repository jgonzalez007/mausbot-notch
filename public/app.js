const isNativeHost =
  Boolean(window.webkit?.messageHandlers?.notchHost) ||
  new URLSearchParams(location.search).get("native") === "1";

if (!isNativeHost) {
  document.body.classList.add("browser-preview");
}

function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = window.__MAUSBOT_NOTCH_AUTH_TOKEN;
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(url, { ...options, headers });
}

function postNativeMessage(payload) {
  try {
    window.webkit?.messageHandlers?.notchHost?.postMessage(payload);
  } catch {}
}

// state.status: "idle" | "sending" | "working" | "needs_approval" | "error"
const state = {
  expanded: false,
  passive: false, // opened by itself: shown without taking the keyboard
  openOnReply: false, // Settings: open the notch for a reply instead of only previewing it
  peekBotId: null, // the bot whose new reply the closed notch is previewing
  typing: false,
  bots: [],
  selectedBotId: null,
  status: "idle",
  statusCaption: "",
  view: "default", // "default" | "transcript" | "calendar" | "board" | "missed"
  // Previews the user didn't see (interruption engine's missed list); quiet = Focus / screen sharing holds them.
  missed: { count: 0, quiet: false, items: [], status: "idle" },
  transcript: { botId: null, entries: [] },
  // date is a local "YYYY-MM-DD"; openId is the event whose details are showing; linkError is about that event's link
  calendar: { date: "", status: "loading", events: [], error: "", openId: null, linkError: "" },
  sends: {}, // bot id -> when the message being sent was sent (ms); also identifies that send
  finished: {}, // bot id -> { outcome: "done" | "failed" | "timeout", atMs }: shown as ✅ / ⚠️ on the closed notch
  stopping: new Set(), // bot ids whose wait the user is ending: that is not a finish
  // Projects board: status "loading" | "ok" | "error". confirmId is the card whose Approve was tapped once,
  // busyId the one being approved; errors holds the board's answer for a card whose approve failed.
  board: { status: "loading", needsYou: 0, cards: [], error: "", confirmId: null, busyId: null, errors: {} }
};

const dom = {
  pouch: document.getElementById("notch-pouch"),
  collapsedBar: document.getElementById("collapsed-bar"),
  collapsedName: document.getElementById("collapsed-name"),
  collapsedPreview: document.getElementById("collapsed-preview"),
  collapsedOthers: document.getElementById("collapsed-others"),
  collapsedUnread: document.getElementById("collapsed-unread"),
  stopArea: document.getElementById("stop-area"),
  stopElapsed: document.getElementById("stop-elapsed"),
  stopBtn: document.getElementById("stop-btn"),
  transcriptChip: document.getElementById("transcript-chip"),
  transcriptView: document.getElementById("transcript-view"),
  transcriptList: document.getElementById("transcript-list"),
  transcriptCopy: document.getElementById("transcript-copy"),
  calendarChip: document.getElementById("calendar-chip"),
  calendarView: document.getElementById("calendar-view"),
  calendarPrev: document.getElementById("calendar-prev"),
  calendarDate: document.getElementById("calendar-date"),
  calendarNext: document.getElementById("calendar-next"),
  calendarToday: document.getElementById("calendar-today"),
  calendarClose: document.getElementById("calendar-close"),
  calendarList: document.getElementById("calendar-list"),
  calendarPrivacy: document.getElementById("calendar-privacy"),
  eventBack: document.getElementById("event-back"),
  eventDetail: document.getElementById("event-detail"),
  eventOpenLink: document.getElementById("event-open-link"),
  transcriptClose: document.getElementById("transcript-close"),
  botTitleBlock: document.getElementById("bot-title-block"),
  botNameLabel: document.getElementById("bot-name-label"),
  botStatusCaption: document.getElementById("bot-status-caption"),
  prevBotBtn: document.getElementById("prev-bot-btn"),
  nextBotBtn: document.getElementById("next-bot-btn"),
  tapToTypeBtn: document.getElementById("tap-to-type-btn"),
  typeForm: document.getElementById("type-form"),
  typeInput: document.getElementById("type-input"),
  actionChips: document.getElementById("action-chips"),
  rewriteChip: document.getElementById("rewrite-chip"),
  rewriteMenu: document.getElementById("rewrite-menu"),
  rewriteBack: document.getElementById("rewrite-back"),
  rewriteMine: document.getElementById("rewrite-mine"),
  rewriteEdit: document.getElementById("rewrite-edit"),
  settingsChip: document.getElementById("settings-chip"),
  collapsedMark: document.getElementById("collapsed-mark"),
  resultView: document.getElementById("result-view"),
  resultTitle: document.getElementById("result-title"),
  resultText: document.getElementById("result-text"),
  resultNotes: document.getElementById("result-notes"),
  resultCopy: document.getElementById("result-copy"),
  resultClose: document.getElementById("result-close"),
  resultReplace: document.getElementById("result-replace"),
  refineChips: document.getElementById("refine-chips"),
  resultFooter: document.getElementById("result-footer"),
  collapsedClock: document.getElementById("collapsed-clock"),
  collapsedActivity: document.getElementById("collapsed-activity"),
  collapsedActivityIcon: document.getElementById("collapsed-activity-icon"),
  collapsedActivityText: document.getElementById("collapsed-activity-text"),
  collapsedActivityMore: document.getElementById("collapsed-activity-more"),
  collapsedBoard: document.getElementById("collapsed-board"),
  collapsedBoardCount: document.getElementById("collapsed-board-count"),
  boardView: document.getElementById("board-view"),
  boardSummary: document.getElementById("board-summary"),
  boardRefresh: document.getElementById("board-refresh"),
  boardClose: document.getElementById("board-close"),
  boardList: document.getElementById("board-list"),
  collapsedMissed: document.getElementById("collapsed-missed"),
  collapsedMissedIcon: document.getElementById("collapsed-missed-icon"),
  collapsedMissedCount: document.getElementById("collapsed-missed-count"),
  missedView: document.getElementById("missed-view"),
  missedSummary: document.getElementById("missed-summary"),
  missedClear: document.getElementById("missed-clear"),
  missedClose: document.getElementById("missed-close"),
  missedList: document.getElementById("missed-list")
};

function findBot(botId) {
  return state.bots.find((b) => b.id === botId);
}

function getSelectedBot() {
  return state.bots.find((b) => b.id === state.selectedBotId) || state.bots[0] || null;
}

// Mirrors OpenMausBot's own per-bot color tokens (bots.json "color" field) so a bot's
// notch mark matches its icon color in the main app.
const BOT_COLORS = {
  cyan: "#22d3ee",
  orange: "#fb923c",
  pink: "#f472b6",
  green: "#4ade80",
  chrome: "#9ca3af",
  blue: "#5b8dee",
  purple: "#a78bfa",
  red: "#f87171",
  yellow: "#facc15"
};
const DEFAULT_BOT_COLOR = "#5b8dee";

function botColor(bot) {
  return BOT_COLORS[bot?.color] || DEFAULT_BOT_COLOR;
}

// ============================================================================
// NATIVE HIT-RECT SYNC
// ============================================================================
function reportHitRectToNative() {
  const rect = dom.pouch.getBoundingClientRect();
  const bot = getSelectedBot();
  postNativeMessage({
    type: "hitRect",
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    isOpen: state.expanded,
    isPassive: state.passive,
    isTyping: state.typing,
    status: state.status,
    botName: bot?.name || "MausBot"
  });
}

const resizeObserver = new ResizeObserver(() => reportHitRectToNative());
resizeObserver.observe(dom.pouch);

function setExpanded(expanded, { passive = false } = {}) {
  const next = Boolean(expanded);
  if (state.expanded === next) {
    if (next && !passive) takeKeyboard();
    return;
  }
  state.expanded = next;
  state.passive = next && passive;
  dom.pouch.dataset.expanded = String(next);
  if (next) {
    if (!passive) clearFinished();
    endPeek();
    refreshBootstrap();
    showDeferredReply();
    showUnread();
  } else {
    setTypingMode(false);
    closeResult();
    showRewriteMenu(false);
    closeView();
    renderUnread();
  }
  reportHitRectToNative();
  let steps = 0;
  const timer = setInterval(() => {
    reportHitRectToNative();
    if (++steps > 10) clearInterval(timer);
  }, 35);
}

// The user touched a notch that had opened by itself: from here on it may have the keyboard.
function takeKeyboard() {
  if (!state.passive) return;
  state.passive = false;
  clearFinished();
  reportHitRectToNative();
  showUnread();
}

function setTypingMode(typing, initialChar = "") {
  state.typing = Boolean(typing);
  dom.pouch.dataset.typing = String(state.typing);
  dom.tapToTypeBtn.hidden = state.typing;
  dom.typeForm.hidden = !state.typing;
  if (state.typing) {
    if (initialChar) {
      dom.typeInput.value = initialChar;
    }
    setTimeout(() => {
      dom.typeInput.focus();
      const len = dom.typeInput.value.length;
      dom.typeInput.setSelectionRange(len, len);
    }, 20);
  } else {
    dom.typeInput.blur();
  }
  reportHitRectToNative();
}

// ============================================================================
// RENDER & BOT SELECTION
// ============================================================================
function renderPouch() {
  const bot = getSelectedBot();
  dom.pouch.dataset.result = state.result && state.expanded ? "true" : "false";
  renderResult();
  renderTranscript();
  renderCalendar();
  renderBoard();
  renderMissed();
  renderStopArea();
  if (!bot) {
    dom.botNameLabel.textContent = "No bots yet. Add one in Settings.";
    dom.botNameLabel.hidden = false;
    renderUnread();
    dom.botStatusCaption.hidden = true;
    dom.pouch.dataset.status = "idle";
    document.documentElement.style.setProperty("--bot-ink", DEFAULT_BOT_COLOR);
    renderRewriteMenu();
    reportHitRectToNative();
    return;
  }

  document.documentElement.style.setProperty("--bot-ink", botColor(bot));
  dom.pouch.dataset.status = state.status;
  // A double-⌘ draft needs room to be read, so the pouch grows while one is showing.
  dom.pouch.dataset.draft = state.copyText && state.expanded ? "true" : "false";

  renderUnread();
  renderRewriteMenu();
  dom.botNameLabel.textContent = bot.name;
  // The identity bar at the top already shows the name; don't repeat it in the middle.
  dom.botNameLabel.hidden = true;
  dom.typeInput.placeholder = `Message ${bot.name}…`;

  if (state.statusCaption) {
    dom.botStatusCaption.textContent = state.statusCaption;
    dom.botStatusCaption.hidden = false;
    dom.botStatusCaption.title = state.status === "idle" ? "Click to copy" : "";
  } else {
    dom.botStatusCaption.hidden = true;
  }

  reportHitRectToNative();
}

async function selectBot(botId) {
  const bot = state.bots.find((b) => b.id === botId);
  if (!bot) return;
  state.selectedBotId = bot.id;
  state.status = "idle";
  state.statusCaption = "";
  state.copyText = "";
  stopReplyPoll();
  showWaiting();
  renderPouch();
  showUnread();
  if (state.view === "transcript") pollTranscriptOnce(bot.id);

  apiFetch("/api/select-bot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ botId: bot.id })
  }).catch(() => {});
}

function cycleBot(delta) {
  if (state.bots.length === 0) return;
  const idx = state.bots.findIndex((b) => b.id === state.selectedBotId);
  const nextIdx = (idx + delta + state.bots.length) % state.bots.length;
  selectBot(state.bots[nextIdx].id);
}

// ============================================================================
// SEND MESSAGE + POLL FOR REPLY
// ============================================================================
let activeReplyPoll = null;

// ============================================================================
// INBOUND EVENTS: server-sent events from the local bridge.
// The bridge polls pending bot threads in the background and (once the Bot API
// grows a push channel) relays /api/notify events, so replies that land while
// the notch is collapsed or closed show on it as a preview and a count.
// ============================================================================
let eventSource = null;

function connectEvents() {
  if (eventSource) return;
  const token = window.__MAUSBOT_NOTCH_AUTH_TOKEN;
  if (!token) return; // browser without token: preview mode, no events
  try {
    eventSource = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    eventSource.onmessage = (e) => {
      let evt;
      try {
        evt = JSON.parse(e.data);
      } catch {
        return;
      }
      handleServerEvent(evt);
    };
  } catch {
    eventSource = null;
  }
}

const STATUS_CAPTIONS = {
  working: "Working…",
  needs_approval: "Waiting on your approval…",
  needs_input: "Waiting on your input…",
  needs_permission: "Waiting on your permission…",
  completed: "Done",
  error: "The bot hit an error"
};

function handleServerEvent(evt) {
  if (!evt || typeof evt !== "object" || !evt.type) return;

  const isCurrent = evt.botId ? evt.botId === state.selectedBotId : true;
  const wasWaiting = Boolean(waitingSince(findBot(evt.botId)));
  const statusEnded = evt.type === "status" && (evt.status === "completed" || evt.status === "error");
  if (evt.type === "status" && !statusEnded) setWaiting(evt.botId, findBot(evt.botId)?.waitingSinceMs || Date.now());
  if (evt.type === "reply" || evt.type === "timeout" || statusEnded) setWaiting(evt.botId, null);
  if (evt.type === "reply" && wasWaiting) finishWork(evt.botId, evt.failed ? "failed" : "done");
  if (evt.type === "timeout" && wasWaiting) finishWork(evt.botId, "timeout");
  if (statusEnded && wasWaiting) finishWork(evt.botId, evt.status === "error" ? "failed" : "done");
  if (evt.type === "status" || evt.type === "reply" || evt.type === "timeout") renderUnread();

  // Don't let bot events overwrite an open result card or a draft being written.
  // A reply that lands meanwhile is shown when the card closes or the notch next opens.
  const draftToRead = state.copyText && state.expanded;
  if (isCurrent && (state.result || state.drafting || draftToRead)) {
    if (evt.type === "reply") state.deferredReplyBotId = evt.botId;
    if (evt.type !== "status" && evt.type !== "timeout") refreshBootstrap();
    return;
  }

  if (evt.type === "reply") {
    if (isCurrent) {
      state.copyText = ""; // the caption becomes the reply, so a click must not copy an old draft
      // Opening by itself must not take the keyboard from whatever the user is typing in.
      if (state.openOnReply && !state.expanded) setExpanded(true, { passive: true });
      pollTranscriptOnce(evt.botId);
    }
    // The unread count goes up, which previews the reply on a closed notch (noteUnread).
    refreshBootstrap();
  } else if (evt.type === "status" && isCurrent) {
    if (statusEnded) {
      // "completed" / "error" end the wait: the pouch goes back to idle and shows the outcome.
      state.status = "idle";
      state.statusCaption = evt.status === "error" ? STATUS_CAPTIONS.error : "";
      pollTranscriptOnce(evt.botId);
    } else {
      state.status = evt.status;
      state.statusCaption = STATUS_CAPTIONS[evt.status] || "Working…";
    }
    renderPouch();
  } else if (evt.type === "timeout" && isCurrent) {
    if (state.status !== "idle") {
      state.status = "idle";
      state.statusCaption = "";
      renderPouch();
    }
  } else if (evt.type === "hello" || evt.type === "settings" || evt.type === "resync") {
    refreshBootstrap();
  } else if (evt.type === "interruption") {
    if (evt.action === "missed") return setMissed({ count: evt.count });
    if (evt.action === "quiet") return setMissed({ quiet: evt.quiet });
    renderInterruption(evt);
  }
}

// The bridge's interruption engine (interruptions.mjs) ranks previews the way
// Glance does — passive to urgent, with preemption and expiry. Only urgent ones
// (a bot waiting on you) may take over the pouch; the rest keep their quiet
// previews. Acking frees the engine so the next event can show.
function renderInterruption(evt) {
  const item = evt.item;
  if (!item || evt.action !== "show") return;
  // Only urgent ones (a bot waiting on you) change the pouch. Every urgent one is acked once it is
  // reflected here: for another bot, its waiting state already shows on the closed notch, and an
  // unacked urgent item would otherwise hold the engine (it never expires on its own).
  if (item.priority !== "urgent") return;
  const own = item.botId === state.selectedBotId;
  if (own && !(state.result || state.drafting || state.copyText)) {
    state.status = item.kind;
    state.statusCaption = STATUS_CAPTIONS[item.kind] || "Needs your attention";
    renderPouch();
  }
  apiFetch("/api/interruption/ack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ botId: item.botId })
  }).catch(() => {});
}

function showDeferredReply() {
  const botId = state.deferredReplyBotId;
  if (!botId || state.result || state.drafting) return;
  state.deferredReplyBotId = null;
  if (botId !== state.selectedBotId) return;
  state.copyText = "";
  pollTranscriptOnce(botId);
}

function stopReplyPoll() {
  if (activeReplyPoll) {
    clearInterval(activeReplyPoll);
    activeReplyPoll = null;
  }
}

async function sendMessage(text) {
  const bot = getSelectedBot();
  if (!bot) return;

  cancelDraft();
  stopReplyPoll();
  const startedMs = Date.now();
  state.sends[bot.id] = startedMs;
  state.copyText = "";
  state.status = "sending";
  state.statusCaption = "Sending…";
  renderPouch();
  if (state.view === "transcript") pollTranscriptOnce(bot.id);

  let sendRes;
  try {
    sendRes = await apiFetch(`/api/bot/${encodeURIComponent(bot.id)}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    }).then((r) => r.json());
  } catch (err) {
    sendRes = { ok: false, error: err.message };
  }
  // Stopped, or another message was sent to this bot meanwhile: this answer is no longer wanted.
  if (state.sends[bot.id] !== startedMs) return;
  delete state.sends[bot.id];
  if (sendRes.status === "stopped") return;
  const stillWorking = sendRes.ok && sendRes.status !== "done" && sendRes.status !== "error";
  if (stillWorking) setWaiting(bot.id, startedMs);
  else finishWork(bot.id, sendRes.ok && sendRes.status === "done" ? "done" : "failed");
  // The user moved on to another bot: its reply shows up there as unread.
  if (state.selectedBotId !== bot.id) {
    refreshBootstrap();
    return;
  }
  // They opened a result card or a draft instead: the reply shows when that closes.
  if (isBusyWithText()) {
    state.deferredReplyBotId = bot.id;
    refreshBootstrap();
    return;
  }

  if (!sendRes.ok) {
    state.status = "error";
    state.statusCaption = sendRes.error || "Failed to send";
    renderPouch();
    return;
  }

  if (!stillWorking) {
    await pollTranscriptOnce(bot.id);
    return;
  }

  state.status = sendRes.status; // "working" | "needs_approval" | …
  state.statusCaption = STATUS_CAPTIONS[sendRes.status] || "Working…";
  renderPouch();

  startReplyPoll(bot.id);
}

function startReplyPoll(targetBotId) {
  stopReplyPoll();
  let attempts = 0;
  activeReplyPoll = setInterval(async () => {
    attempts++;
    if (state.selectedBotId !== targetBotId) {
      stopReplyPoll();
      return;
    }
    const stillPending = await pollTranscriptOnce(targetBotId);
    if (!stillPending || attempts > 100) {
      stopReplyPoll();
    }
  }, 2000);
}

// Fetches the latest transcript; returns true while the bridge still reports a pending reply.
async function pollTranscriptOnce(botId) {
  try {
    const res = await apiFetch(`/api/bot/${encodeURIComponent(botId)}/transcript`).then((r) => r.json());
    if (!res.ok) return false;
    if (state.selectedBotId !== botId) return res.pending;

    state.transcript = { botId, entries: res.entries };
    const last = res.entries[res.entries.length - 1];
    const bot = findBot(botId);
    if (bot) {
      const before = bot.unreadCount || 0;
      bot.unreadCount = res.entries.filter((e) => e.unread).length;
      bot.lastReplyPreview = res.entries.findLast((e) => e.role === "assistant")?.text.replace(/\s+/g, " ").trim().slice(0, 80) || "";
      noteUnread(bot, before);
      if (!res.pending && !res.sending && bot.waitingSinceMs) {
        bot.waitingSinceMs = null;
        if (!state.sends[botId]) finishWork(botId, res.entries.findLast((e) => e.role === "assistant")?.error ? "failed" : "done");
      }
    }
    if (last && last.role === "assistant" && !res.sending && !isBusyWithText()) {
      state.status = res.pending ? "working" : "idle";
      state.statusCaption = last.text;
    }
    renderPouch();
    markShownAsRead(botId, last);
    return res.pending;
  } catch {
    return true;
  }
}

// ============================================================================
// UNREAD REPLIES
// ============================================================================
// A result card or a draft is on screen: a bot's reply must not overwrite it.
function isBusyWithText() {
  return Boolean(state.result || state.drafting || (state.copyText && state.expanded));
}

function showUnread() {
  const bot = getSelectedBot();
  if (bot?.unreadCount && state.expanded && !isBusyWithText()) pollTranscriptOnce(bot.id);
}

// Only what the user can be looking at counts as read: an open notch that they opened or touched.
function markShownAsRead(botId, last) {
  const bot = findBot(botId);
  if (!last || !bot?.unreadCount || !state.expanded || state.passive || isBusyWithText()) return;
  apiFetch(`/api/bot/${encodeURIComponent(botId)}/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lastMessageId: last.id })
  })
    .then((r) => r.json())
    .then((res) => {
      if (!res.ok) return;
      bot.unreadCount = res.unreadCount;
      refreshBootstrap();
    })
    .catch(() => {});
}

// A new reply is previewed on the closed notch for a moment, whichever bot it came from. It stays
// closed: the count, the preview or the bot's dot is there until the reply is opened.
const PEEK_MS = 7000;
let peekTimer = null;

function noteUnread(bot, before) {
  if (bot.unreadCount <= before || state.expanded) return;
  clearTimeout(peekTimer);
  state.peekBotId = bot.id;
  peekTimer = setTimeout(endPeek, PEEK_MS);
}

function endPeek() {
  clearTimeout(peekTimer);
  if (!state.peekBotId) return;
  state.peekBotId = null;
  renderPouch();
}

// The closed notch shows the previewed bot for a moment, otherwise the selected one.
// While a bot works, the closed notch shows that bot instead (see renderActivity).
function renderUnread() {
  const peeking = state.expanded ? null : findBot(state.peekBotId);
  const active = renderActivity();
  renderBoardBadge();
  renderMissedBadge();
  const bot = peeking || active || getSelectedBot();
  const ownColor = bot && bot !== getSelectedBot();
  const count = bot?.unreadCount || 0;
  dom.pouch.dataset.unread = String(count > 0);
  dom.pouch.dataset.peek = String(Boolean(peeking));
  dom.collapsedName.textContent = bot?.name || "MausBot Notch";
  dom.collapsedMark.style.background = ownColor ? botColor(bot) : "";
  dom.collapsedUnread.style.background = ownColor ? botColor(bot) : "";
  dom.collapsedUnread.hidden = count === 0;
  dom.collapsedUnread.textContent = count > 99 ? "99+" : String(count);
  dom.collapsedPreview.hidden = count === 0;
  dom.collapsedPreview.textContent = bot?.lastReplyPreview || "";
  dom.collapsedOthers.replaceChildren(
    ...state.bots
      .filter((b) => b !== bot && b.unreadCount)
      .map((b) => {
        const dot = document.createElement("span");
        dot.style.background = botColor(b);
        dot.title = `${b.name}: ${b.unreadCount} unread`;
        return dot;
      })
  );
}

// ============================================================================
// LIVE PROGRESS ON THE CLOSED NOTCH
// "<Bot> working · N min" with a spinner while any bot owes a reply (the one asked most
// recently, plus "+N" for the others), then ✅ or ⚠️ for the last one to finish. ✅ goes
// away when the notch is opened or after DONE_SHOW_MS; ⚠️ stays until the notch is opened.
// ============================================================================
const DONE_SHOW_MS = 2 * 60 * 1000;
const ACTIVITY_LABELS = { done: ["✅", "done"], failed: ["⚠️", "failed"], timeout: ["⚠️", "timed out"] };
let activityTimer = null;

function finishWork(botId, outcome) {
  if (!findBot(botId) || state.stopping.has(botId)) return;
  state.finished[botId] = { outcome, atMs: Date.now() };
}

function clearFinished() {
  if (Object.keys(state.finished).length === 0) return;
  state.finished = {};
  renderUnread();
}

function formatMinutes(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  return minutes < 1 ? "<1 min" : `${minutes} min`;
}

// Draws the activity on the closed notch and returns the bot it is about, if any.
function renderActivity() {
  const now = Date.now();
  const working = state.bots.filter((b) => waitingSince(b)).sort((a, b) => waitingSince(b) - waitingSince(a));
  for (const b of working) delete state.finished[b.id];
  let finished = null;
  for (const [id, f] of Object.entries(state.finished)) {
    const bot = findBot(id);
    if (!bot || (f.outcome === "done" && now - f.atMs > DONE_SHOW_MS)) {
      delete state.finished[id];
    } else if (!finished || f.atMs > finished.atMs) {
      finished = { bot, ...f };
    }
  }

  const kind = state.expanded ? "none" : working.length ? "working" : finished ? finished.outcome : "none";
  const bot = kind === "working" ? working[0] : kind === "none" ? null : finished.bot;
  dom.pouch.dataset.activity = kind;
  dom.collapsedActivity.hidden = kind === "none";
  dom.collapsedActivity.style.setProperty("--activity-ink", bot ? botColor(bot) : "");
  if (kind === "working") {
    dom.collapsedActivityIcon.textContent = "";
    dom.collapsedActivityText.textContent = `working · ${formatMinutes(now - waitingSince(bot))}`;
    dom.collapsedActivityMore.hidden = working.length < 2;
    dom.collapsedActivityMore.textContent = `+${working.length - 1}`;
    dom.collapsedActivity.title = working.map((b) => `${b.name} working · ${formatMinutes(now - waitingSince(b))}`).join("\n");
  } else if (bot) {
    const [icon, text] = ACTIVITY_LABELS[kind];
    dom.collapsedActivityIcon.textContent = icon;
    dom.collapsedActivityText.textContent = text;
    dom.collapsedActivityMore.hidden = true;
    dom.collapsedActivity.title = `${bot.name}: ${text}`;
  }

  // Ticks only while something on the closed notch can change with time.
  const ticking = kind === "working" || kind === "done";
  if (ticking && !activityTimer) activityTimer = setInterval(renderUnread, 1000);
  if (!ticking && activityTimer) {
    clearInterval(activityTimer);
    activityTimer = null;
  }
  return bot;
}

// ============================================================================
// WAITING FOR A REPLY: elapsed time + stop
// ============================================================================
function setWaiting(botId, sinceMs) {
  const bot = findBot(botId);
  if (bot) bot.waitingSinceMs = sinceMs;
}

function waitingSince(bot) {
  return bot ? state.sends[bot.id] || bot.waitingSinceMs : null;
}

// Coming back to a bot that still owes a reply.
function showWaiting() {
  const bot = getSelectedBot();
  if (!waitingSince(bot) || isBusyWithText()) return;
  state.status = "working";
  state.statusCaption = "Working…";
  if (!state.sends[bot.id]) startReplyPoll(bot.id);
}

let elapsedTimer = null;

function renderStopArea() {
  const since = waitingSince(getSelectedBot());
  const show = Boolean(since) && state.expanded && !state.result && !state.drafting;
  dom.stopArea.hidden = !show;
  if (show) {
    const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
    dom.stopElapsed.textContent = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    elapsedTimer ??= setInterval(renderStopArea, 1000);
  } else if (elapsedTimer) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
}

async function stopWaiting() {
  const bot = getSelectedBot();
  if (!bot) return;
  dom.stopBtn.disabled = true;
  state.stopping.add(bot.id);
  const res = await apiFetch(`/api/bot/${encodeURIComponent(bot.id)}/stop`, { method: "POST" })
    .then((r) => r.json())
    .catch((err) => ({ ok: false, error: err.message }));
  dom.stopBtn.disabled = false;
  if (res.ok) {
    delete state.sends[bot.id];
    setWaiting(bot.id, null);
    delete state.finished[bot.id];
  }
  state.stopping.delete(bot.id);
  if (state.selectedBotId !== bot.id) return;
  if (res.ok) stopReplyPoll();
  state.status = res.ok ? "idle" : "error";
  state.statusCaption = res.ok
    ? `Stopped waiting. ${bot.name} may still finish this in OpenMausBot.`
    : res.error || "Couldn't stop waiting.";
  renderPouch();
}

dom.stopBtn.addEventListener("click", stopWaiting);

// ============================================================================
// TRANSCRIPT
// ============================================================================
function openTranscript() {
  const bot = getSelectedBot();
  if (!bot) return;
  state.view = "transcript";
  dom.transcriptList.dataset.shown = "";
  renderPouch();
  pollTranscriptOnce(bot.id);
}

function closeView() {
  if (state.view === "default") return;
  state.view = "default";
  renderPouch();
}

function formatTime(ms) {
  const date = new Date(ms);
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

// Collapsed pill clock: shows current time, updates once per minute.
function renderClock() {
  const now = new Date();
  dom.collapsedClock.textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function transcriptSpeaker(entry) {
  return entry.role === "user" ? "You" : getSelectedBot()?.name || "Bot";
}

function copyFrom(button, text) {
  postNativeMessage({ type: "copyToClipboard", text });
  const label = button.textContent;
  if (label === "Copied") return;
  button.textContent = "Copied";
  setTimeout(() => (button.textContent = label), 900);
}

function transcriptRow(entry) {
  const row = document.createElement("div");
  row.className = `transcript-msg${entry.role === "user" ? " user" : ""}${entry.unread ? " unread" : ""}`;
  const meta = document.createElement("div");
  meta.className = "transcript-meta";
  const label = document.createElement("span");
  label.textContent = `${transcriptSpeaker(entry)} · ${formatTime(entry.timestampMs)}`;
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "result-btn";
  copy.textContent = "Copy";
  copy.addEventListener("click", () => copyFrom(copy, entry.text));
  meta.append(label, copy);
  const text = document.createElement("div");
  text.className = "transcript-text";
  text.textContent = entry.text;
  row.append(meta, text);
  return row;
}

// The view on screen right now: a result card covers whichever one is open.
function shownView() {
  return state.expanded && !state.result ? state.view : "default";
}

function renderTranscript() {
  const bot = getSelectedBot();
  const show = shownView() === "transcript";
  dom.transcriptView.hidden = !show;
  dom.pouch.dataset.view = shownView();
  if (!show) return;
  const entries = state.transcript.botId === bot?.id ? state.transcript.entries : [];
  dom.transcriptCopy.disabled = entries.length === 0;
  // Rebuilt only when something changed, so reading back and selecting text aren't interrupted.
  const list = dom.transcriptList;
  const key = `${bot?.id} ${entries.map((e) => `${e.id}${e.unread ? "*" : ""}`).join(" ")}`;
  if (list.dataset.shown === key) return;
  const sameBot = list.dataset.shown.startsWith(`${bot?.id} `);
  const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const { scrollTop } = list;
  list.dataset.shown = key;
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "transcript-empty";
    empty.textContent = `No messages with ${bot?.name || "this bot"} yet.`;
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...entries.map(transcriptRow));
  list.scrollTop = sameBot && !atEnd ? scrollTop : list.scrollHeight;
}

dom.transcriptChip.addEventListener("click", openTranscript);
dom.transcriptClose.addEventListener("click", closeView);
dom.transcriptCopy.addEventListener("click", () => {
  const text = state.transcript.entries
    .map((e) => `[${transcriptSpeaker(e)} · ${formatTime(e.timestampMs)}]\n${e.text}`)
    .join("\n\n");
  if (text) copyFrom(dom.transcriptCopy, text);
});

// ============================================================================
// CALENDAR: the native side reads one day of the Mac's calendars and answers with "calendarDay".
// ============================================================================
// Local calendar day, not UTC: in the evening toISOString() is already on tomorrow.
function localDay(date) {
  const two = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

// The day `delta` days after `day`. Noon, so a clock change can't move it to another day.
function dayAfter(day, delta) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + delta);
  return localDay(date);
}

function dayLabel(day) {
  const today = localDay(new Date());
  const label = new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  const near = { [dayAfter(today, -1)]: "Yesterday", [today]: "Today", [dayAfter(today, 1)]: "Tomorrow" }[day];
  return near ? `${near} · ${label}` : label;
}

function showCalendarDay(date) {
  state.view = "calendar";
  state.calendar = { date, status: "loading", events: [], error: "", openId: null, linkError: "" };
  if (isNativeHost) postNativeMessage({ type: "calendarDay", date });
  else Object.assign(state.calendar, { status: "error", error: "The calendar only shows in the notch app." });
  renderPouch();
}

function stepCalendar(delta) {
  showCalendarDay(dayAfter(state.calendar.date, delta));
}

function eventTime(event) {
  if (event.allDay) return "All day";
  const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (event.startMs === null) return `Until ${time(event.endMs)}`;
  if (event.endMs === null) return `From ${time(event.startMs)}`;
  return event.endMs === event.startMs ? time(event.startMs) : `${time(event.startMs)} – ${time(event.endMs)}`;
}

function calendarRow(event) {
  const row = document.createElement("div");
  row.className = "calendar-event";
  row.style.setProperty("--calendar-color", event.color);
  const open = document.createElement("button");
  open.type = "button";
  open.className = "calendar-event-open";
  open.title = "Show details";
  open.addEventListener("click", () => openEvent(event.id));
  for (const [name, text] of [["time", eventTime(event)], ["title", event.title || "Untitled"], ["name", event.calendar]]) {
    const part = document.createElement("div");
    part.className = `calendar-event-${name}`;
    part.textContent = text;
    open.append(part);
  }
  row.append(open);
  if (event.link?.join) {
    const join = document.createElement("button");
    join.type = "button";
    join.className = "chip chip-primary calendar-event-join";
    join.textContent = "Join";
    join.title = `Join on ${event.link.label}`;
    join.addEventListener("click", () => openEventLink(event.id));
    row.append(join);
  }
  return row;
}

function openEvent(id, linkError = "") {
  Object.assign(state.calendar, { openId: id, linkError });
  renderPouch();
}

function shownEvent() {
  return state.calendar.events.find((event) => event.id === state.calendar.openId);
}

// The native side keeps the addresses and opens this event's; on success it closes the notch.
function openEventLink(id) {
  postNativeMessage({ type: "openEventLink", id });
}

// Esc: from an event back to its day, from there to the buttons.
function leaveView() {
  if (shownView() === "calendar" && shownEvent()) openEvent(null);
  else closeView();
}

// When the whole event is, which can be more than the day it is listed on.
function eventSpan(event) {
  const day = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
  const format = new Intl.DateTimeFormat([], event.wholeDays ? day : { ...day, hour: "numeric", minute: "2-digit" });
  const span = format.formatRange(event.fromMs, event.toMs);
  return event.wholeDays ? `${span} · All day` : span;
}

// Invitations often carry HTML. It is parsed in a document that runs and loads nothing, for its text only.
function plainNotes(notes) {
  if (!/<(a|b|br|div|html|i|li|p|span|table|u|ul)\b/i.test(notes)) return notes.trim();
  const doc = new DOMParser().parseFromString(notes, "text/html");
  doc.querySelectorAll("script, style").forEach((el) => el.remove());
  doc.querySelectorAll("br, p, div, li, tr").forEach((el) => el.before("\n"));
  return doc.body.textContent.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function eventDetails(event) {
  const title = document.createElement("div");
  title.className = "event-detail-title";
  title.textContent = event.title || "Untitled";
  const people = event.people.map((p) => `${p.name || "Someone"}${p.me ? " (you)" : ""}${p.reply ? ` · ${p.reply}` : ""}`);
  const lines = [
    ["When", eventSpan(event)],
    ["Repeats", event.repeats],
    ["Where", event.location],
    ["Calendar", event.calendar],
    ["Organizer", event.organizer],
    ["People", people.join("\n")],
    ["Notes", plainNotes(event.notes)]
  ].filter(([, text]) => text);
  return [title, ...lines.flatMap(([label, text]) => [["label", label], ["text", text]]).map(([name, text]) => {
    const part = document.createElement("div");
    part.className = `event-detail-${name}`;
    part.textContent = text;
    return part;
  })];
}

function renderEvent(event) {
  dom.eventOpenLink.hidden = !event?.link;
  if (!event) return;
  dom.eventOpenLink.textContent = event.link?.join ? `Join on ${event.link.label}` : `Open ${event.link?.label}`;
  // Rebuilt only when something changed, so reading and selecting text aren't interrupted.
  const key = JSON.stringify([event, state.calendar.linkError]);
  if (dom.eventDetail.dataset.shown === key) return;
  dom.eventDetail.dataset.shown = key;
  dom.eventDetail.style.setProperty("--calendar-color", event.color);
  dom.eventDetail.replaceChildren(...eventDetails(event));
  if (state.calendar.linkError) {
    const error = document.createElement("div");
    error.className = "event-detail-error";
    error.textContent = state.calendar.linkError;
    dom.eventDetail.prepend(error);
  }
  dom.eventDetail.scrollTop = 0;
}

function renderCalendar() {
  const show = shownView() === "calendar";
  dom.calendarView.hidden = !show;
  if (!show) return;
  const { date, status, events, error } = state.calendar;
  dom.calendarDate.textContent = dayLabel(date);
  const event = shownEvent();
  dom.calendarToday.hidden = Boolean(event) || date === localDay(new Date());
  dom.calendarPrev.hidden = dom.calendarNext.hidden = dom.calendarList.hidden = Boolean(event);
  dom.eventBack.hidden = dom.eventDetail.hidden = !event;
  dom.calendarPrivacy.hidden = status !== "denied";
  renderEvent(event);
  // Rebuilt only when something changed, so scrolling isn't interrupted.
  const key = JSON.stringify([date, status, events, error]);
  if (dom.calendarList.dataset.shown === key) return;
  dom.calendarList.dataset.shown = key;
  if (status === "ok" && events.length > 0) {
    dom.calendarList.replaceChildren(...events.map(calendarRow));
    dom.calendarList.scrollTop = 0;
    return;
  }
  const message = document.createElement("div");
  message.className = "transcript-empty";
  message.textContent = {
    ok: "Nothing on this day.",
    loading: "Reading your calendar…",
    denied: "MausBot Notch isn't allowed to see your calendar. Turn on Full Access for it under Calendars."
  }[status] || error || "Couldn't read your calendar.";
  dom.calendarList.replaceChildren(message);
}

dom.calendarChip.addEventListener("click", () => showCalendarDay(localDay(new Date())));
dom.calendarToday.addEventListener("click", () => showCalendarDay(localDay(new Date())));
dom.calendarPrev.addEventListener("click", () => stepCalendar(-1));
dom.calendarNext.addEventListener("click", () => stepCalendar(1));
dom.calendarClose.addEventListener("click", closeView);
dom.eventBack.addEventListener("click", () => openEvent(null));
dom.eventOpenLink.addEventListener("click", () => openEventLink(state.calendar.openId));
dom.calendarPrivacy.addEventListener("click", () => postNativeMessage({ type: "openCalendarPrivacy" }));

// ============================================================================
// PROJECTS BOARD: "⚠️ N Needs you" on the closed notch; tap it for the cards with Approve.
// The bridge reads the board (GET /api/board) about every 30 s. A board that doesn't answer
// just hides the badge. Approve takes a second tap because it starts bot work.
// ============================================================================
const BOARD_POLL_MS = 30_000;
const BOARD_CONFIRM_MS = 5000;
const BOARD_STATUS_LABELS = { blocked: "Needs you", pending: "Pending approval" };
let boardConfirmTimer = null;
let boardReading = null;

function refreshBoard() {
  boardReading ??= apiFetch("/api/board")
    .then((r) => r.json())
    .catch((err) => ({ ok: false, error: err.message }))
    .then((data) => {
      const board = state.board;
      if (data.ok && Array.isArray(data.cards)) {
        Object.assign(board, { status: "ok", needsYou: data.needsYou || 0, cards: data.cards, error: "" });
        const ids = new Set(data.cards.map((c) => c.id));
        if (!ids.has(board.confirmId)) board.confirmId = null;
        for (const id of Object.keys(board.errors)) if (!ids.has(id)) delete board.errors[id];
      } else {
        Object.assign(board, { status: "error", needsYou: 0, error: data.error || "Couldn't read the board." });
      }
    })
    .finally(() => {
      boardReading = null;
      renderBoardBadge();
      renderBoard();
    });
  return boardReading;
}

function renderBoardBadge() {
  const count = state.board.needsYou;
  const show = !state.expanded && count > 0;
  dom.pouch.dataset.board = String(show);
  dom.collapsedBoard.hidden = !show;
  dom.collapsedBoardCount.textContent = count > 99 ? "99+" : String(count);
  dom.collapsedBoard.title = `${count} card${count === 1 ? "" : "s"} on the projects board need${count === 1 ? "s" : ""} you`;
}

function openBoard() {
  state.view = "board";
  state.board.confirmId = null;
  dom.boardList.dataset.shown = "";
  if (!state.expanded) setExpanded(true);
  renderPouch();
  refreshBoard();
}

function boardRow(card) {
  const board = state.board;
  const row = document.createElement("div");
  row.className = "board-card";
  row.dataset.status = card.status;
  row.dataset.id = card.id;
  const title = document.createElement("span");
  title.className = "board-card-title";
  title.textContent = card.title;
  const meta = document.createElement("span");
  meta.className = "board-card-meta";
  meta.textContent = [BOARD_STATUS_LABELS[card.status] || card.status, card.project, card.priority === "high" ? "high priority" : ""].filter(Boolean).join(" · ");
  row.append(title, meta);
  if (card.note) {
    const note = document.createElement("span");
    note.className = "board-card-note";
    note.textContent = card.noteBy ? `${card.noteBy}: ${card.note}` : card.note;
    row.append(note);
  }
  const approve = document.createElement("button");
  approve.type = "button";
  approve.className = "chip chip-primary board-approve";
  const confirming = board.confirmId === card.id;
  approve.dataset.confirm = String(confirming);
  approve.disabled = Boolean(board.busyId);
  approve.textContent = board.busyId === card.id ? "Approving…" : confirming ? "Confirm: start work" : "Approve";
  approve.title = confirming ? "Tap again: the board sends this card to MausBot and bot work starts" : "Approve this card (asks once more)";
  approve.addEventListener("click", () => tapApprove(card.id));
  row.append(approve);
  if (board.errors[card.id]) {
    const error = document.createElement("span");
    error.className = "board-card-error";
    error.textContent = `⚠️ ${board.errors[card.id]}`;
    row.append(error);
  }
  return row;
}

async function tapApprove(id) {
  const board = state.board;
  if (board.busyId) return;
  clearTimeout(boardConfirmTimer);
  if (board.confirmId !== id) {
    board.confirmId = id;
    delete board.errors[id];
    boardConfirmTimer = setTimeout(() => {
      if (board.confirmId === id) board.confirmId = null;
      renderBoard();
    }, BOARD_CONFIRM_MS);
    return renderBoard();
  }
  board.confirmId = null;
  board.busyId = id;
  renderBoard();
  const res = await apiFetch("/api/board/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id })
  })
    .then((r) => r.json())
    .catch((err) => ({ ok: false, error: err.message }));
  board.busyId = null;
  if (!res.ok) board.errors[id] = res.error || "The board didn't approve this card.";
  await refreshBoard();
}

function renderBoard() {
  const show = shownView() === "board";
  dom.boardView.hidden = !show;
  if (!show) return;
  const { status, cards, error, needsYou, confirmId, busyId, errors } = state.board;
  const pending = cards.length - needsYou;
  dom.boardSummary.textContent = status === "ok" ? `${needsYou} need${needsYou === 1 ? "s" : ""} you · ${pending} pending` : "";
  dom.boardRefresh.disabled = Boolean(boardReading);
  // Rebuilt only when something changed, so a tap isn't lost to a redraw.
  const key = JSON.stringify([status, error, cards, confirmId, busyId, errors]);
  if (dom.boardList.dataset.shown === key) return;
  dom.boardList.dataset.shown = key;
  if (status === "ok" && cards.length) return dom.boardList.replaceChildren(...cards.map(boardRow));
  const message = document.createElement("div");
  message.className = "transcript-empty";
  message.textContent = status === "loading" ? "Reading the board…" : status === "error" ? error : "Nothing on the board needs you.";
  dom.boardList.replaceChildren(message);
}

dom.collapsedBoard.addEventListener("click", (e) => {
  e.stopPropagation();
  openBoard();
});
dom.boardRefresh.addEventListener("click", () => refreshBoard());
dom.boardClose.addEventListener("click", closeView);

// ============================================================================
// MISSED PREVIEWS: what the interruption engine couldn't show — bumped by a
// more urgent one and expired while waiting, or held back during Focus /
// screen sharing. Opening a bot (here or anywhere) reads its entries.
// ============================================================================
const MISSED_KIND_LABELS = {
  reply: "Replied",
  timeout: "Stopped waiting",
  needs_approval: "Waited on your approval",
  needs_input: "Waited on your input",
  needs_permission: "Waited on your permission",
  completed: "Done",
  error: "Hit an error"
};

function setMissed({ count, quiet }) {
  const missed = state.missed;
  const before = missed.count;
  if (typeof count === "number") missed.count = count;
  if (typeof quiet === "boolean") missed.quiet = quiet;
  renderMissedBadge();
  if (shownView() !== "missed") return;
  if (missed.count !== before) loadMissed();
  else renderMissed();
}

function renderMissedBadge() {
  const { count, quiet } = state.missed;
  const show = !state.expanded && (count > 0 || quiet);
  dom.pouch.dataset.missed = String(show);
  dom.collapsedMissed.hidden = !show;
  dom.collapsedMissedIcon.textContent = quiet ? "🌙" : "🔕";
  dom.collapsedMissedCount.textContent = count > 0 ? (count > 99 ? "99+" : String(count)) : "";
  dom.collapsedMissed.title = [
    quiet ? "Focus or screen sharing: quiet previews wait here" : "",
    count > 0 ? `${count} missed preview${count === 1 ? "" : "s"}` : ""
  ].filter(Boolean).join(" · ");
}

function loadMissed() {
  state.missed.status = state.missed.items.length ? state.missed.status : "loading";
  return apiFetch("/api/missed")
    .then((r) => r.json())
    .catch(() => ({ ok: false }))
    .then((data) => {
      if (data.ok && Array.isArray(data.items)) {
        Object.assign(state.missed, { status: "ok", items: data.items, count: data.items.length, quiet: Boolean(data.quiet) });
      } else {
        state.missed.status = "error";
      }
      renderMissedBadge();
      renderMissed();
    });
}

function openMissed() {
  state.view = "missed";
  dom.missedList.dataset.shown = "";
  if (!state.expanded) setExpanded(true);
  renderPouch();
  loadMissed();
}

function missedRow(item) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "missed-item";
  row.dataset.priority = item.priority;
  const title = document.createElement("span");
  title.className = "missed-item-title";
  title.textContent = `${item.botName} · ${MISSED_KIND_LABELS[item.kind] || item.kind}`;
  const time = document.createElement("span");
  time.className = "missed-item-time";
  time.textContent = new Date(item.atMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  row.append(title, time);
  const detail = item.payload?.preview || item.payload?.note || (item.reason === "quiet" ? "Held during Focus" : "");
  if (detail) {
    const span = document.createElement("span");
    span.className = "missed-item-detail";
    span.textContent = detail;
    row.append(span);
  }
  // Opening the bot reads every missed entry for it (the bridge clears them on select).
  row.addEventListener("click", () => {
    closeView();
    selectBot(item.botId).then(() => loadMissed());
  });
  return row;
}

function renderMissed() {
  const show = shownView() === "missed";
  dom.missedView.hidden = !show;
  if (!show) return;
  const { status, items, quiet } = state.missed;
  dom.missedSummary.textContent = quiet ? "Focus on: quiet previews wait here" : "";
  dom.missedClear.disabled = items.length === 0;
  const key = JSON.stringify([status, items.map((i) => i.id), quiet]);
  if (dom.missedList.dataset.shown === key) return;
  dom.missedList.dataset.shown = key;
  if (status === "ok" && items.length) return dom.missedList.replaceChildren(...items.map(missedRow));
  const message = document.createElement("div");
  message.className = "transcript-empty";
  message.textContent = status === "loading" ? "Reading…" : status === "error" ? "Couldn't read the missed list." : "Nothing missed.";
  dom.missedList.replaceChildren(message);
}

dom.collapsedMissed.addEventListener("click", (e) => {
  e.stopPropagation();
  openMissed();
});
dom.missedClear.addEventListener("click", async () => {
  await apiFetch("/api/missed/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
  loadMissed();
});
dom.missedClose.addEventListener("click", closeView);

// ← and →: another day in the calendar (← goes back from an event), another bot everywhere else.
function arrow(delta) {
  if (shownView() === "board" || shownView() === "missed") return;
  if (shownView() === "calendar" && shownEvent()) {
    if (delta < 0) openEvent(null);
  } else if (shownView() === "calendar") stepCalendar(delta);
  else cycleBot(delta);
}

// ============================================================================
// EVENTS & SHORTCUTS
// ============================================================================

dom.pouch.addEventListener("pointerdown", takeKeyboard, true);

// Collapsed: click to expand. Expanded: click is disabled via pointer-events:none in CSS.
dom.collapsedBar.addEventListener("click", () => {
  if (!state.expanded) openByUser();
});

// Opening while a reply is previewed opens the bot it came from.
function openByUser() {
  if (state.peekBotId && state.peekBotId !== state.selectedBotId) selectBot(state.peekBotId);
  setExpanded(true);
}

// Double-tap the identity bar or title block while expanded collapses the notch.
function collapseOnDoubleTap() {
  if (!state.expanded || state.typing) return;
  setExpanded(false);
}
dom.collapsedBar.addEventListener("dblclick", collapseOnDoubleTap);
dom.botTitleBlock.addEventListener("dblclick", collapseOnDoubleTap);

// Click the status caption (the bot's answer) to copy it, so it can be pasted into Mail, Slack, etc.
let copiedFlashTimer = null;
dom.botStatusCaption.addEventListener("click", (e) => {
  e.stopPropagation();
  const text = (state.copyText || dom.botStatusCaption.textContent).trim();
  if (!text || state.status !== "idle") return;
  postNativeMessage({ type: "copyToClipboard", text });
  const original = text;
  dom.botStatusCaption.textContent = "Copied";
  clearTimeout(copiedFlashTimer);
  copiedFlashTimer = setTimeout(() => {
    if (dom.botStatusCaption.textContent === "Copied") dom.botStatusCaption.textContent = original;
  }, 900);
});

dom.prevBotBtn.addEventListener("pointerdown", (e) => {
  if (state.typing) e.preventDefault();
});

dom.prevBotBtn.addEventListener("click", () => {
  cycleBot(-1);
});

dom.nextBotBtn.addEventListener("pointerdown", (e) => {
  if (state.typing) e.preventDefault();
});

dom.nextBotBtn.addEventListener("click", () => {
  cycleBot(1);
});

dom.tapToTypeBtn.addEventListener("click", () => {
  setTypingMode(true);
});

dom.typeInput.addEventListener("blur", () => {
  if (dom.typeInput.value.trim().length === 0) {
    setTypingMode(false);
  }
});

dom.typeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = dom.typeInput.value.trim();
  dom.typeInput.value = "";
  setTypingMode(false);
  if (!text) return;
  sendMessage(text);
});

window.addEventListener("keydown", (e) => {
  if (!state.expanded) return;

  if (state.result) {
    if (e.key === "Escape") closeResult();
    return;
  }

  if (e.key === "Escape") {
    if (state.typing) {
      dom.typeInput.value = "";
      setTypingMode(false);
      return;
    }
    if (state.view !== "default") {
      leaveView();
      return;
    }
    setExpanded(false);
    return;
  }

  if (state.typing) return;

  if (e.key === "ArrowLeft") {
    e.preventDefault();
    arrow(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    arrow(1);
  } else if (!["calendar", "board", "missed"].includes(shownView()) && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    setTypingMode(true, e.key);
  }
});

// ============================================================================
// DOUBLE ⌘ REPLY (Kai OS behavior): the native side read the screen; draft a reply as the
// user with the local model, show it, and hand it back to be written into Mail or at the cursor.
// ============================================================================
let draftCloseTimer = null;
// Every double-tap gets an id from the native side. Only the newest one may show or write anything,
// so a slow draft for one conversation can't land in the next.
let draftId = 0;
let draftRequest = null;

function beginDraft(id) {
  draftId = id;
  draftRequest?.abort();
  draftRequest = null;
  clearTimeout(draftCloseTimer);
  state.copyText = "";
  state.drafting = true;
}

// The user started something else in the notch: the draft they asked for before must not pop up over
// it or be pasted behind it.
function cancelDraft() {
  if (!state.drafting) return;
  beginDraft(-1);
  state.drafting = false;
}

async function draftReply(id, context, destination) {
  if (id !== draftId) return;
  stopReplyPoll();
  closeResult(false);
  state.status = "working";
  state.statusCaption = context && context.kind === "mail" ? "Writing a reply to this email…" : "Writing a reply…";
  renderPouch();
  const request = new AbortController();
  draftRequest = request;
  let res;
  try {
    res = await apiFetch("/api/draft-reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(context || {}),
      signal: request.signal
    }).then((r) => r.json());
  } catch (err) {
    res = { ok: false, error: err.message || "Couldn't write a reply." };
  }
  if (id !== draftId) return;
  draftRequest = null;
  state.drafting = false;
  if (!res.ok) {
    state.status = "error";
    state.statusCaption = res.error || "Couldn't write a reply.";
    renderPouch();
    return;
  }
  state.copyText = res.draft;
  state.status = "idle";
  // Typing a message in the notch right now: taking the keyboard away would be worse than a click.
  const showOnly = destination === "awaitingCursor" || state.typing;
  state.statusCaption = showOnly
    ? `${res.draft}\n\n(Click to copy, then paste it in your reply.)`
    : res.draft;
  if (!showOnly) {
    state.drafting = true; // until the native side says it was written, or wasn't
    postNativeMessage({ type: "writeDraft", id, text: res.draft });
  }
  renderPouch();
}

// ============================================================================
// SUMMARIZE · PROOFREAD · REWRITE (Kai OS's notch chips and result card)
// The native side reads the text (the field you're writing in, or the screen); the local
// model does the work; Replace puts the suggestion back only when you press it.
// ============================================================================
const TASK_TITLES = { summarize: "Summary", proofread: "Proofread", rewrite: "Rewrite" };
const TASK_WORKING = {
  summarize: "Reading your screen…",
  proofread: "Proofreading what you wrote…",
  rewrite: "Rewriting your text…"
};
const PROMPT_NAMES = {
  "starter-concise": "Make it concise",
  "starter-simple": "Explain simply",
  "starter-bullets": "Turn into bullets",
  "starter-spanish": "Translate to Spanish"
};
// Kai's KaiScreenTask.Refinement.available(for:)
const REFINE_OPTIONS = {
  summarize: [["shorter", "Shorter"], ["actions", "Action items"], ["reply", "Draft a reply"]],
  proofread: [["formal", "More formal"], ["friendly", "Friendlier"], ["shorter", "Shorter"]],
  rewrite: [["formal", "More formal"], ["friendly", "Friendlier"], ["shorter", "Shorter"]]
};

let taskSeq = 0;

function showRewriteMenu(show) {
  dom.rewriteMenu.hidden = !show;
  dom.actionChips.hidden = show;
  dom.pouch.dataset.rewrite = String(show);
}

// The user's own presets for this bot, after the four built-in ones.
function renderRewriteMenu() {
  const presets = getSelectedBot()?.presets || [];
  const key = JSON.stringify(presets);
  dom.pouch.dataset.presets = String(presets.length > 0);
  if (dom.rewriteMine.dataset.shown === key) return;
  dom.rewriteMine.dataset.shown = key;
  dom.rewriteMine.replaceChildren(
    ...presets.map((preset) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.dataset.prompt = preset.id;
      chip.textContent = preset.name;
      chip.addEventListener("click", () => startScreenTask("rewrite", preset.id));
      return chip;
    })
  );
}

function openSettings(tab) {
  setExpanded(false);
  postNativeMessage({ type: "openSettings", tab });
}

dom.settingsChip.addEventListener("click", () => openSettings("bots"));
dom.rewriteEdit.addEventListener("click", () => openSettings("presets"));

function startScreenTask(task, promptId) {
  cancelDraft();
  stopReplyPoll();
  setTypingMode(false);
  showRewriteMenu(false);
  state.copyText = "";
  state.statusCaption = "";
  state.status = "working";
  state.result = {
    seq: ++taskSeq,
    task,
    promptId: promptId || "",
    title: PROMPT_NAMES[promptId] || getSelectedBot()?.presets?.find((p) => p.id === promptId)?.name || TASK_TITLES[task],
    text: TASK_WORKING[task],
    notes: "",
    phase: "working",
    canReplace: false,
    replaceState: "unavailable",
    footer: ""
  };
  renderPouch();
  postNativeMessage({ type: "screenTask", task });
}

async function runScreenTask(cmd) {
  const r = state.result;
  if (!r || r.task !== cmd.task || r.phase !== "working") return;
  const seq = r.seq;
  r.source = cmd.source;
  r.original = cmd.text;
  r.canReplace = Boolean(cmd.canReplace);
  r.text = cmd.source === "field" ? `${TASK_WORKING[r.task]}\n\nRead from ${cmd.app}.` : `${TASK_WORKING[r.task]}\n\nRead from ${cmd.app || "your screen"}.`;
  renderPouch();
  let res;
  try {
    res = await apiFetch("/api/screen-task", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: r.task,
        promptId: r.promptId,
        source: cmd.source,
        text: cmd.text,
        isSelection: Boolean(cmd.isSelection),
        kind: cmd.kind || "",
        from: cmd.from || "",
        subject: cmd.subject || "",
        app: cmd.app || ""
      })
    }).then((x) => x.json());
  } catch (err) {
    res = { ok: false, error: err.message || "Couldn't reach the local model." };
  }
  if (!state.result || state.result.seq !== seq) return;
  if (!res.ok) {
    failResult(res.error || "Something went wrong. Try again.");
    return;
  }
  r.text = res.text;
  r.notes = res.notes || "";
  r.phase = "done";
  r.replaceState = r.canReplace ? "ready" : "unavailable";
  r.footer = r.canReplace
    ? "Read on this Mac. Nothing is replaced until you press Replace."
    : r.task === "proofread"
      ? "Read from your screen on this Mac. To replace your text from here, select it (or click into it) first, then press Proofread."
      : "Read from your screen on this Mac. Nothing was sent anywhere.";
  state.status = "idle";
  renderPouch();
}

function failResult(message) {
  if (!state.result) return;
  state.result.phase = "failed";
  state.result.text = message;
  state.result.notes = "";
  state.result.canReplace = false;
  state.status = "error";
  renderPouch();
}

async function refineResult(refinement) {
  const r = state.result;
  if (!r || r.phase !== "done" || r.refining) return;
  const seq = r.seq;
  const previous = r.text;
  r.refining = true;
  state.status = "working";
  renderPouch();
  let res;
  try {
    res = await apiFetch("/api/refine", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ previous, refinement })
    }).then((x) => x.json());
  } catch (err) {
    res = { ok: false, error: err.message };
  }
  if (!state.result || state.result.seq !== seq) return;
  r.refining = false;
  state.status = "idle";
  if (res.ok) {
    r.text = res.text;
    r.notes = "";
  } else {
    r.footer = res.error || "Couldn't revise it.";
  }
  renderPouch();
}

function closeResult(render = true) {
  if (!state.result) return;
  state.result = null;
  state.status = "idle";
  if (render) {
    showWaiting();
    renderPouch();
    showDeferredReply();
  }
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Kai's forDisplay: list markers become bullets; **bold** shows bold. Everything else is plain text.
function formatResult(text) {
  return String(text)
    .split("\n")
    .map((line) => {
      const m = /^(\s*)[-*+]\s+(.*)$/.exec(line);
      const out = m ? `${m[1]}• ${m[2]}` : line;
      return escapeHtml(out).replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    })
    .join("\n");
}

function renderResult() {
  const r = state.result;
  dom.resultView.hidden = !r;
  if (!r) return;
  dom.resultTitle.textContent = r.title;
  dom.resultText.innerHTML = formatResult(r.refining ? `${r.text}\n\nRevising…` : r.text);
  dom.resultNotes.innerHTML = formatResult(r.notes || "");
  dom.resultCopy.hidden = r.phase !== "done";
  const replacing = r.replaceState === "replacing" || r.replaceState === "replaced";
  dom.resultReplace.hidden = !(r.phase === "done" && r.canReplace);
  dom.resultReplace.disabled = Boolean(r.refining) || replacing || r.text.trim() === String(r.original || "").trim();
  dom.resultReplace.textContent = r.replaceState === "replacing" ? "Replacing…" : r.replaceState === "replaced" ? "Replaced" : "Replace";
  dom.refineChips.replaceChildren();
  if (r.phase === "done") {
    for (const [id, label] of REFINE_OPTIONS[r.task] || []) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = label;
      b.disabled = Boolean(r.refining) || replacing;
      b.addEventListener("click", () => refineResult(id));
      dom.refineChips.appendChild(b);
    }
  }
  dom.resultFooter.textContent = r.footer || "";
}

dom.actionChips.querySelectorAll("[data-task]").forEach((b) =>
  b.addEventListener("click", () => startScreenTask(b.dataset.task))
);
dom.rewriteChip.addEventListener("click", () => showRewriteMenu(true));
dom.rewriteBack.addEventListener("click", () => showRewriteMenu(false));
dom.rewriteMenu.querySelectorAll("[data-prompt]").forEach((b) =>
  b.addEventListener("click", () => startScreenTask("rewrite", b.dataset.prompt))
);
dom.resultClose.addEventListener("click", () => closeResult());
dom.resultCopy.addEventListener("click", () => {
  if (!state.result) return;
  postNativeMessage({ type: "copyToClipboard", text: state.result.text });
  dom.resultCopy.textContent = "Copied";
  setTimeout(() => (dom.resultCopy.textContent = "Copy"), 900);
});
dom.resultReplace.addEventListener("click", () => {
  const r = state.result;
  if (!r || !r.canReplace || r.phase !== "done") return;
  r.replaceState = "replacing";
  renderPouch();
  postNativeMessage({ type: "replaceText", text: r.text });
});

// Native host commands (⌥Space toggle, menu bar bot selection)
window.__notchCommand = async (cmd) => {
  if (!cmd || typeof cmd !== "object") return;
  switch (cmd.action) {
    case "toggleExpand":
      // ⌥Space on a notch that opened by itself means "let me use it", not "close it".
      if (state.expanded && state.passive && cmd.byUser) takeKeyboard();
      else if (state.expanded) setExpanded(false);
      else openByUser();
      break;
    case "screenAnswerReading":
      // Double-tap ⌘ (bare, no other key): the native side is reading the email, Slack
      // conversation, selected text, clipboard, or screen OCR in front of the user.
      beginDraft(cmd.id);
      setExpanded(true);
      setTypingMode(false);
      stopReplyPoll();
      closeResult(false);
      closeView();
      state.status = "working";
      state.statusCaption = "Reading your screen…";
      renderPouch();
      break;
    case "draftReply":
      draftReply(cmd.id, cmd.context, cmd.destination);
      break;
    case "draftWriting":
      if (cmd.id !== draftId) break;
      state.passive = state.expanded; // the keyboard goes back to the user's app
      reportHitRectToNative();
      state.status = "working";
      state.statusCaption = cmd.caption || "Writing…";
      renderPouch();
      break;
    case "draftWritten":
      if (cmd.id !== draftId) break;
      state.drafting = false;
      // Like Kai: say where it went, then get out of the way of the email.
      state.status = "idle";
      state.statusCaption = cmd.caption || "Written. Review it and send it yourself.";
      renderPouch();
      clearTimeout(draftCloseTimer);
      draftCloseTimer = setTimeout(() => {
        if (state.statusCaption === cmd.caption) setExpanded(false);
      }, 2500);
      break;
    case "draftWriteFailed":
      if (cmd.id !== draftId) break;
      state.drafting = false;
      state.status = "idle";
      state.statusCaption = `${cmd.error || "Couldn't write the draft."}\n\n${state.copyText || ""}`.trim();
      renderPouch();
      break;
    case "screenAnswerFailed":
      if (cmd.id !== draftId) break;
      state.drafting = false;
      stopReplyPoll();
      state.status = "error";
      state.statusCaption = cmd.error || "Couldn't read your screen.";
      renderPouch();
      break;
    case "screenTaskText":
      runScreenTask(cmd);
      break;
    case "screenTaskFailed":
      failResult(cmd.error || "Couldn't read your screen.");
      break;
    case "replaced":
      if (state.result) {
        state.result.replaceState = "replaced";
        state.result.footer = cmd.caption || "Replaced.";
        renderPouch();
        setTimeout(() => {
          if (state.result && state.result.replaceState === "replaced") setExpanded(false);
        }, 1400);
      }
      break;
    case "replaceFailed":
      if (state.result) {
        state.result.replaceState = "ready";
        state.result.footer = cmd.error || "Couldn't replace the text. Use Copy.";
        renderPouch();
      }
      break;
    case "collapse":
      setExpanded(false);
      break;
    case "nextBot":
      arrow(1);
      break;
    case "prevBot":
      arrow(-1);
      break;
    case "escape":
      if (state.result) {
        closeResult();
      } else if (state.typing) {
        dom.typeInput.value = "";
        setTypingMode(false);
      } else if (state.view !== "default") {
        leaveView();
      } else if (state.expanded) {
        setExpanded(false);
      }
      break;
    case "selectBot":
      if (cmd.botId) {
        if (state.view === "calendar") closeView();
        await selectBot(cmd.botId);
        setExpanded(true);
      }
      break;
    case "calendarDay":
      // An answer for a day that has since been left is dropped.
      if (state.view !== "calendar" || cmd.date !== state.calendar.date) break;
      Object.assign(state.calendar, { status: cmd.status, events: cmd.events || [], error: cmd.error || "" });
      renderPouch();
      break;
    case "eventLinkFailed":
      if (state.view === "calendar") openEvent(cmd.id, "Couldn't open the link. Open the event in Calendar instead.");
      break;
    case "setNotchGeometry":
      if (cmd.notchWidth && cmd.notchWidth > 100) {
        document.documentElement.style.setProperty("--notch-width", `${cmd.notchWidth}px`);
      }
      if (cmd.notchHeight && cmd.notchHeight > 20) {
        document.documentElement.style.setProperty("--notch-height", `${cmd.notchHeight}px`);
      }
      reportHitRectToNative();
      break;
  }
};

async function refreshBootstrap() {
  try {
    const data = await apiFetch("/api/bootstrap").then((r) => r.json());
    if (!data.ok || !Array.isArray(data.bots)) return;

    const before = new Map(state.bots.map((b) => [b.id, b.unreadCount || 0]));
    const wasWaiting = new Map(state.bots.filter((b) => waitingSince(b)).map((b) => [b.id, waitingSince(b)]));
    const signature = (bots) => JSON.stringify(bots.map((b) => [b.id, b.name, b.color, b.presets]));
    const rosterChanged = signature(state.bots) !== signature(data.bots);

    state.bots = data.bots;
    state.openOnReply = data.openOnReply;
    if (typeof data.missedCount === "number") setMissed({ count: data.missedCount, quiet: Boolean(data.quiet) });
    for (const bot of state.bots) if (before.has(bot.id)) noteUnread(bot, before.get(bot.id));
    // A wait that ended without an event (the reply was picked up by a transcript poll).
    for (const bot of state.bots) {
      if (!wasWaiting.has(bot.id) || waitingSince(bot)) continue;
      const replied = (bot.lastReplyAtMs || 0) >= wasWaiting.get(bot.id);
      finishWork(bot.id, !replied ? "timeout" : bot.lastReplyFailed ? "failed" : "done");
    }
    if (!findBot(state.selectedBotId)) {
      state.selectedBotId = data.selectedBotId;
      state.status = "idle";
      state.statusCaption = "";
      stopReplyPoll();
    }

    if (rosterChanged) {
      renderPouch();
      postNativeMessage({
        type: "rosterLoaded",
        bots: state.bots.map((b) => ({ id: b.id, name: b.name })),
        selectedBotId: state.selectedBotId
      });
    } else {
      renderUnread();
      renderStopArea();
    }
  } catch {}
}

async function init() {
  await refreshBootstrap();
  renderPouch();
  reportHitRectToNative();
  renderClock();
  setInterval(renderClock, 30000);
  // The native side owns the real notch size; ask again on every page load so a
  // reload never falls back to the defaults above.
  postNativeMessage({ type: "requestNotchGeometry" });
  connectEvents();
  setInterval(refreshBootstrap, 8000);
  refreshBoard();
  setInterval(refreshBoard, BOARD_POLL_MS);
}

init();
