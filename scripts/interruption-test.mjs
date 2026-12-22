// Unit tests for the interruption engine: node scripts/interruption-test.mjs
import assert from "node:assert/strict";
import { createInterruptionEngine, priorityForEvent, PRIORITIES } from "../interruptions.mjs";

function fakeClock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

function engineWith(clock) {
  const events = [];
  const engine = createInterruptionEngine({ now: clock.now, emit: (e) => events.push(e) });
  return { engine, events };
}

// --- priority mapping -------------------------------------------------------
assert.equal(priorityForEvent({ type: "reply" }), "normal");
assert.equal(priorityForEvent({ type: "reply", failed: true }), "important");
assert.equal(priorityForEvent({ type: "status", status: "working" }), "passive");
assert.equal(priorityForEvent({ type: "status", status: "needs_approval" }), "urgent");
assert.equal(priorityForEvent({ type: "status", status: "needs_input" }), "urgent");
assert.equal(priorityForEvent({ type: "status", status: "completed" }), "normal");
assert.equal(priorityForEvent({ type: "timeout" }), "normal");
assert.equal(priorityForEvent(null), "normal");

// --- per-bot alert level ----------------------------------------------------
assert.equal(priorityForEvent({ type: "reply" }, "important"), "important");
assert.equal(priorityForEvent({ type: "reply" }, "urgent"), "urgent");
assert.equal(priorityForEvent({ type: "reply", failed: true }, "quiet"), "passive");
assert.equal(priorityForEvent({ type: "status", status: "needs_input" }, "quiet"), "urgent", "waiting on you is never quieted");
assert.equal(priorityForEvent({ type: "status", status: "working" }, "urgent"), "passive", "progress stays passive");
assert.equal(priorityForEvent({ type: "status", status: "error" }, "important"), "important");
assert.equal(priorityForEvent({ type: "reply" }, "shout"), "normal", "unknown level falls back to default");

// --- show / preemption / return to previous ---------------------------------
{
  const clock = fakeClock();
  const { engine, events } = engineWith(clock);

  assert.equal(engine.submit({ botId: "a", kind: "reply", priority: "important", payload: { preview: "hi" } }).action, "show");

  const needs = engine.submit({ botId: "b", kind: "needs_input", priority: "urgent" });
  assert.equal(needs.action, "show");
  assert.equal(needs.preempted.botId, "a");
  assert.equal(engine.queued()[0].botId, "a", "the preempted item goes back in line");

  assert.equal(engine.submit({ botId: "c", kind: "reply", priority: "normal" }).action, "queued");
  assert.deepEqual(engine.queued().map((q) => q.botId), ["a", "c"], "queue is ordered by rank");

  assert.equal(engine.ack("b"), true);
  assert.equal(engine.current().botId, "a", "ack returns to the preempted one");
  assert.equal(events.at(-1).action, "show");

  clock.advance(20_000);
  engine.tick();
  assert.equal(engine.current()?.botId ?? null, null, "c waited past its time: it is missed, not shown late");
  assert.equal(engine.missed()[0].botId, "c");
  assert.equal(engine.missed()[0].reason, "expired");
  assert.equal(events.at(-1).action, "restore");
}

// --- a waiting urgent item is never overwritten by a lower one --------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  engine.submit({ botId: "a", kind: "needs_input", priority: "urgent" });
  engine.submit({ botId: "b", kind: "needs_permission", priority: "urgent" });
  engine.submit({ botId: "c", kind: "working", priority: "passive" });
  assert.equal(engine.ack("a"), true);
  assert.equal(engine.current().botId, "b", "the queued urgent one shows next, not the passive one");
}

// --- ack semantics -----------------------------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  engine.submit({ botId: "a", kind: "needs_input", priority: "urgent" });
  engine.submit({ botId: "a", kind: "reply", priority: "normal" });
  engine.submit({ botId: "b", kind: "reply", priority: "normal" });
  assert.equal(engine.ack("x"), false, "acking an unrelated bot changes nothing");
  assert.equal(engine.current().botId, "a");
  assert.equal(engine.ack("a"), true);
  assert.equal(engine.current().botId, "b", "ack for a bot drops everything queued for it too");
  assert.equal(engine.ack("b"), true);
  assert.equal(engine.ack(), false, "nothing left to ack");
  // ack for a bot that is only queued still clears it
  engine.submit({ botId: "a", kind: "needs_input", priority: "urgent" });
  engine.submit({ botId: "b", kind: "reply2", priority: "normal" });
  assert.equal(engine.ack("b"), true);
  assert.equal(engine.queued().length, 0);
}

// --- clear moves the next one up --------------------------------------------
{
  const clock = fakeClock();
  const { engine, events } = engineWith(clock);
  engine.submit({ botId: "b", kind: "needs_input", priority: "urgent" });
  engine.submit({ botId: "a", kind: "reply", priority: "normal" });
  assert.equal(engine.clear("b"), true);
  assert.equal(engine.current().botId, "a", "Stop on b shows a's waiting reply");
  assert.equal(events.at(-1).action, "show");
  assert.equal(engine.clear("zzz"), false);
}

// --- debounce -----------------------------------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  const item = { botId: "a", kind: "reply", priority: "normal", payloadKey: "msg-1" };
  assert.equal(engine.submit(item).action, "show");
  assert.equal(engine.submit(item).action, "debounced");
  clock.advance(9_000);
  assert.equal(engine.ack(), true);
  assert.equal(engine.submit(item).action, "show", "after the debounce window the same event fires again");
}

// --- urgent waits until ack ---------------------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  engine.submit({ botId: "a", kind: "needs", priority: "urgent" });
  clock.advance(10 * 60_000);
  engine.tick();
  assert.equal(engine.current().botId, "a", "urgent does not expire on its own");
}

// --- quiet mode (Focus / screen sharing) --------------------------------------
{
  const clock = fakeClock();
  const { engine, events } = engineWith(clock);
  engine.submit({ botId: "a", kind: "reply", priority: "normal" });
  engine.submit({ botId: "b", kind: "reply", priority: "normal" });
  assert.equal(engine.setQuiet(true), true);
  assert.equal(events.at(-1).action, "quiet");
  assert.equal(engine.current(), null, "the non-urgent preview leaves the notch");
  assert.deepEqual(engine.missed().map((m) => [m.botId, m.reason]), [["b", "quiet"]], "the queued one is kept as missed");
  assert.equal(engine.submit({ botId: "c", kind: "reply", priority: "important" }).action, "missed");
  assert.equal(engine.submit({ botId: "d", kind: "working", priority: "passive" }).action, "missed");
  assert.equal(engine.missed().length, 2, "passive progress is not worth a missed entry");
  assert.equal(engine.submit({ botId: "e", kind: "needs_input", priority: "urgent" }).action, "show", "urgent still breaks through");
  assert.equal(engine.setQuiet(true), false, "no change, no event");
  engine.setQuiet(false);
  assert.equal(engine.submit({ botId: "f", kind: "reply", priority: "important" }).action, "queued");
}

// --- missed list --------------------------------------------------------------
{
  const clock = fakeClock();
  const events = [];
  const engine = createInterruptionEngine({ now: clock.now, emit: (e) => events.push(e), maxMissed: 3 });
  engine.setQuiet(true);
  for (const bot of ["a", "b", "a", "c"]) {
    clock.advance(10_000);
    engine.submit({ botId: bot, kind: "reply", priority: "normal", payloadKey: String(clock.now()) });
  }
  assert.deepEqual(engine.missed().map((m) => m.botId), ["c", "a", "b"], "newest first, capped");
  assert.equal(events.at(-1).count, 3);
  assert.equal(engine.clearMissedForBot("a"), 1);
  const [first] = engine.missed();
  assert.equal(engine.clearMissed(first.id), 1);
  assert.equal(engine.clearMissed(), 1);
  assert.equal(engine.missed().length, 0);
  assert.equal(engine.clearMissed(), 0);
}

// --- invalid priority falls back --------------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  const r = engine.submit({ botId: "a", kind: "x", priority: "shout" });
  assert.equal(r.item.priority, "normal");
  assert.ok(PRIORITIES.includes(r.item.priority));
}

console.log("interruption-test: all assertions passed");
