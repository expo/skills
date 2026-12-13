# Network inspection on an iOS session

Use capture when the task needs HTTP(S) requests, status codes, timings, headers,
or bodies from the app. It uses the session's serve-sim host and is iOS-only.
It changes the app's network path and decrypts HTTPS; certificate-pinned apps
can fail. If behavior changes with capture on, compare with capture off before
attributing the failure to the app.

## Check the session and CLI

For an existing session, set `SESSION_ID` to its ID. Check its status with
`simulator:get --id "$SESSION_ID"` from the Expo project directory. Filter or
keep the response private. It can include preview and artifact URLs. Inspect
live traffic in a running session. After stop, look for saved artifacts.

Check `npx --yes eas-cli@latest simulator:network-requests --help` before using
the CLI examples. If the command is unavailable, use the browser and session
artifacts below.

## Enable capture and choose fields

Use the existing capture if it is on. If the task needs a new session, set
`BUILD_ID` to the iOS Simulator build ID before running this example.

```bash
npx --yes eas-cli@latest simulator:start --platform ios --name "API request diagnosis" \
  --build-id "$BUILD_ID" --network-capture --non-interactive
```

The default capture keeps method, redacted URL, status, timing, and size.
`--network-capture-field` opts into `header`, `query`, `request-body`, or
`response-body`; repeat it or use a comma-separated list. Choose only fields the
task needs. Query values default to redacted, but URL paths and parameter names
remain. Credential-header redaction does not remove secrets from arbitrary
headers or bodies. Keep the recording private.

The browser preview's **Tools → Network requests** panel can enable capture and
change retained fields live. Changes apply to future eligible requests, not
retroactively. Capture covers supported app-owned URLSession HTTP(S), including
React Native fetch and requests from libraries in the app; it is not all device
traffic. Apple system apps such as Safari and `URLSession.shared` bypass it.
When capture starts after the app, relaunch that app before reproducing the
request. Installation-at-start and relaunch setup depend on the worker path;
confirm the target request appears rather than assuming startup was captured.

Keep the egress client running while you use network capture with local egress.

## Inspect completed requests in the CLI

List recent completed requests. Set `REQUEST_ID` to the number of the request
you want from that list. Keep the raw output private if it contains secrets.

```bash
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --limit 20 --json
```

```bash
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --request-id "$REQUEST_ID" --json
```

To watch new completions during a reproduction, run this in a separate terminal
with the same session ID.

```bash
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --follow --timestamp --non-interactive
```

The list orders completed requests by start time. `--follow` replays up to 500
recent completions and streams new ones. Press Ctrl+C to stop following. Run it
separately from `--json`, `--limit`, `--request-id`, and `--output`. Starting
capture again can reuse a request number. Details include only headers and
bodies retained for that request.
Listing and lookup read the full retained capture, even with a small `--limit`.

## Save a HAR

For a HAR after the session stops, check `simulator:start --help` and add both
`--network-capture` and `--network-capture-recording` at startup. The recording
flag is only needed for saved artifacts. If you did not enable recording or the
flag is unavailable, save the live capture before turning capture off or
stopping the session.

Set `ARTIFACT_DIR` to a private output folder. For an unspecified location,
use `ARTIFACT_DIR=$(mktemp -d)`. Use the command that matches the session's state.

```bash
# While the session runs:
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --output "$ARTIFACT_DIR/live.har" --non-interactive

# After the session stops, if recording was enabled:
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --output "$ARTIFACT_DIR/saved.har" --non-interactive
```

The CLI refuses to overwrite a file. If it prints a numbered list, rerun with
`--artifact <index>` from the list and a new path for each file. If artifacts
are still uploading, check the same ID with `simulator:get` and retry after a
short wait.

## Inspect with an older CLI

Share the authenticated session page with the user. For a running session,
they can select **Download session as HAR** under **Tools → Network requests**.
For a stopped session, check for a saved HAR in **Artifacts** or use
[artifact download recovery](./controllers.md#recording-download-recovery).
Keep the session, preview token, and artifact URLs private.
