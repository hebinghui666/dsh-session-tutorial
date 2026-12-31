# dsh-session-tutorial

Turn one successful [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) session into an **evidence-backed tutorial**: deterministic steps, commands, file edits and verification, read from the session log with **no model call**.

Every step carries the `seq` of the event it came from, so a reader can check it in the trajectory. Nothing is invented: links, paths, exit codes and errors all come from what actually happened.

## Install

```sh
# from a checkout
dsh plugin --profile desktop add link:F:/path/to/dsh-session-tutorial

# or from GitHub
dsh plugin --profile desktop add github:OWNER/dsh-session-tutorial
```

In the desktop app you can also use **Plugins → Add plugin** and point it at the checkout directory. Restart (or let HMR reload) and look for **Session tutorial** in the sidebar.

Requires DSH `>=0.3.0-rc.5 <0.4.0` and Node `>=22.19.0`. No runtime dependencies.

## Use

1. Open **会话转教程 / Session tutorial** from the sidebar, or click the small **Tutorial** icon in any session header — that opens the studio with the current session selected and starts the draft.
2. Pick a session (recent first, or paste an id) and a scope: all turns, or the last turn only.
3. **Generate tutorial** produces:
   - **Goal** — the first human prompt of the session;
   - **Checks** — nine deterministic checks that say whether the tutorial can be trusted;
   - **Chapters** — one per human prompt, each with repeatable steps (commands, file edits, side-effecting tool calls) carrying `seq`, clock time, duration and exit code;
   - **Pitfalls and fixes** — failed tool calls, marked resolved when the same tool later succeeded in that chapter;
   - **Sources** — pages fetched during the session, with their HTTP status.
4. **Copy Markdown**, **Download .md**, **Save to library**, or **Export to disk** (`$DSH_HOME/session-tutorial/exports/`).

### Tools for the model

| Tool | What it does |
| --- | --- |
| `tutorial_draft({ sessionId, focus?, maxStepsPerChapter? })` | Reads one session, extracts the draft and saves it to the library; returns `{ id, title, chapters, steps, checks }`. |
| `tutorial_markdown({ id })` | Returns the Markdown body of a saved draft, so the model can `write` it to a file. |
| `tutorial_list()` | Lists saved tutorials. |

## The nine checks

| Check | Passes when |
| --- | --- |
| Goal captured | the session has a real human message |
| At least one step | the session contains something repeatable |
| Every step has evidence | each step has a valid event `seq` and timestamp |
| Commands have results | each command step matches a tool result |
| Failures are explained | every failed call was retried successfully or is flagged unresolved |
| Session ended normally | the last turn ended `completed` (not aborted / error / max-tokens) |
| Sources reachable | fetched pages returned a non-error status |
| Links come from the session | every URL in the tutorial appeared in the session |
| File paths verified | paths under the session's working directory exist on this machine; others are marked unverified |

## Limits (v0.1)

- **Organises evidence; it does not write prose.** It will not invent a rationale or a "why" section — that needs a human or another model.
- **No model call.** Same session log in, same tutorial out; the output can be diffed.
- **Step budget.** At most 8 steps per chapter by default (adjustable). Omitted steps are reported explicitly, never silently dropped.
- **Top-level sessions only.** Subagent and side sessions are not listed. Archived sessions can still be drafted.
- **Path verification is local.** Only paths inside the session's `cwd` are checked against this machine.

## Privacy and permissions

- Reads session logs through `ctx.sessionQuery` (`readSession`, `listSessions`, `readTitleSnapshots`).
- Writes only under `$DSH_HOME/session-tutorial/` (library + exports); never touches workspace files.
- No network access; links in the tutorial come from the session log only.
- All HTTP routes under `/api/session-tutorial/*` declare `auth: 'required'` and require an owner principal.

## Development

```sh
npm test
```

The extractor (`lib/extract.js`) is pure: it takes a session header and an event array and returns the draft, so tests need no running Host.

To inspect one real session log without the GUI:

```sh
node scripts/extract-from-log.mjs "$DSH_HOME/sessions/<project>/session-<id>" --steps 6
```

It decodes the multi-frame zstd log, runs the extractor and prints the checks plus the first 120 Markdown lines (`--json` prints the whole draft).

## License

MIT
