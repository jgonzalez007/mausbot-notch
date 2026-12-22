// ============================================================================
// INTERRUPTION ENGINE: one priority-ranked queue for everything the notch may
// show while it is closed (bot replies, "needs your input", timeouts).
//
// Modeled on Glance's interruption engine (MIT, github.com/AKRISHNASRIKAR/Glance):
// every interruption must earn the notch's attention — events are ranked
// passive < normal < important < urgent, a higher-ranked event preempts the
// one on screen, identical events debounce instead of stacking, events expire,
// and when the shown one goes away the notch returns to what it was showing
// before ("return to previous screen").
//
// Nothing is lost silently: a preempted item goes back into the queue, and an
// item that expires before it was ever shown, or arrives while the Mac is in
// Focus / screen sharing ("quiet"), lands in the missed list for later.
//
// Headless and fully unit-tested (scripts/interruption-test.mjs): the clock is
// injected, nothing here touches the network or the DOM.
// ============================================================================

export const PRIORITIES = ["passive", "normal", "important", "urgent"];

// How long each rank stays on the closed notch before it expires and gives the
// notch back its previous preview. "urgent" lasts until acknowledged, because
// a bot waiting on your approval should not quietly vanish. A queued item gets
// the same time to wait for its turn before it counts as missed.
export const DEFAULT_TTL_MS = { passive: 6000, normal: 10000, important: 20000, urgent: Infinity };

// The same event repeated within this window (a poll that re-reports the same
// reply, a hook that fires twice) refreshes it instead of re-firing.
export const DEBOUNCE_MS = 8000;

export const MAX_MISSED = 30;
const MAX_QUEUED = 20;

// Per-bot alert level, set in Settings → Bots. "default" keeps the built-in
// ranking; "quiet" turns everything except "a bot waits on you" into passive;
// "important" and "urgent" lift replies, completions and errors to at least
// that rank. Statuses that wait on you stay urgent whatever the level.
export const BOT_ALERT_LEVELS = ["default", "quiet", "important", "urgent"];

const rank = (priority) => PRIORITIES.indexOf(priority);

function publicItem(item) {
  if (!item) return null;
  return { id: item.id, botId: item.botId, kind: item.kind, priority: item.priority, payload: item.payload };
}

function publicMissed(entry) {
  return { ...publicItem(entry), atMs: entry.atMs, reason: entry.reason };
}

// Maps the bridge's existing SSE events onto ranked interruptions, so every
// producer (poller, /api/notify, timeout) ranks the same way.
export function priorityForEvent(event, botLevel = "default") {
  const base = basePriority(event);
  if (base === "urgent" || !BOT_ALERT_LEVELS.includes(botLevel) || botLevel === "default") return base;
  if (botLevel === "quiet") return "passive";
  // "working" is progress, not news: it stays passive even for a loud bot.
  if (event?.type === "status" && event.status === "working") return base;
  return rank(botLevel) > rank(base) ? botLevel : base;
}

function basePriority(event) {
  if (!event || typeof event !== "object") return "normal";
  if (event.type === "reply") return event.failed ? "important" : "normal";
  if (event.type === "timeout") return "normal";
  if (event.type === "status") {
    switch (event.status) {
      case "working":
        return "passive";
      case "needs_approval":
      case "needs_input":
      case "needs_permission":
        return "urgent";
      case "error":
        return "important";
      default:
        return "normal"; // completed and anything new
    }
  }
  return "normal";
}

export function createInterruptionEngine({
  now = () => Date.now(),
  debounceMs = DEBOUNCE_MS,
  ttlMs = DEFAULT_TTL_MS,
  maxMissed = MAX_MISSED,
  emit = () => {}
} = {}) {
  let current = null; // the interruption on screen
  let queue = []; // waiting their turn, highest rank first, then oldest first
  let missed = []; // newest first
  let recent = null; // debounce fingerprint of the last submit
  let quiet = false;
  let seq = 0;

  const ttlFor = (priority) => ttlMs[priority] ?? 10000;

  function fingerprint({ botId, kind, payloadKey }) {
    return `${botId}:${kind}:${payloadKey ?? ""}`;
  }

  function enqueue(item) {
    item.queuedAtMs = now();
    const at = queue.findIndex((q) => rank(q.priority) < rank(item.priority));
    if (at < 0) queue.push(item);
    else queue.splice(at, 0, item);
    // A flood of updates must not grow without bound: the lowest-ranked go to missed.
    while (queue.length > MAX_QUEUED) addMissed(queue.pop(), "overflow");
  }

  function addMissed(item, reason) {
    // "working" progress is not worth a missed entry, and urgent items are never dropped this way.
    if (item.priority === "passive") return;
    missed.unshift({ ...item, atMs: now(), reason });
    if (missed.length > maxMissed) missed.length = maxMissed;
    emit({ action: "missed", count: missed.length });
  }

  function show(item, preempted = null, after = undefined) {
    item.shownAtMs = now();
    item.expiresAtMs = item.persistent ? Infinity : item.shownAtMs + ttlFor(item.priority);
    current = item;
    emit({ action: "show", item: publicItem(item), preempted: publicItem(preempted), ...(after ? { after } : {}) });
  }

  // Once a bot's item was seen or cleared, the same event may fire again at once.
  function forget(botId) {
    if (recent && (botId == null || recent.fp.startsWith(`${botId}:`))) recent = null;
  }

  // Return to the previous screen: show the next queued item, else restore.
  function advance(after) {
    current = null;
    const next = queue.shift();
    if (next) show(next, null, after);
    else emit({ action: "restore", after });
  }

  return {
    // Accepts one interruption. Returns what the engine did with it:
    // "show" (now on screen, may carry a preempted item), "queued" (a higher or
    // equal one is showing), "debounced" (same event as moments ago) or
    // "missed" (quiet mode held a non-urgent item for later).
    submit({ botId, kind, priority = "normal", payload = {}, payloadKey = null, persistent = false }) {
      const t = now();
      if (!PRIORITIES.includes(priority)) priority = "normal";

      const fp = fingerprint({ botId, kind, payloadKey });
      if (recent && recent.fp === fp && t - recent.atMs < debounceMs) {
        recent.atMs = t;
        return { action: "debounced" };
      }
      recent = { fp, atMs: t };

      const item = { id: ++seq, botId, kind, priority, payload, persistent: Boolean(persistent) };

      if (quiet && priority !== "urgent") {
        addMissed(item, "quiet");
        return { action: "missed", item: publicItem(item) };
      }

      if (!current) {
        show(item);
        return { action: "show", item: publicItem(item) };
      }

      if (rank(priority) > rank(current.priority)) {
        const preempted = current;
        // The preempted one goes back in line, so it returns after this one.
        enqueue(preempted);
        show(item, preempted);
        return { action: "show", item: publicItem(item), preempted: publicItem(preempted) };
      }

      enqueue(item);
      return { action: "queued", item: publicItem(item) };
    },

    // The user looked at it (opened that bot, tapped the preview). With a bot:
    // drop that bot's item on screen and everything queued for it. Without one:
    // drop what is on screen. Returns true only if something was dropped.
    ack(botId = null) {
      if (!botId) {
        if (!current) return false;
        forget(current.botId);
        advance("ack");
        return true;
      }
      forget(botId);
      const before = queue.length;
      queue = queue.filter((q) => q.botId !== botId);
      if (current && current.botId === botId) {
        advance("ack");
        return true;
      }
      return queue.length !== before;
    },

    // Drop every pending interruption for one bot (Stop waiting, bot moved).
    clear(botId) {
      forget(botId);
      const before = queue.length;
      queue = queue.filter((q) => q.botId !== botId);
      if (current && current.botId === botId) {
        advance("clear");
        return true;
      }
      return queue.length !== before;
    },

    // Called on a timer: expire what is showing, then return to the previous
    // one; queued items that waited past their time are missed, not lost.
    tick() {
      const t = now();
      let changed = false;
      const stale = queue.filter((q) => t >= q.queuedAtMs + ttlFor(q.priority));
      if (stale.length) {
        queue = queue.filter((q) => !stale.includes(q));
        for (const q of stale) addMissed(q, "expired");
        changed = true;
      }
      if (current && t >= current.expiresAtMs) {
        advance("expired");
        changed = true;
      }
      return changed;
    },

    // Focus / screen sharing: hold non-urgent items for later instead of
    // showing them. Turning quiet on also moves the non-urgent queue to missed.
    setQuiet(on) {
      on = Boolean(on);
      if (on === quiet) return false;
      quiet = on;
      if (quiet) {
        const held = queue.filter((q) => q.priority !== "urgent");
        queue = queue.filter((q) => q.priority === "urgent");
        for (const q of held) addMissed(q, "quiet");
        if (current && current.priority !== "urgent") advance("quiet");
      }
      emit({ action: "quiet", quiet });
      return true;
    },

    isQuiet() {
      return quiet;
    },

    // The missed list, newest first.
    missed() {
      return missed.map(publicMissed);
    },

    // Remove one missed entry (opened it) or, without an id, all of them.
    clearMissed(id = null) {
      const before = missed.length;
      missed = id == null ? [] : missed.filter((m) => m.id !== id);
      if (missed.length !== before) emit({ action: "missed", count: missed.length });
      return before - missed.length;
    },

    // Opening a bot reads its missed entries too.
    clearMissedForBot(botId) {
      const before = missed.length;
      missed = missed.filter((m) => m.botId !== botId);
      if (missed.length !== before) emit({ action: "missed", count: missed.length });
      return before - missed.length;
    },

    current() {
      return publicItem(current);
    },

    queued() {
      return queue.map(publicItem);
    },

    // Kept for callers of the first version: the next one in line.
    held() {
      return publicItem(queue[0]);
    }
  };
}
