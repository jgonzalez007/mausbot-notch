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
// Headless and fully unit-tested (scripts/interruption-test.mjs): the clock is
// injected, nothing here touches the network or the DOM.
// ============================================================================

export const PRIORITIES = ["passive", "normal", "important", "urgent"];

// How long each rank stays on the closed notch before it expires and gives the
// notch back its previous preview. "urgent" lasts until acknowledged, because
// a bot waiting on your approval should not quietly vanish.
export const DEFAULT_TTL_MS = { passive: 6000, normal: 10000, important: 20000, urgent: Infinity };

// The same event repeated within this window (a poll that re-reports the same
// reply, a hook that fires twice) refreshes it instead of re-firing.
export const DEBOUNCE_MS = 8000;

function publicItem(item) {
  if (!item) return null;
  return { id: item.id, botId: item.botId, kind: item.kind, priority: item.priority, payload: item.payload };
}

// Maps the bridge's existing SSE events onto ranked interruptions, so every
// producer (poller, /api/notify, timeout) ranks the same way.
export function priorityForEvent(event) {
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
  emit = () => {}
} = {}) {
  let current = null; // the interruption on screen
  let held = null; // the most recent one that had to wait
  let recent = null; // debounce fingerprint of the last submit
  let seq = 0;

  function fingerprint({ botId, kind, payloadKey }) {
    return `${botId}:${kind}:${payloadKey ?? ""}`;
  }

  function advance(afterMs) {
    // Return to the previous screen: show a held item if one waited, else restore.
    if (held) {
      const next = held;
      held = null;
      current = next;
      emit({ action: "show", item: publicItem(current), preempted: null, after: afterMs });
    } else {
      current = null;
      emit({ action: "restore", after: afterMs });
    }
  }

  return {
    // Accepts one interruption. Returns what the engine did with it:
    // "show" (now on screen, may carry a preempted item), "held" (a more urgent
    // one is showing), "debounced" (same event as moments ago) or "expired-drop".
    submit({ botId, kind, priority = "normal", payload = {}, payloadKey = null, persistent = false }) {
      const t = now();
      if (!PRIORITIES.includes(priority)) priority = "normal";

      const fp = fingerprint({ botId, kind, payloadKey });
      if (recent && recent.fp === fp && t - recent.atMs < debounceMs) {
        recent.atMs = t;
        return { action: "debounced" };
      }
      recent = { fp, atMs: t };

      const item = {
        id: ++seq,
        botId,
        kind,
        priority,
        payload,
        shownAtMs: t,
        expiresAtMs: persistent ? Infinity : t + (ttlMs[priority] ?? 10000)
      };

      if (!current) {
        current = item;
        emit({ action: "show", item: publicItem(current), preempted: null });
        return { action: "show", item: publicItem(current) };
      }

      if (PRIORITIES.indexOf(priority) > PRIORITIES.indexOf(current.priority)) {
        const preempted = current;
        current = item;
        emit({ action: "show", item: publicItem(current), preempted: publicItem(preempted) });
        return { action: "show", item: publicItem(current), preempted: publicItem(preempted) };
      }

      // Lower or equal rank waits; only the newest held one survives.
      held = item;
      return { action: "held", item: publicItem(item) };
    },

    // The user looked at it (opened the bot, tapped the preview): drop what is
    // showing and everything behind it for that bot.
    ack(botId = null) {
      if (botId) {
        if (current && current.botId !== botId) return false;
        if (held && held.botId !== botId) {
          // keep the held one, just clear the current one for this bot
          current = null;
          advance("ack");
          return true;
        }
      }
      if (!current) return false;
      current = null;
      advance("ack");
      return true;
    },

    // Drop every pending interruption for one bot (Stop waiting, bot moved).
    clear(botId) {
      let dropped = false;
      if (current && current.botId === botId) {
        current = null;
        dropped = true;
      }
      if (held && held.botId === botId) {
        held = null;
        dropped = true;
      }
      return dropped;
    },

    // Called on a timer: expire what is showing, then return to the previous one.
    tick() {
      const t = now();
      let expired = false;
      if (current && t >= current.expiresAtMs) {
        current = null;
        expired = true;
        advance("expired");
      }
      if (held && t >= held.shownAtMs + (ttlMs[held.priority] ?? 10000)) {
        held = null;
        expired = true;
      }
      return expired;
    },

    current() {
      return publicItem(current);
    },

    held() {
      return publicItem(held);
    }
  };
}