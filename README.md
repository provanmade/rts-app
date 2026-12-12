# RTS App

A single-player mobile strategy game (working title). Plain Node server, static front end, SQLite. **No dependencies to install.**

## Run it anywhere (fresh clone, cloud session, any machine)

Needs Node 24 or newer. Image and audio files are stored with Git LFS: if `git lfs version` fails, install git-lfs and run `git lfs install && git lfs pull`, otherwise assets are small pointer files. Code and tests work without it.

```bash
npm test     # runs anywhere: temp folders, no real data, no keys
npm start    # http://localhost:3010, data in ./data (created and seeded on first run)
```

Environment variables (all optional):

| Variable | Default | What |
|---|---|---|
| `PORT` | `3010` | HTTP port |
| `DATA_DIR` | `./data` | database, uploads, logs |
| `BACKUP_DIR` | `$DATA_DIR/backups` | where `npm run backup` writes |
| `CONFIG_PATH` | `./config.json` | secrets (copy `config.example.json`) |

## Rules

- File names lowercase, imports exact (the mini's drive is case-sensitive; other machines are not).
- Secrets only in `config.json` (gitignored), read only by the server.
- Cloud sessions work on their own branch and push it. The mini only runs `main`.

## On the mini

See `CLAUDE.md` (how to run and deploy) and `docs/SETUP.md` (the full setup brief).
