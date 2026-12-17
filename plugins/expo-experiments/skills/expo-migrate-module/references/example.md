# Worked Example: Full Module Migration

This walks a single small module from the 1.0 DSL through mixed mode to a fully migrated 2.0 form. Every per-member rule lives in `migration-map.md`; this shows how they compose and how mixed mode is an intermediate state, not a failure.

The module below is representative: a name, a sync function, two async functions (one that suspends, one that blocks), a settable property, a constant, an event with observing hooks, and a record.

Each stage shows the Swift implementation first, then the Kotlin implementation of the same `Downloader` API. The examples omit the existing helpers for downloads, progress updates, build info, and cache cleanup.

## Starting point: 1.0 DSL

```swift
import ExpoModulesCore

@Record
struct DownloadOptions {
  var url: URL              // required
  var retries: Int = 3      // omittable, default 3
  var label: String?        // omittable and nullable
}

public final class DownloaderModule: Module {
  private var volume: Double = 1

  public func definition() -> ModuleDefinition {
    Name("Downloader")

    Events("onProgress")

    OnStartObserving {
      self.beginProgressUpdates()
    }

    OnStopObserving {
      self.stopProgressUpdates()
    }

    Constant("buildInfo") { computeBuildInfo() }

    Function("clamp") { (value: Double) -> Double in
      return min(max(value, 0), 1)
    }

    Property("volume") { self.volume }
      .set { self.volume = $0 }

    AsyncFunction("download") { (options: DownloadOptions) -> String in
      return try await self.performDownload(options)
    }

    AsyncFunction("clearCache") {
      try FileManager.default.removeItem(at: self.cacheDirectory)
    }
  }

  private func report(percent: Double) {
    sendEvent("onProgress", ["percent": percent])
  }
}
```

The observable contract to preserve:

| Member | JS name | Contract |
| --- | --- | --- |
| Module | `Downloader` | `requireNativeModule("Downloader")` |
| `clamp` | `clamp` | sync, 1 arg, returns number |
| `volume` | `volume` | read/write number |
| `buildInfo` | `buildInfo` | read-only constant |
| `download` | `download` | async, 1 record arg, returns string |
| `clearCache` | `clearCache` | async, no args, blocking work runs off the JS thread |
| `onProgress` | `onProgress` | event, payload `{ percent }` |
| observing hooks | n/a | progress updates start/stop with the listener count |
| `DownloadOptions` | n/a | `url` required; `retries` default 3; `label` nullable |

### Kotlin before migration

```kotlin
package expo.modules.downloader

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.records.Required

class DownloadOptions : Record {
  @Field("url") @Required lateinit var source: String
  @Field val retries: Int = 3
  @Field val label: String? = null
}

class DownloaderModule : Module() {
  private var volume = 1.0

  override fun definition() = ModuleDefinition {
    Name("Downloader")
    Events("onProgress")
    OnStartObserving { beginProgressUpdates() }
    OnStopObserving { stopProgressUpdates() }

    Constant("buildInfo") { computeBuildInfo() }
    Function("clamp") { value: Double -> value.coerceIn(0.0, 1.0) }
    Property("volume") { volume }
      .set { value: Double -> volume = value }

    AsyncFunction("download") Coroutine { options: DownloadOptions ->
      performDownload(options.source, options.retries, options.label)
    }

    AsyncFunction("clearCache") {
      clearDownloadCache(appContext.cacheDirectory)
    }
  }

  private fun report(percent: Double) {
    sendEvent("onProgress", mapOf("percent" to percent))
  }
}
```

## Intermediate: mixed mode

SDK 59 core supports everything that the Swift module above uses: `@ExpoModule`, `@JS` functions/properties/constants, async `@JavaScriptActor`, `@JS(.concurrent)`, `@Record`, default async `@Event`, and the module lifecycle hooks. One member still needs a decision, by semantics rather than support: `clearCache` has a body that blocks and never suspends, and a 1.0 `AsyncFunction` runs it on a background queue automatically, while a 2.0 async member starts on the JS actor. Migrating it as-is would move blocking I/O onto the JS thread, so it stays in the DSL until its group is migrated deliberately.

The record migrates first because it is a pure data type and the function that consumes it depends on it. Its shape is already correct, so migration is just verifying each field decodes: `url`, `retries`, `label` all map cleanly, so `@Record` stays as-is (it was already using the macro here).

```swift
import ExpoModulesCore

@Record
struct DownloadOptions {
  var url: URL
  var retries: Int = 3
  var label: String?
}

@ExpoModule("Downloader")
public final class DownloaderModule: Module {
  // Explicit wire name: default @Event would strip "on" and emit "progress".
  @Event("onProgress")
  var onProgress: (ProgressEvent) -> Void

  @JS("clamp")
  func clamp(value: Double) -> Double {
    return min(max(value, 0), 1)
  }

  // Stored var -> JS getter + setter, matching the 1.0 get/set pair.
  @JS
  var volume: Double = 1

  // Read-only from JS, evaluated at the first read and cached, like the 1.0 Constant.
  @JS(.cached)
  var buildInfo: String {
    computeBuildInfo()
  }

  @JS
  func download(options: DownloadOptions) async throws -> String {
    return try await performDownload(options)
  }

  // override: the hooks are inherited from the Module base class.
  public override func didStartListening(event: String) {
    beginProgressUpdates()
  }

  public override func didStopListening(event: String) {
    stopProgressUpdates()
  }

  // Kept on the DSL: the body blocks without suspending, and a 2.0 async
  // member would start it on the JS actor instead of a background queue.
  public func definition() -> ModuleDefinition {
    AsyncFunction("clearCache") {
      try FileManager.default.removeItem(at: self.cacheDirectory)
    }
  }

  private func report(percent: Double) {
    onProgress(ProgressEvent(percent: percent))
  }
}

@Record
struct ProgressEvent {
  var percent: Double
}
```

Notes on the choices, each traceable to `migration-map.md`:

- `Name("Downloader")` moved into `@ExpoModule("Downloader")`; the custom name is carried explicitly, never dropped.
- `@Event("onProgress")` uses the explicit wire name to avoid the `on`-stripping default; the untyped dictionary became a typed `ProgressEvent`.
- The duplicate `private var volume` field was removed once `@JS var volume` became the single source of truth. Watch for this: a 1.0 backing field plus a migrated `@JS var` of the same name is a double-declaration.
- `Constant("buildInfo")` became `@JS(.cached) var buildInfo`. Both evaluate at the first read from JS and cache the value, so the evaluation time does not change. A `@JS let` would evaluate when the module is created.
- `OnStartObserving`/`OnStopObserving` became the `didStartListening(event:)`/`didStopListening(event:)` hooks, with `public override` because the class inherits `Module` and is `public`. The 1.0 observers were module-wide, and the module has only one event, so the hooks start and stop the updates at the same listener counts, and the event argument is ignored. With more than one event, keep module-wide observers in `definition()` or track the events, as "Listening hooks" in `migration-map.md` shows. The timing changes: 1.0 ran the observers later on a background queue, and the hooks run on the JS thread before `addListener` returns. So `beginProgressUpdates()` must not block.
- `definition()` remains but now holds only the queue-sensitive `clearCache`. It is not deleted because it is non-empty.
- The class name did not change, so the package's `expo-module.config.json` entry (`"apple": { "modules": ["DownloaderModule"] }`) stays valid and is left as it is.

### Kotlin at the intermediate step

Kotlin uses different `Module` base classes for 1.0 and 2.0, so `DownloaderModule` cannot keep just `clearCache` in `definition()`. Keep the class and its registration on 1.0 until you can move the blocking work off the JS thread.

## Fully migrated (after explicitly moving the blocking work off the JS actor)

The DSL entry for `clearCache` was the semantics-preserving default. To finish the migration, migrate it with `@JS(.concurrent)`, so the blocking body still never runs on the JS thread, then delete the empty `definition()`.

```swift
import ExpoModulesCore

@Record
struct DownloadOptions {
  var url: URL
  var retries: Int = 3
  var label: String?
}

@Record
struct ProgressEvent {
  var percent: Double
}

@ExpoModule("Downloader")
public final class DownloaderModule: Module {
  @Event("onProgress")
  var onProgress: (ProgressEvent) -> Void

  @JS("clamp")
  func clamp(value: Double) -> Double {
    return min(max(value, 0), 1)
  }

  @JS
  var volume: Double = 1

  @JS(.cached)
  var buildInfo: String {
    computeBuildInfo()
  }

  @JS
  func download(options: DownloadOptions) async throws -> String {
    return try await performDownload(options)
  }

  // The body blocks without suspending, so it runs off the JS thread.
  @JS(.concurrent)
  func clearCache() async throws {
    try FileManager.default.removeItem(at: cacheDirectory)
  }

  public override func didStartListening(event: String) {
    beginProgressUpdates()
  }

  public override func didStopListening(event: String) {
    stopProgressUpdates()
  }

  private func report(percent: Double) {
    onProgress(ProgressEvent(percent: percent))
  }
}
```

`definition()` is gone only because it was empty and `@ExpoModule("Downloader")` preserves the resolved name. If any member had stayed blocked or unverified, the mixed-mode form above is the correct place to stop, not a broken end state.

`.concurrent` sends the module off the JS thread. `@ExpoModule` adds the `@unchecked Sendable` conformance that this needs, as the `.concurrent` constraints in `migration-map.md` describe, so the compiler does not check the state of the module. The off-thread body reads only `cacheDirectory`, so this is safe as long as `cacheDirectory` does not change. `volume` stays on the JS thread.

### Kotlin after migration

Migrate all of `DownloaderModule` together, including `clearCache`.

In `expo-module.config.json`, keep `apple.modules` unchanged. Remove the `android.modules` list because `expo.modules.downloader.DownloaderModule` was its only entry. The Kotlin compiler plugin now discovers the class through `@ExpoModule("Downloader")`.

```kotlin
package expo.modules.downloader

import expo.modules.v2.legacyAppContext
import io.github.expo.modules.v2.Constant
import io.github.expo.modules.v2.Event
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Record
data class DownloadOptions(val url: String, val retries: Int = 3, val label: String? = null)

@Record
data class ProgressEvent(val percent: Double)

@ExpoModule("Downloader")
class DownloaderModule : Module() {
  @Event(name = "onProgress")
  private val onProgress = event<ProgressEvent>(
    onStartObserving = ::beginProgressUpdates,
    onStopObserving = ::stopProgressUpdates
  )

  @JS
  fun clamp(value: Double): Double = value.coerceIn(0.0, 1.0)

  @JS
  var volume = 1.0

  @JS
  @Constant
  val buildInfo: String
    get() = computeBuildInfo()

  @JS
  suspend fun download(options: DownloadOptions): String =
    performDownload(options.url, options.retries, options.label)

  @JS
  suspend fun clearCache() = withContext(Dispatchers.IO) {
    clearDownloadCache(legacyAppContext.cacheDirectory)
  }

  private fun report(percent: Double) {
    onProgress(ProgressEvent(percent))
  }
}
```

- The constructor property `url` preserves the old `@Field("url")` key. `retries` and `label` keep their defaults.
- The explicit `onProgress` name preserves the listener key. With one event, the per-event callbacks preserve the original module-wide listener counts. They now run before `addListener` returns, where 1.0 ran them later.
- `@Constant` caches the first JS read. `volume` remains writable.
- `withContext(Dispatchers.IO)` moves the blocking cache operation off the JS thread. `legacyAppContext` preserves Expo's scoped cache directory.
- 1.0 ran `clearCache` calls one at a time, and `Dispatchers.IO` can run two of them at the same time. This is safe only if two cache clears can overlap. If they can't, use a `Mutex` or `Dispatchers.IO.limitedParallelism(1)`.

Here `performDownload` already suspends without blocking the JS thread. Check that assumption before migrating a download implementation.

### Verify the Android migration

Rebuild the host app. Resolve `Downloader` with `requireNativeModule("Downloader")`. Compare the results with the original JS contract above.

1. Call `clamp(2)` and check that it returns `1` synchronously. Write and read `volume`. Read `buildInfo` twice and check that the native getter runs once.
2. Subscribe to `onProgress`. Download a test file with only `url` and check the defaults. Repeat with `retries: 0` and `label: null`. Check that omitting `url` still fails.
3. Check that progress events contain `{ percent }` and that removing the last listener stops updates. Await `clearCache()` and verify that the file operation runs off the JS thread.
