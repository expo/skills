# Device logs and crash reports (iOS)

Use this guide to inspect logs and crashes from an existing session. Set
`SESSION_ID` to the requested session ID and run from an Expo project directory.
These reads do not require linking a new EAS project.

Check the status with `simulator:get --id "$SESSION_ID"`. Read only the fields
you need. Both text and JSON output can include private preview or artifact
URLs. Use the live commands while the session runs and the saved artifacts
after it stops. For other files, see [artifact download recovery](./controllers.md#recording-download-recovery).

To save files, set `ARTIFACT_DIR` to a private output folder. Use
`ARTIFACT_DIR=$(mktemp -d)` if the user did not specify a location.

## Read the device log

Live logs are available on iOS. List the newest lines from installed apps, or
use `--json` for structured output.

```bash
npx --yes eas-cli@latest simulator:logs --id "$SESSION_ID" --limit 100 --json
```

Start following before you reproduce the problem. Run this in a separate
terminal. Press Ctrl+C to stop following. To save the stream, redirect it to
a new file such as **live-logs.txt** in the private output folder.

```bash
npx --yes eas-cli@latest simulator:logs --id "$SESSION_ID" --follow --timestamp
```

On hosts running `serve-sim` 0.15.2+, crash reports can use the default app
log stream. Add `--scope all` for system logs or if the host is older or
its version is unknown. Without `--follow`, either scope only reads lines
the host already buffered.

The worker records up to 20 MiB of app logs per device for up to 30 minutes.
Keep a reader open to collect new lines after either limit. If an older
session cannot use `simulator:logs`, check the session's controller for log support.

After a session stops, download the saved log instead.

```bash
npx --yes eas-cli@latest simulator:logs --id "$SESSION_ID" --output "$ARTIFACT_DIR/app-logs.ndjson" --non-interactive
```

The iOS artifact keeps the first 30 minutes of app logs, up to 20 MiB. For a
stopped Android session, the same command can download a recorded Android log.
Use a filename such as **emulator-output.log** for that artifact. If the CLI
prints a numbered list, rerun with `--artifact <index>` and a fresh output path
for each file.

## Read crash reports with the CLI

Check `npx --yes eas-cli@latest simulator:crashes --help`. Use the command on
the same iOS session, including a private session. Before reproducing, follow
logs in another terminal and list crashes once to start the watcher.

```bash
npx --yes eas-cli@latest simulator:crashes --id "$SESSION_ID" --timestamp --non-interactive
```

After reproducing, run the list again and set `REPORT_ID` to a report ID from
the list. Reports can take a few seconds to appear. Use the list's `--json`
output to check the watcher status in `meta.status`.

```bash
npx --yes eas-cli@latest simulator:crashes --id "$SESSION_ID" --report-id "$REPORT_ID" --json
```

Detail shows the latest occurrence for that ID. In JSON, `report` is the raw
`.ips` text or `null` if unavailable. `occurrence.logTail` holds any captured
app log lines. Keep both private. If the array is empty, check
[`occurrence.logTailSource`](#read-a-crash) and inspect the stack in
`occurrence.frames`. An empty tail does not rule out a crash.

After stop, download a native crash report. If the CLI prints a numbered list,
rerun with `--artifact <index>` and a fresh path for each report.

```bash
npx --yes eas-cli@latest simulator:crashes --id "$SESSION_ID" --output "$ARTIFACT_DIR/crash.ips" --non-interactive
```

If an expected artifact is still uploading, check the same session again
with `simulator:get` before reporting it missing.

## Inspect with an older CLI

If `simulator:crashes` is unavailable and the session is running, share the
authenticated session page so the user can open **Tools → Crashes**. After
stop, look for an `.ips` file in **Artifacts** or use
[artifact download recovery](./controllers.md#recording-download-recovery).

### Reach the preview API

Use the API below only if `simulator:get --json` already returns
`remoteConfig.previewApiUrl` for the running session. Keep the URL private.

`simulator:get --json` returns `remoteConfig.previewApiUrl`, the preview server's API URL with the session token already in its query. **It is `null` on a private session, which is the default.** `simulator:get` includes it only for a session started with `--public-link`, even when a private session started with `--cors-origin` or `--frame-ancestor` (those print it only in the `simulator:start` output). `--public-link` also gives a preview link that anyone can use to control the simulator, so don't add it only to read crashes. Only the user starts such a session, from their own terminal (see *Preview links* in [SKILL.md](../SKILL.md)); otherwise, point the user to the crash reports in the browser preview.

Keep the URL in a shell variable and don't print it: the token grants control of the session. As with `simulator:exec`, run this from the Expo project directory, and pass `--id`.

Call `sim_api /crashes` first. If it returns `404 Not found`, the session's preview server predates these routes: tell the user crash reports aren't available on that session. Don't call `/logs` there, because older servers stream it without end.

```bash
API=$(npx --yes eas-cli@latest simulator:get --json --id "$SESSION_ID" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    let j;
    try { j = JSON.parse(s); } catch { console.error("simulator:get did not print JSON"); process.exit(1); }
    const url = j.remoteConfig?.previewApiUrl;
    if (j.status !== "IN_PROGRESS" || j.platform !== "IOS" || !url) {
      console.error(`no preview API (status ${j.status}, platform ${j.platform})`);
      process.exit(1);
    }
    process.stdout.write(url);
  });')

API_BASE="${API%%\?*}"; API_BASE="${API_BASE%/}"
case "$API" in *\?*) API_QUERY="${API#*\?}" ;; *) API_QUERY="" ;; esac
EVENT_DIR=$(mktemp -d) || exit 1
EVENTS="$EVENT_DIR/crashes"

# sim_api <path> [extra query]: call a preview route, keeping the token query.
# printf is a shell builtin, so the URL goes to curl on stdin and stays out of `ps`.
sim_api() {
  : "${API_BASE:?no preview API}"
  printf 'url = "%s"\n' "$API_BASE$1?$API_QUERY${2:+&$2}" | curl -sS --fail-with-body --max-time 20 -K -
}
```

If your shell does not keep variables between commands, repeat these lines at the start of each command. Each repeat runs `simulator:get` again, which takes a few seconds, so put related reads in one command. Only call `/crashes`, `/crashes/<id>`, and `/logs`. Don't call `/api`: its response includes the exec token. Reading `/crashes` and `/logs` does not reset the session's idle timer.

### Catch a crash with its log tail

Open the `/crashes` event stream with `?tail=1` **before reproducing the crash**. This keeps a log reader active (app logs on `serve-sim` 0.15.2+). A single JSON request does not keep a reader open. Save the events privately:

```bash
printf 'url = "%s"\n' "$API_BASE/crashes?$API_QUERY&tail=1" |
  curl -sSN --fail-with-body --max-time 300 -H 'Accept: text/event-stream' -K - > "$EVENTS.log" 2> "$EVENTS.err" &
echo $! > "$EVENTS.pid"
for i in $(seq 1 20); do
  grep -q '^data:' "$EVENTS.log" && break
  kill -0 "$(cat "$EVENTS.pid")" 2>/dev/null || break
  sleep 0.5
done
grep -q '^data:' "$EVENTS.log" && echo "log held" || cat "$EVENTS.err" "$EVENTS.log"

# ... reproduce the crash with agent-device (open the app, press through the flow) ...

grep -E '"type":"(crash|recurred)"' "$EVENTS.log"  # a crash event arrives a few seconds after the process dies
sim_api /crashes                                    # {meta, crashes}: one record per distinct crash
kill "$(cat "$EVENTS.pid")" 2>/dev/null; rm -f "$EVENTS.log" "$EVENTS.err" "$EVENTS.pid"
rmdir "$EVENT_DIR"
```

Wait for `log held` before reproducing the crash. A `401` can mean the session ended or the token changed. A `404` can mean the server predates these routes. The stream ends after 5 minutes. Restart it for a longer run.

Without the stream, call `sim_api /logs "scope=user-apps&snapshot=1&follow=1&limit=1"` at intervals shorter than 8 seconds to keep the reader active. Use `scope=all` instead on hosts older than `serve-sim` 0.15.2 or if you don't know the host version.

If startup traffic fills the buffer, try again once logging settles. A report can still have an empty tail.

An empty `crashes` array right after a crash means "not yet", not "nothing happened". `meta.reportDelaySeconds` estimates the delay, and `meta.status` says whether collection is running (`watching`) at all.

### Read a crash

```bash
sim_api "/crashes/<id>"                 # newest occurrence of that crash
sim_api "/crashes/<id>" "key=<key>"     # an occurrence, by a key from occurrenceTimes
```

The list gives one record per crash signature, with `signal`, `exceptionType`, `culpritFrame`, `bundleId`, `pid`, `count`, and `occurrenceTimes` (each retained occurrence's `key`, oldest first). Repeats of the same crash collapse into one record with a higher `count`.

The detail returns `{record, occurrence, report, reportError}`:

- `occurrence.frames` is that occurrence's stack. The first frame with `appOwned: true` is usually where to look in the user's code.
- `occurrence.logTail` holds the app's own device-log lines (NDJSON) from at or before the crash. `occurrence.logTailSource` says how it was chosen:
  - `app-windowed`: the host found matching lines. Check the array length because the byte limit can exclude even the newest line.
  - `buffer-rolled-past`: the buffer did not cover the crash window.
  - `no-app-lines`: the host found no matching app lines in the window.
  - `none`: the host lacked a log buffer or the report lacked details such as a timestamp or process name.
- `occurrence.appVersion`, `buildVersion`, and `faultingQueue` are per occurrence.
- `report` is the full `.ips` text. When it is `null`, `reportError` says why. The detail can be large, so print only the fields you need.

### Read the device log through the preview API

Prefer `simulator:logs`. If you already have the preview API, use `scope=user-apps` to read the same app logs. The API defaults to `scope=all`, which has a separate buffer. Keep the same scope when reusing `latestSeq`.

```bash
sim_api /logs "scope=user-apps&snapshot=1&follow=1&limit=500"             # newest 500 lines, keep the log running
sim_api /logs "scope=user-apps&snapshot=1&follow=1&since=<latestSeq>"     # only lines after a previous read
```

The JSON has `lines` (`{seq, at, raw}`, where `raw` is one NDJSON log entry with `processImagePath`, `processID`, `eventMessage`, and `messageType`), `latestSeq`, `oldestSeq`, and `status` (`streaming`, `restarting`, or `stopped`). `streamError` keeps the last stream error, so it can be set while `status` is `streaming`. Keep `snapshot=1`: without it, `/logs` is an event stream that does not end. Without `follow=1`, `/logs` only reads what is already buffered, and `stopped` means nothing is holding the log. The first `follow=1` read after the log was idle can return no lines, so read again after a second or two.

To keep only the user's app, match `processImagePath` ending in the app's executable name (its `CFBundleExecutable`; app paths contain `/Containers/Bundle/Application/`), or `processID` for one launch.

A busy simulator can log hundreds of lines a second, and the buffer is capped at about 4 MB, so it may hold only seconds to minutes of history. Read right after the event you care about; if `since` is older than `oldestSeq`, those lines are gone.

## What the user sees

On a running session, the browser preview shows the device log in the Logs drawer and native reports in **Tools → Crashes**. Share the authenticated session page so the user can open the preview.
