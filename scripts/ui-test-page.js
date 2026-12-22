// Runs inside the notch page (see ui-host.swift). Every press goes through the spot on screen where
// the button is, so a button that is hidden, covered or not wired up fails.
document.head.insertAdjacentHTML("beforeend", "<style>*{transition:none!important;animation:none!important}</style>");
await until(() => $("#collapsed-name").textContent === "Ann", "the first bot's name shows");
check(sentSince(0, "rosterLoaded"), "the bots reach the menu bar");
check(getComputedStyle(document.documentElement).getPropertyValue("--bot-ink").trim() === "#f472b6", "the bot's color is used");
ok("starts up");

// --- Notch size and position: the closed pill fills the menu bar and hides nothing underneath ---
const rootStyle = getComputedStyle(document.documentElement);
const notchW = parseFloat(rootStyle.getPropertyValue("--notch-width"));
const notchH = parseFloat(rootStyle.getPropertyValue("--notch-height"));
const pouch = $("#notch-pouch").getBoundingClientRect();
check(Math.abs(pouch.height - notchH) < 0.5, `the closed notch is as tall as the hardware notch (${pouch.height} vs ${notchH})`);
check(Math.abs(pouch.top) < 0.5, "the closed notch sits flush with the top of the screen");
check(Math.abs(pouch.left + pouch.width / 2 - window.innerWidth / 2) < 0.5, "the closed notch is centred on the screen");
const wing = parseFloat(getComputedStyle($("#notch-pouch")).getPropertyValue("--wing-width"));
check(Math.abs(pouch.width - (notchW + wing * 2)) < 1, "the closed notch is the hardware notch plus one wing either side");
const notchLeft = pouch.left + (pouch.width - notchW) / 2;
const notchRight = notchLeft + notchW;
check($("#collapsed-name").getBoundingClientRect().right <= notchLeft + 0.5, "the bot's name stays left of the camera notch");
check($("#collapsed-clock").getBoundingClientRect().left >= notchRight - 0.5, "the clock stays right of the camera notch");
ok("the closed notch lines up with the hardware notch and nothing hangs below it");

// --- Projects board: "⚠️ N Needs you" on the closed notch, tap for the cards with Approve ---
const badge = () => $("#collapsed-board");
await until(() => visible(badge()) && $("#collapsed-board-count").textContent === "3", "the board badge counts the 3 Needs-you cards");
check(visible($(".collapsed-board-label")) && badge().textContent.includes("Needs you"), "the badge says Needs you");
{
  const p = $("#notch-pouch").getBoundingClientRect();
  const left = p.left + (p.width - notchW) / 2;
  check(Math.abs(p.height - notchH) < 0.5 && Math.abs(p.top) < 0.5, "the notch with a badge stays inside the menu bar");
  check(badge().getBoundingClientRect().left >= left + notchW - 0.5, "the badge stays right of the camera notch");
  check(visible($("#collapsed-clock")) && $("#collapsed-clock").getBoundingClientRect().right <= p.right + 0.5, "the clock still fits beside the badge");
  check($("#collapsed-name").getBoundingClientRect().right <= left + 0.5, "the bot's name stays left of the camera notch");
}
await shot("0-board-badge");
await press("#collapsed-board");
await until(() => $("#notch-pouch").dataset.view === "board" && $("#notch-pouch").dataset.expanded === "true", "tapping the badge opens the board list");
const boardRows = () => [...document.querySelectorAll("#board-list .board-card")];
await until(() => boardRows().length === 4, "the 3 Needs-you cards and the Pending one are listed");
check(boardRows().map((r) => r.dataset.status).join() === "blocked,blocked,blocked,pending", "Needs you comes before Pending approval");
check(boardRows()[0].textContent.includes("Turn on Accessibility") && boardRows()[0].textContent.includes("MausBot Notch") && boardRows()[0].textContent.includes("MausBot: Needs you"), "a card shows its title, project and latest note");
check(boardRows()[3].querySelector(".board-card-title").textContent === "Pending card <b>", "card text is shown as text, not markup");
check($("#board-summary").textContent === "3 need you · 1 pending", `the summary counts both (${$("#board-summary").textContent})`);
await shot("0-board-list");
const approveOf = (id) => $(`#board-list .board-card[data-id="${id}"] .board-approve`);
await press(approveOf("acc"));
await until(() => approveOf("acc").textContent === "Confirm: start work", "the first tap asks to confirm");
check(boardRows().length === 4, "one tap approves nothing");
await shot("0-board-confirm");
await press(approveOf("acc"));
await until(() => !approveOf("acc") && boardRows().length === 3, "the confirmed card leaves the list");
await until(() => $("#board-summary").textContent === "2 need you · 1 pending", "the summary follows");
await press(approveOf("stuck"));
await press(approveOf("stuck"));
await until(() => $('#board-list .board-card[data-id="stuck"] .board-card-error')?.textContent.includes("Board said 409: only pending tasks can be approved"), "a refused approve shows the board's error");
check($('#board-list .board-card[data-id="stuck"]').dataset.status === "blocked" && $("#board-summary").textContent === "2 need you · 1 pending", "a refused card stays in Needs you");
await shot("0-board-error");
await press(approveOf("gem"));
await press("#board-refresh");
await until(() => approveOf("gem")?.textContent === "Confirm: start work", "a refresh keeps a confirm that is waiting");
await press("#board-close");
check($("#notch-pouch").dataset.view === "default", "✕ closes the board list");
await collapse();
await until(() => $("#collapsed-board-count").textContent === "2" && visible(badge()), "the badge shows the new count");
check(!visible($("#board-view")), "the board list is gone once closed");
ok("board badge, list, confirm-then-approve, the board's error and refresh");

// --- Missed previews: Focus holds a quiet preview; 🌙 + count on the closed notch, tap for the list ---
const quiet = (on) => fetch("/api/quiet", {
  method: "POST",
  headers: { Authorization: `Bearer ${window.__MAUSBOT_NOTCH_AUTH_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ source: "focus", on })
});
const missedChip = () => $("#collapsed-missed");
await quiet(true);
await until(() => visible(missedChip()) && $("#collapsed-missed-icon").textContent === "🌙", "Focus shows the moon on the closed notch");
await notify("b", { status: "completed", note: "Report <b>ready</b>" });
await until(() => $("#collapsed-missed-count").textContent === "1", "the held preview is counted");
check(visible(badge()), "the board badge still fits beside it");
await shot("0-missed-chip");
await press("#collapsed-missed");
await until(() => $("#notch-pouch").dataset.view === "missed" && $("#notch-pouch").dataset.expanded === "true", "tapping the chip opens the missed list");
const missedRows = () => [...document.querySelectorAll("#missed-list .missed-item")];
await until(() => missedRows().length === 1, "the held preview is listed");
check(missedRows()[0].textContent.includes("Ben · Done") && missedRows()[0].textContent.includes("Report <b>ready</b>"), `it names the bot and shows the note as text (${missedRows()[0].textContent})`);
check($("#missed-summary").textContent.includes("Focus"), "the list says Focus is holding previews");
await shot("0-missed-list");
await press("#missed-clear");
await until(() => missedRows().length === 0 && $("#missed-list").textContent.includes("Nothing missed"), "Clear empties the list");
await quiet(false);
await until(() => !$("#missed-summary").textContent, "Focus off clears the note");
await press("#missed-close");
check($("#notch-pouch").dataset.view === "default", "✕ closes the missed list");
await collapse();
await until(() => !visible(missedChip()), "nothing missed and no Focus: the chip hides");
ok("missed previews: Focus moon, count, list, clear and close");

await press("#collapsed-bar");
for (const sel of ["[data-task=summarize]", "[data-task=proofread]", "#rewrite-chip", "#calendar-chip", "#transcript-chip"]) check(visible($(sel)), `${sel} shows when the notch opens`);
await shot("1-open");
ok("opening the notch shows Summarize, Proofread, Rewrite, Calendar and Transcript");

// --- Text tasks ---
const runTask = async (task, canReplace) => {
  await until(() => window.__sent.findLast((m) => m.type === "screenTask")?.task === task, `${task} asks for the text`);
  native({ action: "screenTaskText", task, source: canReplace ? "field" : "screen", text: "helo wrld", canReplace, app: "Notes" });
  await until(() => $("#result-text").textContent.includes("Model answer") && visible($("#result-copy")), `${task} shows its answer`);
};
await press("[data-task=summarize]");
await runTask("summarize", false);
check(!visible($("#result-replace")), "a summary can't replace text");
check((await copies("#result-copy")) === "Model answer.", "Copy copies the answer");
for (const label of ["Shorter", "Action items", "Draft a reply"]) {
  const chip = [...$("#refine-chips").children].find((b) => b.textContent === label);
  await press(chip, label);
  await until(() => [...$("#refine-chips").children].every((b) => !b.disabled), `${label} finishes`);
}
await press("#result-close");
check(visible($("[data-task=proofread]")), "closing the card brings the buttons back");
ok("Summarize, Copy, the three revisions and close");

await press("[data-task=proofread]");
await runTask("proofread", true);
await shot("2-proofread");
let n = window.__sent.length;
await press("#result-replace");
await until(() => sentSince(n, "replaceText"), "Replace hands the text back");
native({ action: "replaced", caption: "Replaced." });
await until(() => $("#notch-pouch").dataset.expanded === "false", "Replace closes the notch");
ok("Proofread and Replace");

await press("#collapsed-bar");
await press("#rewrite-chip");
await shot("3-rewrite");
await press("#rewrite-back");
check(visible($("#rewrite-chip")), "back returns to the buttons");
for (const prompt of ["starter-concise", "starter-simple", "starter-bullets", "starter-spanish", "mine", "all"]) {
  await press("#rewrite-chip");
  await press(`[data-prompt=${prompt}]`);
  await runTask("rewrite", true);
  await press("#result-close");
}
ok("Rewrite, its four choices and the person's own");

await press("#rewrite-chip");
check([...$("#rewrite-mine").children].map((b) => b.textContent).join() === "Tenant reply,For everyone <b>", "only this bot's and everyone's presets show");
await press("#next-bot-btn");
check($("#rewrite-mine").textContent.startsWith("Only Ben's"), "the other bot has its own");
if (!visible($("#rewrite-back"))) await press("#rewrite-chip");
await press("[data-prompt=bens]");
await until(() => $("#result-title").textContent === "Only Ben's", "its own preset is used");
await runTask("rewrite", true);
await press("#result-close");
await press("#prev-bot-btn");
n = window.__sent.length;
if (!visible($("#rewrite-edit"))) await press("#rewrite-chip");
await press("#rewrite-edit");
await until(() => sentSince(n, "openSettings")?.tab === "presets", "Edit opens the presets in Settings");
await until(() => $("#notch-pouch").dataset.expanded === "false", "Settings closes the notch");
await press("#collapsed-bar");
if (visible($("#rewrite-back"))) await press("#rewrite-back");
n = window.__sent.length;
await press("#settings-chip");
await until(() => sentSince(n, "openSettings")?.tab === "bots", "the gear opens Settings");
await press("#collapsed-bar");
ok("presets per bot, Edit and the Settings button");

// --- Talking to a bot ---
key("t");
check($("#type-input").value === "t" && visible($("#type-input")), "typing t starts a message");
key("Escape");
await say("hello");
await until(() => caption() === "Hi there.", "the reply shows");
check((await copies("#bot-status-caption")) === "Hi there.", "clicking the reply copies it");
ok("typing any letter, sending, and clicking the reply to copy it");

await say("slow");
await until(() => visible($("#stop-btn")) && $("#stop-elapsed").textContent === "1s", "the wait and its time show while sending");
await shot("4-waiting");
await press("#stop-btn");
await until(() => caption().startsWith("Stopped waiting"), "stopping says so");
check(!visible($("#stop-btn")), "the stop button goes away");
ok("stops waiting while the message is being sent");

await say("work");
await until(() => caption() === "Working…" && visible($("#stop-btn")), "a long reply shows as working");
await press("[data-task=summarize]");
check(!visible($("#stop-btn")), "a result card covers the wait");
await runTask("summarize", false);
await press("#result-close");
await until(() => visible($("#stop-btn")), "the wait is back after closing the card");
await press("#next-bot-btn");
check(!visible($("#stop-btn")) && $("#collapsed-name").textContent === "Ben", "the other bot isn't waiting");
await press("#prev-bot-btn");
await until(() => visible($("#stop-btn")), "the wait is still there for the first bot");
await press("#stop-btn");
await until(() => caption().startsWith("Stopped waiting"), "stopping a long reply says so");
await sleep(8300);
check(!visible($("#stop-btn")), "a stopped wait doesn't come back");
ok("stops waiting for a long reply, per bot");

// --- Transcript ---
await press("#transcript-chip");
await until(() => document.querySelectorAll(".transcript-msg").length === 4, "all messages are listed");
check(/You · .*\d:\d\d:\d\d/.test($(".transcript-msg.user").textContent), "messages have a speaker and time");
check((await copies(".transcript-msg:nth-child(2) button")) === "Hi there.", "one message can be copied");
check((await copies("#transcript-copy")).includes("Hi there."), "the conversation can be copied");
await say("html <img src=x onerror=__errors.push('injected')>");
await until(() => document.querySelectorAll(".transcript-msg").length === 6, "a message sent from here is listed");
check(!$(".transcript-list img"), "message text is never treated as HTML");
await say("long");
await until(() => $(".transcript-list").scrollHeight > $(".transcript-list").clientHeight, "a long conversation scrolls");
const list = $(".transcript-list");
check(list.scrollHeight - list.scrollTop - list.clientHeight < 2, "the newest message is in view");
await shot("5-transcript");
list.scrollTop = 0;
await notify("a", { status: "working" });
await sleep(300);
check(list.scrollTop === 0, "reading back isn't interrupted");
await press("#transcript-close");
check(visible($("[data-task=proofread]")), "closing the transcript brings the buttons back");
await press("#transcript-chip");
key("Escape");
check(visible($("#transcript-chip")), "Esc closes the transcript but not the notch");
ok("transcript, copying, scrolling and closing");

// --- Calendar ---
const localDay = (delta) => { const d = new Date(); d.setDate(d.getDate() + delta); return d.toLocaleDateString("en-CA"); };
const asked = () => window.__sent.findLast((m) => m.type === "calendarDay")?.date;
const at = (h, m = 0) => new Date().setHours(h, m, 0, 0);
check(!visible($("#calendar-view")), "the calendar is closed to begin with");
await press("#calendar-chip");
await until(() => asked() === localDay(0), "the calendar asks for today, in local time");
check(visible($("#calendar-view")) && !visible($("[data-task=proofread]")) && !visible($("#tap-to-type-btn")), "the calendar takes the whole notch");
check($("#calendar-date").textContent.startsWith("Today") && !visible($("#calendar-today")), "it is on today");
const details = { wholeDays: false, fromMs: at(9), toMs: at(10, 30), repeats: "", location: "", notes: "", organizer: "", people: [], link: null };
native({ action: "calendarDay", date: localDay(0), status: "ok", events: [
  { ...details, id: "holiday", wholeDays: true, fromMs: at(0), toMs: at(23, 59), title: "Holiday", calendar: "US Holidays", color: "#ff0000", allDay: true, startMs: at(0), endMs: null },
  { ...details, id: "overnight", fromMs: at(9) - 864e5, link: { join: false, label: "example.com" }, title: "Overnight", calendar: "Work", color: "#00ff00", allDay: false, startMs: null, endMs: at(6) },
  { ...details, id: "call", repeats: "Every week", location: "Room 4", organizer: "Ann", link: { join: true, label: "Zoom" },
    people: [{ name: "Jose", reply: "Going", me: true }, { name: "Ben", reply: "", me: false }],
    notes: "Agenda:<br>Leases &amp; pool<script>__errors.push('script')</script><img src=x onerror=__errors.push('notes')>", title: "<img src=x onerror=__errors.push('injected')>", calendar: "Work", color: "#00ff00", allDay: false, startMs: at(9), endMs: at(10, 30) }
] });
await until(() => document.querySelectorAll(".calendar-event").length === 3, "the day's events are listed");
check([...document.querySelectorAll(".calendar-event")].every(visible), "every event can be seen");
const times = [...document.querySelectorAll(".calendar-event-time")].map((t) => t.textContent);
check(times[0] === "All day" && /^Until 6:00/.test(times[1]) && /^9:00.* – 10:30/.test(times[2]), `event times (${times})`);
check(!$("#calendar-list img"), "event text is never treated as HTML");
await shot("5b-calendar");
check(document.querySelectorAll(".calendar-event-join").length === 1, "only the event with a meeting offers Join");
n = window.__sent.length;
await press(".calendar-event-join");
check(sentSince(n, "openEventLink")?.id === "call", "Join on a row opens that event's meeting");
check($("#event-detail").hidden, "Join doesn't open the details");
const row = (i) => document.querySelectorAll(".calendar-event-open")[i];
await press(row(2), "the call");
check(visible($("#event-detail")) && !visible($("#calendar-list")) && !visible($("#calendar-prev")), "clicking an event shows its details");
const shownText = $("#event-detail").textContent;
for (const text of ["Every week", "Room 4", "Ann", "Jose (you) · Going\nBen", "Agenda:\nLeases & pool", "10:30"]) check(shownText.includes(text), `details show ${text} (${shownText})`);
check(!$("#event-detail img") && !shownText.includes("script"), "invitation HTML is shown as text only");
await shot("5d-event");
n = window.__sent.length;
check($("#event-open-link").textContent === "Join on Zoom", "the meeting service is named");
await press("#event-open-link");
check(sentSince(n, "openEventLink")?.id === "call" && !("url" in sentSince(n, "openEventLink")), "the page names the event, never an address");
native({ action: "eventLinkFailed", id: "call" });
check($("#event-detail").textContent.startsWith("Couldn't open the link"), "a link that won't open says so");
native({ action: "nextBot" });
check(visible($("#event-detail")), "→ does nothing in an event");
await press("#event-back");
check(visible($("#calendar-list")) && visible($("#calendar-prev")) && $("#calendar-date").textContent.startsWith("Today"), "Back returns to the day");
await press(row(1), "the overnight event");
check($("#event-open-link").textContent === "Open example.com" && !$("#event-detail").textContent.includes("Couldn't"), "another link shows where it goes");
key("Escape");
check(visible($("#calendar-list")), "Esc returns to the day");
await press(row(0), "the holiday");
check(!visible($("#event-open-link")) && $("#event-detail").textContent.includes("All day"), "an event without a link has no button");
native({ action: "prevBot" });
check(visible($("#calendar-list")) && asked() === localDay(0), "← returns to the same day");
native({ action: "collapse" });
check($("#notch-pouch").dataset.expanded === "false", "opening a link closes the notch");
await press("#collapsed-bar");
if (!visible($("#calendar-view"))) await press("#calendar-chip");
ok("events: details, Join, links, Back, Esc and ←");
await press("#calendar-next");
await until(() => asked() === localDay(1) && $("#calendar-date").textContent.startsWith("Tomorrow"), "› shows tomorrow");
native({ action: "calendarDay", date: localDay(0), status: "ok", events: [{ title: "Late", calendar: "", color: "#000", allDay: true }] });
check(!$(".calendar-event"), "a late answer for another day is dropped");
native({ action: "calendarDay", date: localDay(1), status: "ok", events: [] });
await until(() => $("#calendar-list").textContent === "Nothing on this day.", "an empty day says so");
await press("#calendar-prev");
native({ action: "prevBot" });
await until(() => asked() === localDay(-1) && $("#calendar-date").textContent.startsWith("Yesterday"), "‹ and ← go back a day");
check($("#collapsed-name").textContent === "Ann", "← doesn't change the bot behind the calendar");
key("x");
check($("#type-form").hidden, "typing does nothing in the calendar");
await press("#calendar-today");
await until(() => asked() === localDay(0), "Today goes back to today");
native({ action: "calendarDay", date: localDay(0), status: "denied" });
await press("#calendar-privacy");
check(sentSince(0, "openCalendarPrivacy"), "without permission it offers System Settings");
await shot("5c-calendar-denied");
native({ action: "calendarDay", date: localDay(0), status: "error", error: "Calendar is broken." });
check($("#calendar-list").textContent === "Calendar is broken." && !visible($("#calendar-privacy")), "an error is shown");
await press("#calendar-close");
check(visible($("[data-task=proofread]")), "closing the calendar brings the buttons back");
await press("#calendar-chip");
key("Escape");
check(visible($("#calendar-chip")) && !visible($("#calendar-view")), "Esc closes the calendar but not the notch");
ok("calendar: events, days, permission, errors and closing");

// --- Unread ---
await collapse();
await notify("a", { text: "Rent is paid for Egger." });
await until(() => visible($("#collapsed-unread")), "a reply shows as unread");
await sleep(300);
check($("#notch-pouch").dataset.expanded === "false", "a reply leaves the notch closed");
check($("#notch-pouch").dataset.peek === "true", "a reply is previewed");
check($("#collapsed-unread").textContent === "1" && $("#collapsed-preview").textContent === "Rent is paid for Egger.", "count and preview");
await notify("b", { text: "Pool is at 84." });
await until(() => $("#collapsed-name").textContent === "Ben" && $("#collapsed-preview").textContent === "Pool is at 84.", "another bot's reply is previewed under its name");
check($("#collapsed-others").children.length === 1, "the first bot's unread reply shows as its dot");
await shot("6-preview");
await sleep(7300);
check($("#collapsed-name").textContent === "Ann" && $("#notch-pouch").dataset.peek === "false", "the preview gives way to the selected bot");
check($("#collapsed-others").children.length === 1 && visible($("#collapsed-unread")), "its count and the other bot's dot stay");
await shot("7-unread");
await press("#collapsed-bar");
await until(() => caption() === "Rent is paid for Egger." && $("#collapsed-unread").hidden, "opening shows the reply and marks it read");
await press("#next-bot-btn");
await until(() => caption() === "Pool is at 84." && $("#collapsed-others").children.length === 0, "the other bot's reply shows and is marked read");
await collapse();
check(!visible($("#collapsed-unread")), "nothing left unread");
check($("#collapsed-name").textContent === "Ben", "Ben is selected");
await notify("a", { text: "Lease is signed." });
await until(() => $("#collapsed-name").textContent === "Ann", "a reply from the bot that isn't selected is previewed too");
await press("#collapsed-bar");
await until(() => caption() === "Lease is signed." && $("#collapsed-name").textContent === "Ann", "opening a preview opens its bot");
await collapse();
check(!visible($("#collapsed-unread")), "a previewed reply that was opened is read");
const preference = (body) => fetch("/api/settings/preferences", {
  method: "POST",
  headers: { Authorization: `Bearer ${window.__MAUSBOT_NOTCH_AUTH_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify(body)
});
await preference({ openOnReply: true });
await sleep(300);
await notify("a", { text: "Opens by itself." });
await until(() => $("#notch-pouch").dataset.expanded === "true" && caption() === "Opens by itself.", "a reply opens the notch when Settings says so");
check(window.__sent.findLast((m) => m.type === "hitRect").isPassive, "and doesn't take the keyboard");
native({ action: "toggleExpand" });
await until(() => visible($("#collapsed-unread")), "an untouched reply stays unread");
await press("#collapsed-bar");
await collapse();
await preference({ openOnReply: false });
ok("unread count, preview and marking read, per bot");

// --- Live progress on the closed notch ---
const activity = () => $("#collapsed-activity-text").textContent;
const activityKind = () => $("#notch-pouch").dataset.activity;
await press("#collapsed-bar");
await say("work");
await until(() => caption() === "Working…", "Ann starts working");
await collapse();
await until(() => activityKind() === "working" && visible($("#collapsed-activity")), "the closed notch shows the work");
check($("#collapsed-name").textContent === "Ann" && activity() === "working · <1 min", `the bot and the time show (${activity()})`);
check(getComputedStyle($(".collapsed-spinner")).display !== "none", "a spinner shows while working");
const busy = $("#notch-pouch").getBoundingClientRect();
const busyNotchLeft = busy.left + (busy.width - notchW) / 2;
check(Math.abs(busy.height - notchH) < 0.5 && Math.abs(busy.top) < 0.5, "the working notch stays inside the menu bar");
check($("#collapsed-name").getBoundingClientRect().right <= busyNotchLeft + 0.5, "the working bot's name stays left of the camera notch");
check($("#collapsed-activity").getBoundingClientRect().left >= busyNotchLeft + notchW - 0.5, "the progress stays right of the camera notch");
check($("#collapsed-activity").getBoundingClientRect().right <= busy.right + 0.5, "the progress fits in its wing");
check(visible(badge()) && !visible($(".collapsed-board-label")) && badge().getBoundingClientRect().right <= $("#collapsed-activity").getBoundingClientRect().left + 0.5, "the board count stays beside the progress, without its label");
await shot("8-working");
const realNow = Date.now;
Date.now = () => realNow() + 4 * 60000 + 5000;
await until(() => activity() === "working · 4 min", "the elapsed time updates by itself");
Date.now = realNow;
await until(() => activity() === "working · <1 min", "and follows the clock back");
await notify("b", { status: "working" });
await until(() => $("#collapsed-name").textContent === "Ben" && visible($("#collapsed-activity-more")) && $("#collapsed-activity-more").textContent === "+1", "a second bot shows as the latest, with a count");
check($("#collapsed-activity").getBoundingClientRect().right <= $("#notch-pouch").getBoundingClientRect().right + 0.5, "two working bots still fit");
await shot("9-two-working");
await notify("b", { text: "Pool heater is on." });
await until(() => $("#collapsed-activity-more").hidden && activityKind() === "working", "one finishing leaves the other working");
await notify("a", { text: "Lease renewal drafted." });
await until(() => activityKind() === "done" && $("#collapsed-activity-icon").textContent === "✅" && visible($("#collapsed-activity")), "the last reply turns into ✅");
check(getComputedStyle($(".collapsed-spinner")).display === "none", "no spinner once done");
await shot("10-done");
await press("#collapsed-bar");
check(activityKind() === "none", "opening the notch clears ✅");
await say("fail");
await until(() => caption().startsWith("⚠️"), "a failed message says so");
await collapse();
await until(() => activityKind() === "failed" && activity() === "failed" && $("#collapsed-activity-icon").textContent === "⚠️", "a failure shows ⚠️, not a stuck spinner");
await shot("11-failed");
await press("#collapsed-bar");
await collapse();
check(activityKind() === "none", "a seen failure goes away");
ok("live progress on the closed notch: spinner, minutes, several bots, ✅ and ⚠️");

// --- Double-command draft still works on top of all this ---
await press("#collapsed-bar");
await press("#transcript-chip");
native({ action: "screenAnswerReading", id: 7 });
check(visible($("#bot-status-caption")), "a draft closes the transcript");
n = window.__sent.length;
native({ action: "draftReply", id: 7, context: { kind: "chat", app: "Slack", body: "Friday ok?" }, destination: "cursor" });
await until(() => sentSince(n, "writeDraft")?.id === 7, "the draft is handed back to be written");
native({ action: "draftWriteFailed", id: 7, error: "Not there." });
await until(() => caption().startsWith("Not there."), "a failed write keeps the draft to copy");
check((await copies("#bot-status-caption")) === "Model answer.", "the draft can be copied");
await press("#prev-bot-btn");
check(!caption().includes("Model answer.") && $("#notch-pouch").dataset.draft === "false", "switching bots drops the old draft");
ok("double-command draft");

// --- Nothing missed ---
const missed = [...document.querySelectorAll("button")].map(buttonName).filter((b) => !pressed.has(b));
check(missed.length === 0, `buttons this test never pressed: ${missed.join(", ")}`);
check(pressed.has("refine") && pressed.has("row-copy"), "revision and message Copy buttons were pressed");
check(window.__errors.length === 0, "the page reported errors");
ok(`every button was pressed (${pressed.size}) and the page reported no errors`);
return log.join("\n");
