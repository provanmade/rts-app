# Setup & deployment instructions

My message describes WHAT I want to build. This document covers HOW it's set up, stored, backed up and run. Follow it unless my message says otherwise, and ask if the two conflict. Use the app name and folder from my message wherever this says **[App Name]** (folder/display name) or **[app-name]** (lowercase, for service names and paths).

This is separate from my existing "Me App" project at `~/Me App` (four apps on ports 3000–3006). Don't change anything there. You may read it as a reference — `deploy/`, `app/server.js`, `CLAUDE.md` — for patterns that already work on this machine.

---

## Who I am and how we work

- I'm not a coder. You do all the building and debugging; I test on my iPhone (and sometimes a browser) and tell you what I see. Take what I report literally and find the cause yourself.
- Build in thin slices. Every session ends with something I can tap.
- My bar is "self-evident": if a feature needs explaining, it isn't done.
- Give me measured numbers (cost, speed, memory, disk) rather than guesses. Ask before adding any recurring cost.
- Most of what I write is dictated, so read to the end of my messages — the last line is usually the point.
- Commit after each working slice. Push only when I say, and always `git pull` before starting work — I work from more than one place.

## The machine

- Mac mini M4, 16 GB RAM. It's also my desktop, so memory is tight — keep background processes lean and tell me what anything you add costs in RAM.
- **The internal drive is small (≈54 GB free). Default to the external drive for everything that can reasonably live there.**
- External drive: `/Volumes/Mac Mini External SSD` — 931 GB, APFS, **case-sensitive**, connected over USB, file ownership disabled.
- Node v24 is at `~/.local/node` (on PATH via `~/.local/bin`). No Homebrew, no `gh` CLI. Git 2.54 is installed; **git-lfs is not**.
- Sleep is disabled and the mini restarts itself after a power loss, so it should stay reachable while I travel.

## Where things live

**On the external drive** (almost everything):

| Path | What |
|---|---|
| `/Volumes/Mac Mini External SSD/Coding Projects/[App Name]/repo/` | The git repo: code, game assets, node_modules. This is the folder I open sessions in. |
| `/Volumes/Mac Mini External SSD/Coding Projects/[App Name]/data/` | The live database, uploads, generated content, logs. A sibling of `repo/`, never inside it, so git can never pick it up. |
| `/Volumes/Mac Mini External SSD/Coding Projects/[App Name]/.npm-cache/` | npm's cache for this project, set via a project `.npmrc`, so installs don't fill the internal drive. |

**On the internal drive** (only what has to be, and kept small):

| Path | What |
|---|---|
| `~/Library/LaunchAgents/com.benprovan.[app-name].plist` | The service definition (a few KB). |
| `~/Library/Application Support/[app-name]/backups/` | Nightly backups — on the *other* disk from the live data on purpose, so one failed drive can't take both. Compressed, last 7 kept; warn in the log if they pass 3 GB. |
| `~/.local/bin/git-lfs` | Standalone git-lfs binary (~12 MB), so git works even if the drive is unplugged. |
| `~/.claude` | Claude Code's own session files. Automatic — leave it alone. |

Before installing anything else to the internal drive, tell me what and how big.

## GitHub

- New **private** repo: `git@github.com:provanmade/[repo].git`. I'll create it empty on github.com — tell me the exact name to use. SSH already works from this Mac.
- `.gitignore` from the very first commit: `config.json`, `data/`, `node_modules/`, `.npm-cache/`, `.DS_Store`, any `*.db` / `*.sqlite`.
- **Large assets** (images, audio, models, anything over ~10 MB) go through Git LFS from the first commit. Free limits: 10 GB LFS storage + 10 GB downloads per billing cycle, 2 GB per file. Normal git history stays under 1 GB; GitHub blocks any single non-LFS file over 100 MB. Remind me to set my Git LFS budget to **$0** on github.com so it can never bill me, and warn me if LFS storage passes ~7 GB.
- **Secrets** live in `config.json` (gitignored), read only by the server, never sent to the browser. Commit a `config.example.json` with the same keys and no real values. Use this app's **own** API keys, not the Me App's, so spending can be told apart.

## Work from anywhere (cloud sessions)

I want to be able to start a Claude Code session anywhere — claude.ai/code on my phone or another computer — working straight from the GitHub repo, with no access to the mini. Build for that from day one:

- A README with exact setup steps that work on a fresh machine.
- All paths come from environment variables (`DATA_DIR` etc.) with sensible defaults: with nothing set, the app runs from `./data` inside a fresh clone, with seed data. The real paths are set only by the mini's LaunchAgent.
- Seed/test data plus a test command that runs anywhere — no real database, no external drive, no real keys.
- Cloud sessions can't reach the mini, its real data or my private network, so they can't see the running app. They work on their own branch and push it; merging into `main` is my call (I may tell a session to do it). **The mini only ever runs `main`.**
- `scripts/deploy.sh` on the mini: pull `main`, install packages if they changed, restart the service, check health, and tell me plainly if anything failed. Any session on the mini redeploys with one command.
- Tell me what I need to connect so cloud sessions can see the repo (the Claude GitHub app on this repo), and walk me through it.

## Running it

- **Port:** check what's free first. Ports 3000–3006, 5000 and 7000 belong to other apps; 3010 is the suggested first choice.
- **Phone access** over my private Tailscale network: `tailscale serve --bg --https=<port> http://localhost:<app port>` → `https://bens-mac-mini.tail1b9ecc.ts.net:<port>`. HTTPS ports 443, 8443, 10000 and 12000 are taken; 14000 is the suggested first choice. Leave other apps' Tailscale entries and LaunchAgents alone.
- **The LaunchAgent** runs the server from the external drive and must only run **while the drive is mounted** (launchd's `KeepAlive` → `PathState` on the volume path is one way). A missing drive means "waiting", not a crash loop — and log why it isn't running.
- **Restart** only with `launchctl kickstart -k gui/$(id -u)/com.benprovan.[app-name]` — never start a second node process by hand (two processes fight over the database).
- **Nightly backup** at a quiet hour: SQLite `VACUUM INTO` → compress → the internal backups folder, keep 7.

## Day one — verify, don't assume

1. Prove the **LaunchAgent** (not just your terminal) can read and write the external drive. If macOS blocks it, tell me exactly what to approve in System Settings → Privacy & Security.
2. Unmount and remount the drive (or simulate it) and show the service waits and comes back by itself.
3. Show me the internal-drive footprint of everything you set up, in MB.
4. Watch for **case-sensitivity**: this drive treats `Sprite.png` and `sprite.png` as different files, which hides bugs that would break on a normal Mac or in a cloud session. Keep file names lowercase and imports exact.

## Keep a briefing file

Keep a `CLAUDE.md` in the repo: a short **current state** block at the top (what exists, where things live, what's next), a **how to run and deploy** section, and a running **change log** below it — what changed, why, what was verified. Any future session, local or cloud, should be able to pick up from it alone. Put a copy of this document in the repo as `docs/SETUP.md` so cloud sessions have it too.

## First step

Before writing app code: ask me the questions you need about the app itself, then propose the stack (as simple as the app allows) and confirm the folder layout above. Then set up the repo, the service and the backup, and do the day-one checks.
