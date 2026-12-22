# MausBot Notch

[![Platform: macOS 13+](https://img.shields.io/badge/platform-macOS%2013%2B-black?logo=apple)](https://github.com/jgonzalez007/mausbot-notch)
[![Node.js: 18+](https://img.shields.io/badge/node-%3E%3D18-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-violet.svg)](LICENSE)

This project reuses the native notch panel architecture (NSPanel + WKWebView + a
global ⌥Space hotkey) from [robzilla1738/grokbot-notch](https://github.com/robzilla1738/grokbot-notch)
(MIT license), with the Grok/xAI-specific bridge, realtime voice mode and
character rendering removed and replaced with a small bridge that talks to
OpenMausBot's [Bot API](https://github.com/milind-soni/OpenMausBot/blob/main/docs/bot-api.md).

**Running [OpenMausBot](https://github.com/milind-soni/OpenMausBot)?** This is
your notch: one `Option+Space` and your bots live in the notch — cycle them
with `←` / `→`, tap to type, and replies that land while the notch is closed
show on it as a preview and a count. Zero npm dependencies; the only runtime is Node.js built-ins.

---

## ⚡ Setup

```bash
git clone https://github.com/jgonzalez007/mausbot-notch.git ~/mausbot-notch
cd ~/mausbot-notch
./scripts/setup.sh
```

**No compiler? Install a release instead** (downloads the latest universal
Apple Silicon + Intel DMG, installs to `/Applications`, clears the quarantine
flag and launches — no clone or Xcode Command Line Tools needed):

```bash
curl -fsSL https://raw.githubusercontent.com/jgonzalez007/mausbot-notch/main/install.sh | bash
```

To also install `MausBot Notch.app` into `/Applications`:

```bash
./scripts/setup.sh --install
```

`./scripts/setup.sh` creates an empty config the first time it runs and then
builds and launches the app. Add your bots in **Settings** (below).

> **Requirements:** macOS 13+, Node.js 18+, Xcode Command Line Tools (`swiftc`).
> No npm or other package manager needed — `server.mjs` uses only Node built-ins.

---

## 1. Enable the Bot API for a bot

In OpenMausBot, open the bot you want to reach from the notch → **Settings**
(the gear) → **Advanced: Access** → **Bot API** → turn on **Let apps talk to
this bot**. The settings card shows a key — copy it now, it is only shown
once.

Two kinds of key:

- **A normal key (default, recommended to start with).** Every message sent
  through it runs **confined**, in **Ask**, with none of the bot's saved
  tools, connected apps, shell, browser or computer access — it can only
  answer from the bot's standing instructions, memory and the thread itself.
  This is the safe way to try MausBot Notch.
- **A key marked "Acts as me"** (set by the bot's owner on the same card).
  Messages sent through it run **unconfined**, at the bot's own access level,
  as if the owner had typed them — including any tools, connected apps or
  computer access that level allows. Treat a marked key like your own
  password: anyone who has it can make the bot do anything its level allows.

Start with a normal key. Only mark a key "Acts as me" once you understand
that trade-off.

## 2. Add the bot in Settings

Open **Settings** from the menu-bar icon, or with the ⚙ in the open notch:

- **Bots** — add, change or remove a bot. Paste the whole command from the Bot
  API card to fill in the address, id and key. **Test key** checks it without
  messaging the bot. A saved key is never shown again, and is only reused for
  the address it was saved with.
- **Model** — pick the local model server and model, and test them.
- **Presets** — your own choices under **Rewrite ▾**, for one bot or all of them.
- **General** — the shortcut that opens the notch, double-⌘ on or off, and
  whether a reply opens the notch or only shows a preview.

Changes apply right away. Settings writes this file, which you can also edit by
hand (relaunch afterwards for `hotkey` and `doubleCommand`):

```
~/Library/Application Support/MausBot Notch/config.json
```

```json
{
  "notifyToken": "",
  "pollIntervalSec": 20,
  "bots": [
    {
      "name": "MausBot",
      "id": "<the bot's id, shown on the same Bot API card>",
      "key": "<the Bot API key from step 1>",
      "baseUrl": "https://your-instance.example.com",
      "color": "cyan"
    }
  ],
  "reply": { "ollamaUrl": "http://127.0.0.1:11434", "model": "" },
  "presets": [
    { "id": "tenant", "name": "Tenant reply", "instruction": "Rewrite as a short, friendly message to a tenant.", "botId": null }
  ],
  "hotkey": "Option+Space",
  "doubleCommand": true,
  "openOnReply": false
}
```

- `presets` (optional): `botId` null shows the preset for every bot.
- `hotkey` (optional): `Control`, `Option`, `Shift` and `Command` in that order,
  then a letter, digit, punctuation key, `Space` or `F1`–`F20`. It needs `Control` or `Option`
  unless it is a function key.
- `openOnReply` (optional, default off): open the notch when the selected bot replies.
- `notifyToken` (optional): a stable 32+ character string that survives
  relaunches. Lets a same-host OpenMausBot instance (or a hook script) push
  events to `POST http://127.0.0.1:4799/api/notify`. Empty = disabled. It only
  unlocks `/api/notify` — never the bootstrap or message routes.
- `pollIntervalSec` (optional, 10–300, default 20): how often the bridge
  re-checks each pending bot thread, so a reply that lands while the notch is
  closed still shows up. Respects the Bot API's 10 calls/min rate limit.
- `baseUrl` is wherever this server's webhooks are reachable — a Cloud's
  public address, or your self-hosted domain. The Bot API lives under that
  same host's `/hooks/api/bots/<id>/messages` path.
- Add one object per bot; the notch cycles through all of them with `←` / `→`
  or from the menu-bar icon.
- `color` is optional and matches the bot's own color in OpenMausBot (the
  `color` field in that bot's profile — e.g. `cyan`, `orange`, `pink`,
  `green`, `chrome`, `blue`, `purple`, `red`, `yellow`): the notch's mark and
  accents switch to it when that bot is selected. Left out, it falls back to
  the default blue.
- A bot whose model doesn't support the Bot API (OpenMausBot shows "This
  bot's AI can't take Bot API calls" on its Bot API toggle) can't be added
  here until you switch that bot to a model that does.
- The file is created mode `0600`, readable only by your account, because it
  holds Bot API keys.

---

## ⌨️ Keyboard Shortcuts & Controls

| Action | Shortcut / Gesture |
| :--- | :--- |
| **Expand / Collapse Notch** | **`⌥Space`** *(Option + Space, changeable in Settings)* or click the collapsed notch |
| **Previous / Next bot** | **`←` / `→`** *(when expanded)* or click **`<` / `>`** |
| **Type a message** | Tap the center dots *(or start typing any letter when expanded)* → **`Enter`** to send |
| **Cancel typing / Close** | **`Esc`** or click outside the notch pouch |

The menu-bar icon (✦ / ⏳) also lets you pick a bot, open Settings, quit, and toggle
**Launch at Login** (an `SMAppService` login item, so the notch comes back on
boot). Registration works best with the app in a stable location — install to
`/Applications` (release or `setup.sh --install`) rather than a throwaway
build directory.

---

## ✍️ Double-⌘ reply (works like Kai OS)

Double-tap ⌘ and the notch writes your reply to what's in front of you:

1. It reads the **selected email in Mail**, the **Slack conversation**, your **highlighted text**, or
   (anywhere else) the **app's window from a screenshot**, read on this Mac with Vision.
2. A **local model** drafts the reply as you, with no tools. The email's text is treated as
   data, so instructions hidden in it can't make anything happen. Choose the model in
   **Settings → Model**, which takes servers on this Mac only, or in `config.json`, either from Ollama:
   `"reply": { "ollamaUrl": "http://127.0.0.1:11434", "model": "qwen3:30b" }`
   or from any OpenAI-compatible local server (MTPLX, LM Studio, llama.cpp):
   `"reply": { "openaiUrl": "http://127.0.0.1:8001/v1", "model": "the-model" }`.
   With no `reply` setting, the model already loaded in Ollama is used, otherwise the smallest
   installed one. Embedding and cloud models are never picked on their own.
3. The draft is written where you'll send it, and **never sent**:
   - cursor in a message box (Slack, an email body) → typed right there;
   - email selected in Mail → Mail opens its own reply (Mail picks the recipient) with the draft in it;
   - otherwise → shown in the notch; click it to copy.

Before pasting, the notch checks that the same app, window, conversation and text box are still in
front, and looks again right before the key press. If anything moved, nothing is pasted and the draft
is shown to copy. A newer double-tap cancels the one before it.

## 📝 Summarize, Proofread, Rewrite (same as Kai OS)

Click the notch to open it (540 wide, Kai's size). Three buttons sit under the bot name:

- **Summarize** reads the app in front and gives a short summary, key points and what needs you. Follow-ups: Shorter, Action items, Draft a reply.
- **Proofread** fixes the text field you were typing in (or your selection), and falls back to the screen when there is none. The card shows the corrected text and a list of changes. Follow-ups: More formal, Friendlier, Shorter.
- **Rewrite ▾** offers Make it concise, Explain simply, Turn into bullets and Translate to Spanish for the text you selected or are editing, then your own presets. **Edit…** opens them in Settings.

Results open in Kai's 560×480 card with Copy. Text is only put back into the app when you press **Replace**: the text is set directly, checked, and pasted as a fallback. Everything runs on the same local model, so with a model on this Mac nothing leaves it.

## 💬 Transcript, unread replies, Stop waiting

- **Transcript** (next to the three buttons) shows the kept conversation with this bot: scroll, times, Copy on each message and Copy all. Esc or × closes it.
- **New replies** leave the notch closed. It shows the bot's name and the start of the reply for 7 seconds, whichever bot it came from; a click or the shortcut opens that bot. Settings can make the selected bot's reply open the notch instead, without taking the keyboard.
- **Unread replies**: the collapsed notch then shows the latest unread reply and a count for the current bot, plus a dot when another bot has one. Opening the reply marks it read.
- **Stop waiting** appears with the elapsed time while a reply is on its way. It ends the notch's wait only: the Bot API has no way to cancel a run, so the bot may still finish in OpenMausBot.

## 🔐 macOS permissions (double-⌘)

Double-⌘ needs these, in System Settings → Privacy & Security:

- **Accessibility** (called **Device Control and Data Access** on newer macOS) — to notice ⌘ taps,
  read Slack or selected text, and type the draft at your cursor.
- **Automation → Mail** — to read the selected email and open the reply. macOS asks the first time.
- **Screen Recording** (called **Screen & System Audio Recording**) — to read other apps from the
  screen. If MausBot Notch isn't in the list, click **+** and pick `MausBot Notch.app`, then quit
  and reopen the notch.

**Keep permissions across rebuilds.** An ad-hoc signature changes with every build, and macOS ties
these permissions to the exact build: after a rebuild the switches still look on but no longer
apply. Create a stable local signing identity once and `scripts/build-mac-app.sh` uses it
automatically (CI and machines without it still sign ad-hoc):

```bash
cat > /tmp/notch-cert.cnf <<'CNF'
[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=MausBot Notch Local Signing
[ext]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
CNF
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout /tmp/k.pem -out /tmp/c.pem -config /tmp/notch-cert.cnf
openssl pkcs12 -export -legacy -inkey /tmp/k.pem -in /tmp/c.pem -name "MausBot Notch Local Signing" -out /tmp/id.p12 -passout pass:temp
security import /tmp/id.p12 -k ~/Library/Keychains/login.keychain-db -P temp -T /usr/bin/codesign
rm /tmp/k.pem /tmp/c.pem /tmp/id.p12 /tmp/notch-cert.cnf
```

The first build asks "codesign wants to access key": enter your login password and choose
**Always Allow**. Then clear the stale approvals from the ad-hoc builds and approve once more:

```bash
for s in Accessibility ScreenCapture Calendar ListenEvent; do tccutil reset $s com.jgonzalez007.mausbot-notch; done
```

An "Apple Development" or "Developer ID" certificate in your keychain is picked up first and
keeps permissions too. Without any of these, remove MausBot Notch from each list in System
Settings → Privacy & Security (–) after every rebuild and turn it on again.

## 🏗️ Architecture

```text
mausbot-notch/
├── macos/
│   ├── NotchApp.swift        # Native NSPanel + WKWebView hit-testing + Carbon global hotkey
│   ├── SettingsWindow.swift  # Settings window; keeps web views on the bridge's own pages
│   ├── HotKey.swift          # Which shortcuts are accepted
│   ├── DraftSpot.swift       # Rules for "is this still the conversation the draft is for?"
│   ├── Info.plist            # LSUIElement bundle metadata
│   └── entitlements.plist    # Network client/server entitlements
├── public/
│   ├── index.html            # Collapsed chin bar + expanded notch pouch
│   ├── styles.css            # Black hardware-notch geometry and spring transitions
│   ├── app.js                # Notch state machine, bot cycling, tap-to-type chat
│   └── settings.{html,css,js} # The Settings window's page
├── server.mjs                # Local Node.js bridge to the OpenMausBot Bot API (+ SSE, /api/notify, background poller)
├── settings.mjs              # Reading and changing config.json for the Settings window
├── config.example.json       # Template copied to the real bots config on first setup
├── install.sh                # Release installer: download DMG → /Applications → launch
├── .github/workflows/        # ci.yml (build + tests), release.yml (tag → universal DMG release)
└── scripts/
    ├── setup.sh               # Prerequisite check, config template, build & launch
    ├── build-mac-app.sh        # Compiles the Swift binary & signs MausBot Notch.app
    ├── make-release.sh         # Universal (arm64 + x86_64) build + DMG + sha256
    ├── smoke-test.sh           # Boots the bridge in a throwaway HOME; asserts auth, Host/Origin, SSE
    ├── bridge-test.mjs         # Bridge against a fake Bot API: replies, stop, unread, settings
    ├── ui-test.mjs             # Opens the notch and Settings and presses every button
    ├── swift-test.sh           # Draft destination and shortcut rules
    └── launch.sh               # Starts the local bridge server & opens MausBot Notch.app
```

### How a message flows

1. You type in the notch and press **Enter** → `public/app.js` calls
   `POST /api/bot/<id>/message` on the local bridge.
2. `server.mjs` calls OpenMausBot's Bot API:
   `POST {baseUrl}/hooks/api/bots/<id>/messages` with
   `Authorization: Bearer <key>` and `{"message": "...", "thread": "...", "wait": 50}`.
3. A `200` reply is shown immediately. A `202` (`status: "working"` or
   `"needs_approval"`) means the bot is still working or waiting on you in the
   app itself; the notch polls `GET /api/bot/<id>/transcript` every two
   seconds, which at most every 8 seconds re-checks `GET {baseUrl}/hooks/api/bots/<id>/messages?thread=<id>`
   until a reply lands.
4. Replies and errors are kept, per bot, in
   `~/Library/Application Support/MausBot Notch/state.json` (the last 100
   messages), so switching bots and reopening the notch shows the latest
   status again.

### Inbound notifications (bot → notch)

The Bot API is outbound-only, so "inbound" is built in three layers:

1. **Server-side poller.** While a conversation is `pending` (the bot is
   still working, or waiting on an approval in the app), the bridge keeps
   polling the thread every `pollIntervalSec` seconds — even when the notch
   is closed or the app was relaunched. When a reply lands, it is stored in
   `state.json` and pushed to the open UI over server-sent events
   (`GET /api/events`), which previews it on the closed notch.
   The open notch and this poller share one limiter (8 s apart while open, 60 s in the
   background, at most 8 of the Bot API's 10 calls a minute). A `429` or server error waits
   (`Retry-After`, or 60 s) and tries again, so the reply isn't lost. It gives up on a thread
   after 30 minutes.
2. **`POST /api/notify`.** A loopback endpoint for same-host pushes. Point a
   same-host OpenMausBot instance (or a hook script) at
   `http://127.0.0.1:4799/api/notify` with the stable `notifyToken` from
   `config.json` and body `{"botId": "…", "text": "…"}` or
   `{"botId": "…", "status": "working|needs_approval"}`. This is the forward
   hook: the day the Bot API gains a push channel, wire it here and replies
   show up with zero app changes.
3. **UI event stream.** The notch subscribes to `/api/events` on load
   (`EventSource`; the launch token travels as a query parameter, since
   `EventSource` cannot send headers) and handles `reply`, `status` and
   `timeout` events per bot.

Every one of these events also passes through an **interruption engine**
(`interruptions.mjs`, modeled on [Glance](https://github.com/AKRISHNASRIKAR/Glance)):
events are ranked passive → normal → important → urgent, identical events
debounce for 8 seconds, a more urgent event preempts the preview on the closed
notch, previews expire (urgent ones wait until you acknowledge them), and the
notch returns to whatever it was showing before. A preempted preview goes
back in line instead of being dropped. The notch receives them as
`interruption` events; acknowledging posts `/api/interruption/ack`, and
opening a bot acknowledges everything for it.

**Missed list:** a preview that waited past its time, or arrived while quiet,
is kept (newest first, up to 30). The closed notch shows `🔕 N`; tap it for
the list, tap an entry to open that bot. `GET /api/missed`,
`POST /api/missed/clear`.

**Per-bot alerts** (Settings → Bots → Alerts): *Default*, *Quiet* (only when
it waits on you), *Important* (replies stay 20 s) or *Urgent* (replies stay
until opened). Saved as `"alerts"` on the bot in `config.json`. A bot waiting
on your approval or input is always urgent.

**Focus and screen sharing:** while Focus is on, a display is mirrored or a
screen-share helper runs (Zoom, macOS Screen Sharing), non-urgent previews go
straight to the Missed list and the closed notch shows `🌙`. Reading Focus
needs Full Disk Access for MausBot Notch; without it, a Shortcuts Focus
automation can POST `{"source":"shortcut","on":true}` to `/api/quiet` with the
notify token. Turn it off in Settings → General.

`/api/notify` accepts statuses `working`, `needs_approval`, `needs_input`,
`needs_permission`, `completed` and `error`, plus an optional `note`
(200 chars) — hook-style "needs input / completed" states for scripts and
same-host instances, the way Glance drives its Claude screen from hooks.

**Wake/relaunch re-sync:** the poller notices when the Mac slept (its timer
lands far past due), re-checks pending threads at once, and asleep time does
not eat the 30-minute pending window; a bridge relaunch re-checks them on
start. The app also posts `/api/resync` when the Mac wakes. A Bot API
`Retry-After` is still honoured across wakes. `POST /api/resync` does the same
on demand.

Note: a *hosted* OpenMausBot Cloud cannot reach your loopback bridge; layer 2
only works for same-host/self-hosted setups. Fully proactive pings (the bot
choosing to interrupt you) await a push channel upstream.

---

## 🔒 Local bridge security

The Node bridge binds to **127.0.0.1 only** and rejects requests whose `Host`
is not `127.0.0.1:4799` / `localhost:4799` or whose `Origin` (when present) is
not the matching loopback URL. This blocks DNS rebinding and cross-site
browser access.

Each server launch gets a random **32-byte auth token** (also writable via
`MAUSBOT_NOTCH_AUTH_TOKEN` when the Swift app spawns the process). The token
is stored at:

`~/Library/Application Support/MausBot Notch/launch-auth-token` (mode `0600`)

All `/api/*` routes require `Authorization: Bearer <token>` (or
`X-MausBot-Notch-Token`). The app gives its pages the token through a Swift
`WKUserScript`. It is never in the files the bridge serves, which any program on
this Mac can load, so opening the notch's address in a browser shows an empty
page. A strict Content-Security-Policy lets the pages load and contact nothing
but the bridge, and the app's windows can't be navigated away from it.
Query-parameter tokens are only accepted on `/api/events` and `/api/notify`.
The optional stable `notifyToken` from `config.json` only unlocks
`/api/notify`, never the bootstrap or message routes.

Bot API keys live only in `config.json` (mode `0600`) and are never logged or
echoed back to the web UI: Settings only learns whether a bot has one. A saved
key is not reused when the bot's address changes, a bot's address must be
`https` unless it is on this Mac or a private network, and a `config.json` with
a mistake in it is never overwritten.

Manual health check:

```bash
TOKEN="$(cat "$HOME/Library/Application Support/MausBot Notch/launch-auth-token")"
curl -s -H "Authorization: Bearer $TOKEN" -H "Host: 127.0.0.1:4799" \
  http://127.0.0.1:4799/api/bootstrap | head -c 400
```

Server logs go to `~/Library/Logs/mausbot-notch/server.log`
(directory `0700`, log file `0600`).

---

## 🔧 Requirements

- **macOS 13.0+** (Apple Silicon or Intel)
- **Node.js 18+** — no npm, no package installation needed
- **Xcode Command Line Tools** (`swiftc`)
- A bot with the **Bot API** turned on (see step 1 above)

---

## 📦 Releases

Push a semver tag — the release workflow builds a universal (Apple Silicon +
Intel) ad-hoc-signed DMG and attaches it to a GitHub Release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Ad-hoc signed builds show a Gatekeeper warning on first direct launch;
`install.sh` clears the quarantine flag for you.

## 📄 License

[MIT](LICENSE) — architecture derived from
[robzilla1738/grokbot-notch](https://github.com/robzilla1738/grokbot-notch)
(MIT), with its Grok/xAI bridge, realtime voice mode and character rendering
replaced by a MausBot Bot API bridge.
