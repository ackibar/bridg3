# Bridg3

Bridg3 is a desktop app (macOS and Windows) for running AI coding agents on your own computers and following them from your phone. Claude Code, Codex, Gemini CLI and OpenCode run as workers in one panel, so you can use the subscriptions you already have side by side; one model can hand a job to another and get the report back. You can add a second computer to the same setup, watch quota for each account, and from the phone read what a session is doing, answer its questions, approve tool calls, start tasks and send files back and forth. Everything runs on your own machine by default; no account and no hosted server are needed.

This is a personal project shared as is. Parts of the code (comments, identifiers, some UI strings) are in Turkish.

## Download

Prebuilt packages will be on the [Releases page](https://github.com/ackibar/bridg3/releases): a Windows zip, a macOS dmg and an Android APK. They are ad-hoc signed only, so the system asks for confirmation on first open (on macOS: right click, Open). To build them yourself, see [Build](#build) and [Phone app](#phone-app).

## Features

Each item says whether it is on in a fresh install. Settings names are given as they appear in the app.

- **Use the subscriptions you already have, from one panel.** Claude Code, Codex, Gemini CLI and OpenCode run as workers on your own computer, each through its own official CLI and your own sign-in. When one runs low on quota, work can go to another.
- **Settings > Add worker.** Add or remove Claude Code, Codex CLI, Gemini CLI, OpenCode, Claude API and Gemini API workers in one place. The list shows whether each CLI is installed and signed in. When a CLI worker is added, Bridg3's MCP server is added to that CLI's config (a backup is written first and the rest of the file is kept).
- **Other models through OpenCode.** OpenCode connects to free models, local models (Ollama, LM Studio) and API-key providers such as OpenRouter, Groq, DeepSeek or Mistral, so most AI services can work as a worker.
- **One model gives work to another.** A session uses the `gorev_gonder` MCP tool to send a job to another worker, for example Claude to Codex or Codex to Gemini. The report comes back to the session that sent it. Background workers have limits: they can't send work to paid API workers or to themselves, one job can open at most 3 sub-jobs, and a sub-job can't open another one.
- **Second computer.** A Mac or Windows computer joins the first one with a 6-digit code and the first computer approves it. See [Adding a second computer](#adding-a-second-computer).
- **Quota watch.** The Workers panel shows quota for Claude and Codex from their local logs. Gemini CLI quota can't be read without calling the model, so it shows as unknown and the hourly job limit covers it. When a session hits a limit, a card suggests moving to another provider; the switch runs only if you confirm.
- **Settings > Dispatch and limits** (macOS and Windows):
  - Automatic dispatch: **off**. When on, waiting jobs go to free workers every ten minutes.
  - Speed mode (automatic, calm, full throttle): **automatic**. It sets how hard workers are used based on the quota left.
  - Routines: **off**. When on, a routine on a subscription worker runs at most every 30 minutes.
  - Jobs at once: **1** per subscription account across all computers, can be raised to 2. API workers have no limit.
  - Hourly job limit: **20**, for a subscription worker whose quota can't be read.
  - Terminal from phone: **off**.
- **Built-in terminal.** The desktop app has a terminal for "This machine". Add an SSH target under Settings > Terminal targets to open a shell on another computer (the target must accept key login without a password). This is only a terminal; two Bridg3 computers talk to each other through the pairing above, not SSH. Each command from the phone is signed by a trusted phone and logged to `terminal.log`.
- **Session notes.** Old sessions are turned into short notes and the raw logs are removed only after the note passes a check. Secrets are masked; if a model is needed, only free OpenCode models are used. **Off by default**: turn on "Archive old sessions" under Settings > Session archive.
- **Shared folder.** Files can be shared through a sync folder that is already on your computer: Google Drive, Dropbox, OneDrive, iCloud Drive or any other folder. There is no OAuth; Bridg3 only uses the local folder.
- **Claude API and Gemini API workers.** Paid workers billed per token on your own key. Each has a monthly dollar limit and only takes work sent to it by name. **Off by default**: enter the key under Settings > Claude API or Settings > Gemini API. Keys are stored with the operating system's secure storage and shown masked.
- **Phone access.** Pair the phone by QR code or 6-digit code (valid 10 minutes, one use); the computer gives it a key only after you press Allow. An optional Cloudflare quick tunnel lets the phone reach the computer outside your Wi-Fi.
- **Extra modules** (Tezgâh, Yayın Merkezi, finance, Premiere): **off by default**, turned on in Settings.

## Provider rules

Bridg3 is built to stay inside the providers' terms:

- **Official CLIs only.** Subscription workers run the provider's own program (`claude -p`, `codex exec`, `gemini -p`). Bridg3 never reads, copies or passes on a sign-in token, and it removes token variables such as `CLAUDE_CODE_OAUTH_TOKEN` from the programs it starts.
- **One connection per company.** Anthropic: Claude Code or Claude API. OpenAI: Codex or an OpenAI API address. Google: Gemini CLI or Gemini API. While one is connected, the other option for the same company is greyed out, and there is no option for a second account. Choosing a model inside a connection (for example Opus or Sonnet) is up to you.
- **Your own account on each computer.** On a second computer, sign in to each CLI with the same account you use on the first one. Don't share an account with other people. Jobs at once are counted per account across all computers, so two computers don't double the load on one subscription.
- **No subscription logins inside OpenCode.** If OpenCode has a Claude or ChatGPT subscription login plugin, the OpenCode worker can't be added, and `anthropic/*` and `openai/*` models are never given to it.
- **Gentle by default.** One job at a time per subscription account across all computers, no new jobs past 80% of quota, a pause until the quota resets (or one hour) after a rate limit error, no automatic retries, and automatic dispatch and routines start off.
- **No Antigravity.** Bridg3 does not drive Google Antigravity or use its quota. For Gemini, use the Gemini CLI or the Gemini API.

Providers can change their terms; check them for your own plan.

## Status

This is a personal project shared as is, and there is no support guarantee. I use a different, personal version every day: it runs on my own server and device layout (the `bizim` mode in the code) and has been shaped by months of use. This public version is the self-hosted mode built from it; it shares most of the code, but it is newer and has seen far less real use. The Windows build has been tried end to end: setup wizard, QR pairing, tunnel and a Claude session.

The newest parts pass the automated tests but have not been tried on real devices yet: Add worker, the Gemini CLI worker, Dispatch and limits, the rate limit pause, giving work between two computers, and the macOS build with the phone app. Expect rough edges there.

## Adding a second computer

The first computer runs the local server. The second computer (Mac or Windows) joins it and uses the same server; the phone pairs with the first computer only.

1. Install Bridg3 on both computers. Finish the setup wizard on the first one.
2. Put both computers on the same local network.
3. On the first computer, open Settings > Devices > Add device. It shows a QR code and a 6-digit code (valid 10 minutes, one use).
4. On the second computer, start Bridg3. In the wizard choose "Connect to my existing Bridg3" and type the 6-digit code. You can also paste the text of the QR code (`bridg3://bagla?...`), which works without searching the network.
5. The second computer finds the first one on the network (port 47321) and sends the code. A request appears on the first computer; press Allow.
6. The second computer saves its key and finishes setup. It now shows under computers in the device list.

The join logic is in `masaustu/ana/ilk-kurulum.js` (`yerelKatil`) and `sunucu/public/yerel-eslesme.js`; the server side is `mac-sunucu/eslesme.mjs`. If port 47321 is taken on the first computer, another port is used and only the QR text works.

## Connecting Codex, Gemini and other models

All of these are optional. Install the CLI and sign in once with the provider's own command, then add it under Settings > Add worker.

- **Codex:** `npm i -g @openai/codex`, then `codex login`.
- **Gemini CLI:** install Google's Gemini CLI (`gemini`) and sign in by running it once.
- **OpenCode:** install the OpenCode CLI (`opencode`) and set up a free, local or API-key provider. Paid OpenRouter models are used only if you set `opencode_ucretli: true`.
- **Claude API / Gemini API:** paste your key under Settings > Claude API or Settings > Gemini API, then turn the worker on.

Keep to one connection per company (see [Provider rules](#provider-rules)).

## Phone app

The phone interface is a web app in `sunucu/public`, and the local server serves it. You can open it in the phone's browser at the computer's address (on the same Wi-Fi) or at the tunnel address.

The Android app is a Capacitor shell around the same interface:

```
cd android
npm ci
npm run apk
```

`npm run apk` runs `hazirla.mjs` (copies `../sunucu/public` into `www/` and bundles the native plugins into `www/yerel.js`), then `cap sync android` and a Gradle release build. The script expects JDK 21 at the Homebrew `openjdk@21` path; change `JAVA_HOME` in `android/package.json` if yours is elsewhere. You also need the Android SDK. For a signed APK, point `BRIDG3_IMZA` to a `keystore.properties` file; without it the release build is unsigned. Push notifications need your own `google-services.json` in `android/android/app/`.

There is no iOS app. On an iPhone you can use the same web interface in the browser, or wrap it yourself the same way.

## Architecture

- `masaustu/`: Electron desktop app. On first launch it shows a setup wizard, starts a small local server and shows a QR code with a 6-digit pairing code (port 47321) for the phone.
- `masaustu/ana/tunel.js`: optional Cloudflare quick tunnel. `cloudflared` is bundled into packaged builds at a pinned version with a SHA-256 check, so the phone can reach the computer outside your Wi-Fi.
- `mac-sunucu/`: the local server. It runs the same API as the Worker in `sunucu/src`, backed by a local SQLite database, and serves the phone web app.
- `yerel/`: the background bridge service: Claude Code hooks, session tracking, file transfer and optional background workers (Codex, Gemini CLI, OpenCode, Claude API, Gemini API).
- `mcp/`: an MCP server that gives the CLIs tools for talking to the phone and to other workers (send jobs, send files, read tasks, library).
- `ortak/`: shared code: identity and folder layout (`kimlik.cjs`), roles (`roller.cjs`, templates in `roller-sablon/`), module flags (`moduller.cjs`) and translations (`dil/`).
- `sunucu/` and `android/`: the phone web app and an optional Cloudflare Worker, plus a Capacitor Android shell.

## Requirements

- macOS (Apple silicon or Intel), or Windows x64 with the packaged build. Windows builds are produced from a Mac.
- Node.js LTS and npm
- Claude Code (`claude` on your PATH, signed in once)
- zsh (default on macOS)
- Optional: Codex CLI (`codex`), Gemini CLI (`gemini`), OpenCode CLI (`opencode`)

## Setup (run from source)

```
git clone https://github.com/ackibar/bridg3.git bridg3
cd bridg3/mac-sunucu && npm ci
cd ../masaustu && npm ci
npm start
```

The wizard opens on first launch. Follow it, then scan the QR code with your phone and enter the 6-digit code. Settings and state go to separate folders in your home directory (`~/.bridg3`, `~/.bridg3-masaustu`, `~/Bridg3-Gelen`).

## Build

The packaging scripts build the self-hosted ("kendi") app into `dagitim/`:

```
cd masaustu
npm ci
npm run paket:kendi        # macOS arm64 (.dmg and .zip)
npm run paket:kendi:x64    # macOS Intel
npm run paket:kendi:win    # Windows x64 zip
```

Builds are ad-hoc signed only, so macOS asks for confirmation on first open (right click, Open). See `masaustu/paket/KURULUM.md` and `KURULUM-WINDOWS.md`.

## Configuration

The wizard writes the bridge settings to `~/.bridg3/ayar.json`. A minimal example:

```json
{
  "sunucu_modu": "yerel",
  "tunel": { "tur": "hizli" },
  "moduller": { "tezgah": false, "yayin_merkezi": false, "finans": false, "premiere": false }
}
```

The extra modules (Tezgâh, Yayın Merkezi, finance, Premiere) are off by default and can be turned on in Settings. Other keys that are off unless set to `true`: `havuz_otomatik` (automatic dispatch), `terminal_telefon` (terminal from the phone), `api_isci_acik` and `ga_isci_acik` (API workers), `opencode_ucretli` (paid OpenRouter models). Most of these can be changed under Settings > Dispatch and limits. `isci_sinirlari` sets a manual limit per worker (jobs per day or week, or a quota percentage); it has no screen yet.

### Optional cloud server

If you want a hosted server instead of the local one, deploy the Worker in `sunucu/` to your own Cloudflare account: copy `sunucu/wrangler.example.toml` to `sunucu/wrangler.toml`, create your own D1 database and R2 bucket, fill in the placeholders, apply `sunucu/sema.sql`, and add secrets with `wrangler secret put`. Push notifications need your own VAPID keys and, for Android, your own Firebase project (`google-services.json` is not included). `ortak/kimlik-bizim.example.json` shows the optional station addresses and local model settings.

## Tests

```
cd masaustu && npm test
node --test yerel/*.test.js mcp/*.test.js sunucu/*.test.mjs mac-sunucu/*.test.mjs ortak/dil/*.test.mjs
```

Tests that need the multi-device layout (`BRIDG3_KIP=bizim`) set it themselves.

## License

MIT, see `LICENSE`.
