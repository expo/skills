# Simulator actions (iOS)

`simulator:control` runs direct actions on a running iOS session through its preview host. Use **eas-cli 25.2.0+** with an iOS session whose host advertises an action catalog (`serve-sim` 0.10.0+). It works with every iOS session type, including `web-preview-only`, and uses the authenticated session query so private previews work without `--public-link` or copying a token. `simulator:control` has no accessibility tree: to find and press elements by label, use a controller. Android sessions are not supported by `simulator:control`; use the session's controller instead (or see [Preview screenshot API (iOS and Android)](#preview-screenshot-api-ios-and-android) for HTTP screenshot options and artifact suppression).

```bash
npx --yes eas-cli@latest simulator:control --id <id> --json                # action catalog: descriptions, argument order, properties
npx --yes eas-cli@latest simulator:control app.launch --help --id <id>     # usage for one action
npx --yes eas-cli@latest simulator:control screenshot.capture --output ./shot.png --id <id>   # no open app needed
npx --yes eas-cli@latest simulator:control app.launch com.example.app --id <id>              # restart the app
npx --yes eas-cli@latest simulator:control app.openUrl com.example.app 'myapp://profile/42' --id <id>   # deep link, no restart
npx --yes eas-cli@latest simulator:control appearance.set dark --id <id>
npx --yes eas-cli@latest simulator:control location.set 37.3349 -122.0090 --id <id>
```

## Discover the host's actions

Run from the Expo project directory and pass the ID of the running session:

```bash
npx --yes eas-cli@latest simulator:control --id <session-id>
npx --yes eas-cli@latest simulator:control --id <session-id> --json
```

The JSON catalog lists descriptions, parameter types, required fields, and positional argument order. Always read the live catalog before using an action not shown above: a local CLI upgrade does not change an already running session's `serve-sim` host. On CLI 27.0.0+, `simulator:control <action> --help --id <session-id>` shows usage for one action; on older CLIs, per-action help has known bugs, so read the JSON catalog instead.

Arguments can be positional or `name=value`; arrays and objects use JSON (`tap x y` and `gesture '<json>'` take coordinates from `0` to `1`). Actions target the selected session's Simulator (never pass a local Simulator UDID) and expose named host actions rather than an arbitrary `simctl` shell. Keep passwords and tokens out of command arguments.

Through at least EAS CLI 28.3.0, quoting or `--` does not turn a recognized `name=value` token into literal text (pass unrelated values that start with `--` after `--`, such as `clipboard.write -- --text`). To send exact `name=value` text, put it in `params` inside a saved action file (see [Run saved actions from a file](#run-saved-actions-from-a-file)).

- Settings, permission, and app-file actions do not reset the idle timer.
- `app.approveUrlScheme <bundleId> <scheme>` approves a custom URL scheme so a `simctl openurl` link skips the "Open in" dialog.
- Run actions that change the device one at a time. If one times out, inspect the device before you retry: the action may already have run.

## Screenshots and settings

```bash
npx --yes eas-cli@latest simulator:control screenshot.capture --output ./shot.png --id <session-id>
npx --yes eas-cli@latest simulator:control settings.status --id <session-id>
npx --yes eas-cli@latest simulator:control appearance.set dark --id <session-id>
npx --yes eas-cli@latest simulator:control reduceMotion.set on --id <session-id>
```

For `screenshot.capture`, an explicit `--output` filename overwrites an existing file. Pass an existing directory or omit `--output` to keep the host filename (a valid `fileName` or a generated name). The CLI uses the current directory by default and refuses to overwrite that name. Imported screenshots require `output`. For `app.file.read`, always give a local filename. Create the parent directory first.

### Preview screenshot API (iOS and Android)

For ordinary captures with `agent-device`, its default iOS screenshot uses logical points, while `simulator:control screenshot.capture` saves a full-size PNG and rejects image options. To request a smaller JPEG without a controller, use the preview host HTTP API (`serve-sim` 0.14.0+):

- **Private session (default):** `eas simulator:get --json` returns `previewApiUrl: null`. Get `previewApiUrl` and `webPreviewToken` from the authenticated Expo REST API session endpoint (`GET /v2/device-run-sessions/:id`), or use `eas simulator:control screenshot.capture` or `agent-device screenshot` when you do not need HTTP image resizing.
- **Public-link session:** take the host and token from `remoteConfig.previewApiUrl` in `eas simulator:get --json`.

Store `PREVIEW_TOKEN` in a private shell variable and turn off shell tracing before passing it on stdin:

```bash
printf 'Authorization: Bearer %s\n' "$PREVIEW_TOKEN" | \
  curl -fsS -D ./shot.headers -X POST -H @- -o shot.jpg \
    "https://<preview-host>/api/screenshot?maxWidth=402&format=jpeg&quality=80"
```

Inspect `./shot.headers`: check `Content-Type` because an older host can ignore query options and return a full-size PNG.

With `serve-sim` 0.14.2+, the `X-Expo-Screenshot-Metadata` response header contains JSON with `width`, `height`, and `displayRotation` (`0` width/height or `null` rotation means unknown). On iPhone Duo, `screen` is `inner` or `outer` when the preview host can identify the screen. For periodic captures that must not keep the session alive, send `-H "Content-Type: application/json" -d '{"automation":true}'` (`serve-sim` 0.14.0+): the capture does not reset the idle timer and is not saved as a session artifact (verify `X-Expo-Screenshot-Artifact: disabled`).

On `serve-sim` 0.10.4+, a screenshot follows the active display, including after a Duo fold. To select a panel explicitly, pass `display=<simctl-display-id>` only with an actual positive screen ID from that device; hinge angle or panel order does not identify it. Inspect the saved image before reporting it.

#### Android preview screenshots

On Android with Device Hub 0.26.0+, the same `maxWidth`, `format`, and `quality` query parameters work at `https://<preview-host>/vendor/serve-emu/api/screenshot` using the same host and bearer token. Device Hub 0.23.1+ returns `X-Expo-Screenshot-Metadata`. Android screenshots do not reset the idle timer.

To avoid saving an Android screenshot as a session artifact, first send a bearer-authenticated `GET` request to the Android screenshot endpoint. Device Hub 0.28.0+ lists `"automation"` in the JSON `options` array. Only then send `POST` with `Content-Type: application/json` and `{"automation":true}`, and verify `X-Expo-Screenshot-Artifact: disabled` in the response headers. If the probe fails or omits `"automation"`, skip the capture when artifact suppression is required because older hosts can ignore the request body and save an artifact.

## Change app permissions

With `serve-sim` 0.14.7+, change permissions while the app runs and read back the Simulator's service state afterward:

```bash
npx --yes eas-cli@latest simulator:control permissions.set grant camera com.example.app --id <session-id>
npx --yes eas-cli@latest simulator:control permissions.list com.example.app --id <session-id> --json
```

Some frameworks cache permission status until relaunch. On iOS 27.1, an app that has never requested notifications may still need to call its normal authorization API after a grant. With `expo-notifications`, call `Notifications.requestPermissionsAsync()` in the app.

## Text and clipboard

```bash
npx --yes eas-cli@latest simulator:control clipboard.write 'Hello 🌎' --id <session-id>
npx --yes eas-cli@latest simulator:control clipboard.paste --id <session-id>
npx --yes eas-cli@latest simulator:control clipboard.read --id <session-id> --json
```

`clipboard.write` sets the simulator pasteboard without typing. `clipboard.paste` pastes into the focused field, and `clipboard.copy` copies the current selection before reading it. Clipboard text can be sensitive, so inspect only the output needed for the task. Prefer clipboard transfer for Unicode; the `type` action supports only US keyboard ASCII characters, newline, and tab.

## Apps and data files

Prefer session-start flags (`--build-id`, `--application-archive-url`, or `--expo-go`) for app installation. `app.install` uploads one local Simulator app and installs it:

- On CLI 27.8.0+, pass the `.app` folder directly; the CLI packages it as a `.tar.gz` before upload.
- Older CLIs reject a folder, so compress it first (`tar -czf MyApp.app.tar.gz -C ./build/Build/Products/Debug-iphonesimulator MyApp.app`) and pass `./MyApp.app.tar.gz` to the pinned CLI's `simulator:control app.install` command.
- Check the live `app.install` catalog entry for `"uploadArchive": "tar.gz"`. Both folders and archives need it. If you see `This simulator host does not support app archives`, start a session with an updated host.
- CLI 27.8.0+ rejects `.ipa` and `.zip` before upload. Hosts running `serve-sim` 0.13.3+ also reject them. If an `.ipa` contains a Simulator build, unzip it and use the `.app` folder inside `Payload`. A physical-device build will not work.

```bash
npx --yes eas-cli@latest simulator:control app.install ./build/Build/Products/Debug-iphonesimulator/MyApp.app --id <session-id>
```

After installation, the catalog can expose `app.launch`, `app.stop`, `app.openUrl`, permissions, `media.add`, and app data-file actions. `app.launch` stops a running app before starting it unless you pass `restart=false` (`serve-sim` 0.11.0+), in which case a running app keeps its earlier launch arguments.

Follow these rules when editing app container data:

```bash
npx --yes eas-cli@latest simulator:control app.stop com.example.app --id <session-id>
npx --yes eas-cli@latest simulator:control app.file.upload com.example.app Documents/fixture.json ./fixture.json --id <session-id>
npx --yes eas-cli@latest simulator:control app.file.read com.example.app Documents/fixture.json --output ./downloaded-fixture.json --id <session-id>
npx --yes eas-cli@latest simulator:control app.launch com.example.app --id <session-id>
```

- Stop the app before changing its data; file actions do not stop it. `app.stop` fails if the app is already stopped, so check app state before repeating it.
- Paths target the app's data container, not its installed bundle, and are relative to the container. Traversal (`..`), symlinks, and files over 10 MiB are refused.
- `app.file.upload` does not replace an existing file unless `overwrite=true` is passed.
- Multiple file writes are not atomic. For SQLite, use a checkpointed database or write matching database and WAL files while the app is stopped.
- Copying bytes does not create a backend login session or a Keychain identity.
- Upload-enabled actions check that the local file exists before sending (CLI 27.0.0+). `app.install` and `media.add` also accept `host:/absolute/path` inside the host's simulator, upload, or screenshot folders; `app.file.upload` accepts local files only (check which machine owns a path on older CLIs). `--output` always writes to a local path. Keep transferred app data private.

## Run saved actions from a file

On CLI 27.5.0+, `--import <file>` runs actions from a JSON file over one connection. EAS CLI validates every action against the live catalog before running any of them, executes them in order, and stops on the first failure:

```json
{
  "version": 1,
  "actions": [
    { "action": "location.set", "params": { "lat": 49.2827, "lng": -123.1207 } },
    { "action": "appearance.set", "params": { "value": "dark" } },
    { "action": "screenshot.capture", "output": "./setup.png" }
  ]
}
```

```bash
npx --yes eas-cli@latest simulator:control --import ./simulator-control.json --id <session-id> --json
```

- `params` uses the catalog's parameter names. Omit `params.udid` even if the catalog requires it. The session supplies it.
- `file` names a local file to upload and `output` names a local file to write; both resolve relative to the JSON file, and the folder for `output` must exist. The CLI passes host paths inside `params` unchanged. Use an absolute host path without the `host:` prefix.
- Imported actions that return files require `output`, including `screenshot.capture`; missing `output` fails validation before any action runs (and `simulator:start --import` attempts to stop the new session).
- `--import` cannot be combined with a CLI action argument, `--list`, or `--output`.
- `params` values are sent as written, so use an action file to pass literal text containing `=`:

```json
{ "version": 1, "actions": [{ "action": "clipboard.write", "params": { "text": "text=fast" } }] }
```

`simulator:start --import <file>` reads the same JSON format with an optional `start` object:

- Use CLI flag names without leading dashes (`platform`, `type`, `device`, `name`, `max-duration-minutes`). CLI flags override saved `start` values, and repeated flags such as `--tag` replace the saved list.
- `start` cannot contain `import`, `json`, or `non-interactive`. Pass `--name` on the CLI if you want each run named separately.
- After the session is ready, the CLI runs `actions` and includes `setup.results` with `--json`. If setup validation or an action fails, the CLI attempts to stop the new session.
- Android sessions accept `start` options, not `actions`; configure an Android device with its controller.
- With `--egress local`, startup actions require an interactive terminal. In CI, with non-terminal input, or with `--json` or `--non-interactive`, start without `actions`. Keep `simulator:egress` running in another terminal on macOS or Linux (`arm64` or `x64`). Wait for `Egress tunnel connected.` before running `simulator:control --import` with the original file and session ID. It ignores the `start` section.

## Keep the connection open

Without an open helper, each `simulator:control` command opens a new connection. On CLI 27.5.0+ on macOS or Linux, a local helper keeps one connection open across subsequent commands for the same project directory, CLI installation, and credentials:

```bash
npx --yes eas-cli@latest simulator:control:connection open --id <session-id> --idle-timeout 300
npx --yes eas-cli@latest simulator:control appearance.set dark --id <session-id>
npx --yes eas-cli@latest simulator:control:connection status --id <session-id> --json
npx --yes eas-cli@latest simulator:control:connection close --id <session-id>
```

- `simulator:control <action> --keep-alive` opens the helper together with the action; `--idle-timeout` requires `--keep-alive` when used on `simulator:control` (seconds, default `120`).
- Prefer `--import` for a fixed setup list; use `--keep-alive` or `simulator:control:connection` when later actions depend on earlier results.
- Closing the helper does not stop the session. Because other local processes under the same OS user can reuse an open helper, close it when the task ends.
