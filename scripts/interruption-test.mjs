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

// --- show / preemption / restore --------------------------------------------
{
  const clock = fakeClock();
  const { engine, events } = engineWith(clock);

  const reply = engine.submit({ botId: "a", kind: "reply", priority: "normal", payload: { preview: "hi" } });
  assert.equal(reply.action, "show");

  const needs = engine.submit({ botId: "b", kind: "status", priority: "urgent", payload: { status: "needs_input" } });
  assert.equal(needs.action, "show");
  assert.equal(needs.preempted.botId, "a");
  assert.equal(engine.current().botId, "b");

  const quieter = engine.submit({ botId: "a", kind: "reply", priority: "normal" });
  assert.equal(quieter.action, "held", "lower rank waits behind the urgent one");

  assert.equal(engine.ack("b"), true);
  assert.equal(engine.current().botId, "a", "ack returns to the held one");
  assert.equal(events.at(-1).action, "show");

  clock.advance(20_000);
  engine.tick();
  assert.equal(engine.current(), null, "normal expires");
  assert.equal(events.at(-1).action, "restore", "restore returns the notch to its previous preview");
}

// --- debounce -----------------------------------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  const item = { botId: "a", kind: "reply", priority: "normal", payloadKey: "msg-1" };
  assert.equal(engine.submit(item).action, "show");
  assert.equal(engine.submit(item).action, "debounced");
  clock.advance(9_000);
  // Same rank while the first preview still shows would be held; once the user
  // has seen it (ack), the same event is free to fire again after the window.
  assert.equal(engine.ack(), true);
  assert.equal(engine.submit(item).action, "show", "after the debounce window the same event fires again");
}

// --- expiry of urgent waits until ack ----------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  engine.submit({ botId: "a", kind: "status", priority: "urgent", payloadKey: "needs" });
  clock.advance(10 * 60_000);
  engine.tick();
  assert.equal(engine.current().botId, "a", "urgent does not expire on its own");
  assert.equal(engine.ack("a"), true);
}

// --- clear (Stop waiting / bot moved) ----------------------------------------
{
  const clock = fakeClock();
  const { engine } = engineWith(clock);
  engine.submit({ botId: "a", kind: "reply", priority: "normal" });
  engine.submit({ botId: "b", kind: "status", priority: "urgent" });
  assert.equal(engine.clear("a"), false, "a is held behind b, clearing reports the current one untouched");
  assert.equal(engine.current().botId, "b");
  assert.equal(engine.clear("b"), true);
  assert.equal(engine.current(), null);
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