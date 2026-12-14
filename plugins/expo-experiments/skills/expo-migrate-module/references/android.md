# Android migration map

Migrate one Kotlin module class at a time. A package can contain both APIs, but a class can extend only one `Module`. Before switching a class, check all its exports, views, and native callers. If a record or shared object also crosses a 1.0 boundary, keep a compatible representation for that boundary.

## Check the build

Check the versions the project resolves. `expo-modules-core` 59.0.0 uses version `0.3.2` of both the Android runtime and the Gradle plugin.

- `expo-modules-core/android/build.gradle` supplies `io.github.expo:expo-modules-v2-react`. Check the resolved artifact's sources for the annotations and base classes.
- `expo-modules-core/expo-module-gradle-plugin` reads the `v2` flag and applies the Kotlin compiler plugin to the library.
- `expo-modules-autolinking` applies the compiler plugin to `expo`, where it discovers modules on the compile classpath.

In the **module's** `android/build.gradle`, keep `id 'expo-module-gradle-plugin'`. Add the flag to the existing `expoModule` block or create one.

```groovy
expoModule {
  v2 true
}
```

In `build.gradle.kts`, use `expoModule { v2 = true }`. If Gradle cannot resolve `expo-modules-v2-compiler-plugin`, check the Kotlin version. The artifact version includes the exact compiler version, for example `0.3.2-2.3.21`. Avoid pinning a different runtime or compiler in the module.

## Switch the class and its registration together

1. Replace `expo.modules.kotlin.modules.Module` with `io.github.expo.modules.v2.Module`. Import the annotations from `io.github.expo.modules.v2`. Keep the class constructible without arguments.
2. Move `Name("CacheStats")` to `@ExpoModule("CacheStats")`. Without a name, the plugin uses the Kotlin class name. Replace every DSL entry, then remove `definition()` and the `ModuleDefinition` import.
3. In `expo-module.config.json`, remove the migrated class's fully qualified entry from `android.modules` (or the matching `android.projects[].modules`). Entries can be strings or objects with a `class` field. Drop the list if empty. Keep 1.0 classes, services, publication settings, `platforms`, and the Apple config intact.
4. Keep the existing `requireNativeModule("CacheStats")` call. Never register the same JS name through both paths.

The [Kotlin example](android-example.md) shows a package that keeps one class on 1.0.

## Functions and properties

| 1.0 | Kotlin 2.0 |
| --- | --- |
| `Function("read")` | `@JS fun read(...)`. Use `@JS("read")` if the method has a different name. |
| `AsyncFunction`, including `Coroutine` bodies | `@JS suspend fun` returning the result. Throw to reject the JS promise. |
| Explicit `expo.modules.kotlin.Promise` parameter | Return the value from a suspending function. For callback APIs, return `io.github.expo.modules.v2.async.Promise<T>` from a non-suspending `@JS fun` and settle it later. |
| `Property` | `@JS val` with a getter for a live read, or `@JS var` with the original getter and setter. |
| `Constant` | `@JS @Constant val` with a getter. JS caches the first read. Keep context-dependent work out of initializers. |

- A `suspend` export starts on the JS thread and may resume on a different thread after suspension. Use `withContext(Dispatchers.IO)` for blocking I/O, `Dispatchers.Default` for heavy computation, and `Dispatchers.Main` for UI work formerly on `Queues.MAIN`. Preserve serial ordering where callers rely on it. Keep separate sync and async exports if JS calls both.
- `@JS` functions take up to eight positional arguments. The compiler rejects default parameter values, `vararg`, and duplicate JS export names. JS can omit trailing nullable arguments, which arrive as `null`. Apply a fallback in the body only if the contract treats omission and `null` alike.
- Preserve existing `expo.modules.kotlin.exception.CodedException` subclasses and codes. Check both rejected promises and synchronous throws. Even an async call can throw synchronously on the wrong argument count.

## Records, enums and unions

- Replace `: Record` and `@Field` with `@Record` on a data class. Each primary constructor property becomes a JS key. Use the old `@Field("key")` name and keep internal state out of the constructor. Preserve defaults for omittable fields, including `= null`. Defaults apply to missing or `undefined` values. Test explicit `null` separately. A nullable `@Required` field needs special care because a missing key can also decode as `null`.
- Have enums that cross the bridge implement `io.github.expo.modules.v2.Enumerable`. Preserve the existing string or integer values. This marker also protects enum conversion in R8 builds.
- Map `Either` to a `@Union` sealed interface or sealed class. The first matching variant wins. Check overlapping cases and preserve the original choice.

## Events

Replace `Events` and `sendEvent` with an `@Event val` initialized directly by `event<T>()`. Leave `@JS` off it. Inside a module with `startUpdates()` and `stopUpdates()`, these declarations preserve the JS name `onProgress` and the payload `{ percent }`.

```kotlin
@Record
data class ProgressEvent(val percent: Double)

@Event(name = "onProgress")
private val onProgress = event<ProgressEvent>(
  onStartObserving = ::startUpdates,
  onStopObserving = ::stopUpdates
)

private fun report(percent: Double) = onProgress(ProgressEvent(percent))
```

- A bare `@Event` strips the `on` prefix from `onProgress`. Use the original wire name explicitly. For `sendEvent("ready")` with an empty object, use `event<Map<String, String>>()` and send `emptyMap()` to preserve `{}`.
- Move `OnStartObserving` and `OnStopObserving` into the event callbacks. They run on the first subscription and last removal **per event**. If several events share a receiver, check their `isObserved` flags before unregistering it.
- Emission on the JS thread calls listeners immediately. Other threads schedule delivery, so finish updating state first and avoid mutating the payload afterward.

## Context and lifecycle

- Kotlin 2.0 has no `OnCreate` hook. The module gets its context after construction. Use `by lazy` if setup can wait until first use. If setup must run before any JS call, verify a hook with that timing before migrating. Move `OnDestroy` cleanup to `override fun onDestroy()`.
- Import `androidContext`, `reactContext`, and nullable `currentActivity` from `io.github.expo.modules.v2.react`. Use `expo.modules.v2.legacyAppContext` for services such as permissions and scoped directories. For another 2.0 module, import `io.github.expo.modules.v2.module` and call `context.module<OtherModule>()`.
- Replace `OnActivityEntersForeground`, `OnActivityEntersBackground` and `OnActivityDestroys` with a React Native `LifecycleEventListener`. Use `ActivityEventListener` for `OnActivityResult` and `OnNewIntent`. Register with `reactContext` and remove the listener during cleanup. Activity destruction and module destruction can happen at different times.

## Shared objects

Replace a `Class` block with `@ExpoSharedObject("Cache")` on a subclass of `io.github.expo.modules.v2.SharedObject`. List the class in its module with `@ExpoModule("Storage", classes = [Cache::class])`. Mark the JS constructor with `@JS constructor` and expose instance members with `@JS`. Move release cleanup to `sharedObjectDidRelease()`.

A single public constructor can become callable from JS even without `@JS`. Check that `new Storage.Cache(...)` is supposed to work. A listed class needs a JS constructor. SDK 59's Kotlin plugin has no equivalent for static JS members on a shared object. Keep the module on 1.0 if moving a member would change its JS receiver.

## Views

Migrate views only on request. SDK 59's experimental Android views support props. The 0.3.2 runtime does not expose view events or ref methods. A module that needs either stays on 1.0.

- Replace a `View` block with `@ExpoView` on a class taking only a `Context` and extending `io.github.expo.modules.v2.react.views.ExpoNativeView<Props>(context)`. List a top-level view in `@ExpoModule("Cards", views = [CardView::class])`. Preserve named views and put the default view first.
- Replace `Prop` entries with `val` properties on a no-argument `@ViewProps` class. Initializers supply defaults, including when JS removes a prop. Apply changes in `didUpdateProps(diff: PropsDiff<Props>)` using `diff.changed { title }` and `diff.newProps.title`. Import `PropsDiff` from `io.github.expo.modules.v2.views`.

## Verify the migration

Use the host app's Android directory and adapt the Gradle project name, variant, and available test tasks. These commands target a debug build of `:expo-cache`.

```sh
./gradlew projects
./gradlew :expo-cache:compileDebugKotlin :expo-cache:testDebugUnitTest
./gradlew :app:assembleDebug
```

If the module also ships a prebuilt AAR, confirm Gradle builds the edited sources. Check `expo.autolinking.android.buildFromSource` in the app's `package.json`. A library compile alone cannot verify app-level discovery.

Launch the rebuilt app and resolve every affected module by its original name. Exercise the bindings, including omitted arguments, error codes, property writes, repeated constant reads, event payloads, and teardown. For shared objects, construct and release an instance. For views, render the existing wrapper and update and remove props. If a module is missing, check both the library's `v2` flag and the app's autolinking before changing any JS. The Swift scanners do not inspect Kotlin.
