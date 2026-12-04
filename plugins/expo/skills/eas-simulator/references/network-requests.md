# Network inspection on an iOS session

Use capture when the task needs HTTP(S) requests, status codes, timings, headers,
or bodies from the app. It uses the session's serve-sim host and is iOS-only.
It changes the app's network path and decrypts HTTPS; certificate-pinned apps
can fail. If behavior changes with capture on, compare with capture off before
attributing the failure to the app.

## Enable capture and choose fields

```bash
npx --yes eas-cli@latest simulator:start --platform ios --name "API request diagnosis" \
  --build-id <build-id> --network-capture --non-interactive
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

Current workers can combine capture with local egress. Both features must be
supported by the session worker.
Follow the session's egress instructions and keep its client running.

## Inspect completed requests in the CLI

Check `npx --yes eas-cli@latest simulator:network-requests --help` before using
these examples. If the command is unavailable, use the browser panel and the
browser download below. Set `SESSION_ID` to the running session you are driving.

```bash
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --limit 20 --json
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --follow --timestamp --non-interactive
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --request-id 1 --json
```

The list orders completed requests by start time. `--follow` replays up to 500
recent completions and streams new ones. Press Ctrl+C to stop following. Run it
separately from `--json`, `--limit`, `--request-id`, and `--output`. Use a number
from the current list for `--request-id`. Starting capture again can reuse a
request number. Details
include only the headers and bodies retained by capture. Listing and lookup read
the full retained capture, even with a small `--limit`.

## Save a HAR

For a HAR after the session stops, check `simulator:start --help` and add both
`--network-capture` and `--network-capture-recording` at startup. The recording
flag requires a worker that supports it. Without it, save the live capture before
turning capture off or stopping the session. If the recording flag is available but
the download command is missing, look for the HAR in the stopped session's artifacts.

```bash
npx --yes eas-cli@latest simulator:network-requests --id "$SESSION_ID" --output ./capture.har --non-interactive
```

The same command saves the live HAR or downloads a retained HAR after stop. If a
stopped session has multiple files, the non-interactive command exits and prints
a numbered list. Rerun with `--artifact <index>` from that list, which starts
at 1. If files are still uploading, check the same session with `simulator:get`
and retry after a short wait. Keep the file private.

## Use the browser on older CLIs

While capture is active, open **Tools → Network requests** in the browser preview
and select **Download session as HAR**. If the session has stopped, look for a
saved HAR in **Artifacts** on the session page. Keep the session private.
