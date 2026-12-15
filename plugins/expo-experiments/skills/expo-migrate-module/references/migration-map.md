# 1.0 to 2.0 Migration Map

For each feature, preserve the JS contract on every requested platform. Check [mixed mode](#mixed-mode) before choosing which exports can move together.

## Module and naming

Move `Name("Camera")` to `@ExpoModule("Camera")`. Without an explicit name, both platforms use the native class name. Verify that `requireNativeModule("Camera")` still resolves.

### Kotlin module

[Enable the Gradle plugin](compatibility.md#android-gradle-setup) and replace `expo.modules.kotlin.modules.Module` with `io.github.expo.modules.v2.Module`. Import the annotations from `io.github.expo.modules.v2`. Keep the module constructible without arguments.

```kotlin
@ExpoModule("Camera")
class CameraModule : Module()
```

Replace every DSL entry, then remove `definition()` and the `ModuleDefinition` import. Remove only this class from the [Android module list](compatibility.md#autolinked-module-discovery) in the same change.

### Swift module

```swift
// 1.0
public final class CameraModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Camera")
  }
}

// 2.0
@ExpoModule("Camera")
public final class CameraModule: Module {}
```

Core reads the `@ExpoModule` name only when `definition()` has no `Name(...)` entry. Remove the old name even when other DSL entries remain.

Keep the `Module` superclass. `@ExpoModule` also works on a class without one, but removing it is not part of a migration: `sendEvent` and the overridable lifecycle hooks come from it.

## Functions

Move the closure to a method. Use `@JS("wireName")` when the native name differs. Preserve positional arity, optional arguments, defaults, errors, return type, and whether JS gets a promise. Neither plugin dispatches same-name overloads. Use [mixed mode](#mixed-mode) if a signature cannot migrate.

### Kotlin functions

```kotlin
// 1.0
Function("sum") { a: Double, b: Double -> a + b }

// 2.0
@JS("sum")
fun add(a: Double, b: Double): Double = a + b
```

- `@JS` functions take up to eight positional arguments. The compiler rejects default parameter values, `vararg`, and duplicate JS export names. JS can omit trailing nullable arguments, which arrive as `null`. Apply a fallback in the body only if the contract treats omission and `null` alike.
- Preserve `expo.modules.kotlin.exception.CodedException` subclasses and codes. Check both rejected promises and synchronous throws. Even an async call can throw synchronously on the wrong argument count.

### Swift functions

```swift
// 1.0
Function("sum") { (a: Double, b: Double) -> Double in
  return a + b
}

// 2.0
@JS("sum")
func add(a: Double, b: Double) -> Double {
  return a + b
}
```

Keep overloads that resolve to the same JS name in `definition()`. The plugin reports two `@JS` members with one JS name on one object as a build error.

Keep in DSL any unsupported signature such as variadics or unresolved generics. `inout` and `isolated` parameters are build errors. A `Promise` parameter is also unsupported; refactor it as described under Async functions.

These argument types work in a `@JS` signature on SDK 59:

- **Free-form values.** `Any`, `[Any]`, and `[String: Any]`, optional or nested, are accepted as arguments, return values, and properties. A 1.0 `[String: Any]` argument keeps its Swift type.
- **Closures.** A function-typed parameter receives the JS function. A closure that returns a value must be `throws`, and it blocks the caller until JS returns. A `@JS` function cannot return a closure. See `references/compatibility.md` for the rules.
- **Tuples.** An unlabeled tuple such as `(Int, String)` converts to a JS array, and a labeled tuple such as `(x: Double, y: Double)` to a JS object. Replacing a 1.0 array or dictionary type with a tuple changes the Swift API, so do it only when the user asks.
- **`JavaScriptValue`.** Take it as `borrowing JavaScriptValue`. Since SDK 58 the DSL no longer accepts `JavaScriptValue` arguments or results, so such a member must migrate.

```swift
// 1.0, no longer compiles since SDK 58
Function("isFunction") { (value: JavaScriptValue) -> Bool in
  return value.isFunction()
}

// 2.0
@JS
func isFunction(_ value: borrowing JavaScriptValue) -> Bool {
  return value.isFunction()
}
```

### Async functions

Both platforms can start async work on the JS thread. Audit every `AsyncFunction` for blocking work and queue requirements even when its JS signature stays the same.

#### Kotlin coroutines

Replace `AsyncFunction` (including `Coroutine` bodies) with `@JS suspend fun`. Return the result or throw to reject the promise. Drop the trailing `expo.modules.kotlin.Promise` parameter. For a callback API, a non-suspending `@JS fun` can return `io.github.expo.modules.v2.async.Promise<T>` and settle it later.

```kotlin
@JS
suspend fun read(path: String): String = withContext(Dispatchers.IO) {
  readFile(path)
}
```

Use `Dispatchers.IO` for blocking I/O, `Dispatchers.Default` for heavy computation, and `Dispatchers.Main` for UI work formerly on `Queues.MAIN`. A coroutine can resume on another thread. Preserve serial ordering where callers rely on it. If JS also calls `readSync`, keep a separate synchronous `@JS fun readSync`.

#### Swift async methods

A `@JS` signature cannot take a trailing `Promise`. Choose one of three forms according to how the work produces its result.

**1. Standard `async` method.** The common case. Swift `async` maps to a JS Promise:

```swift
// 1.0
AsyncFunction("load") { (url: URL) -> String in
  return try loadSynchronously(url)
}

// 2.0
@JS
func load(url: URL) async throws -> String {
  return try await loadResource(url)
}
```

**2. Checked continuation.** When the result arrives through a delegate or completion handler that fires once, wrap it with `withCheckedThrowingContinuation` (or `withCheckedContinuation` for non-throwing callbacks, or an `AsyncStream` for repeated values). This is the usual refactor for a 1.0 `AsyncFunction` that took a trailing `Promise` instance:

```swift
// 1.0
AsyncFunction("start") { (promise: Promise) in
  scanner.start(
    onSuccess: { result in promise.resolve(result) },
    onFailure: { error in promise.reject(error) }
  )
}

// 2.0
@JS
func start() async throws -> ScanResult {
  return try await withCheckedThrowingContinuation { continuation in
    scanner.start(
      onSuccess: { result in continuation.resume(returning: result) },
      onFailure: { error in continuation.resume(throwing: error) }
    )
  }
}
```

Resume the continuation exactly once on every path. If the callback API cannot guarantee that, or the refactor is otherwise unsafe, keep the function on the DSL instead of forcing it.

**3. Synchronous method returning a `Task`.** The `Task` encodes to a promise that settles with its result. Use it when the work is naturally a `Task`, or when a promise is needed as a value nested inside another encoded result rather than as the function's own return:

```swift
// 2.0
@JS
func download(url: URL) -> Task<DownloadResult, any Error> {
  return Task {
    try await self.downloader.download(url)
  }
}
```

This shape requires the `JavaScriptEncodable` conformance for `Task`, which `expo-modules-jsi` provides (encode-only; a JS promise does not decode back into a `Task`). A `Task { }` created here starts on the JS thread. To run the work off it, see [Returning a `Task` in Swift](#returning-a-task-in-swift).

#### Swift threading

This is the highest-risk part of an async migration, because the code compiles and the JS signature is unchanged while the work moves onto a different thread.

The two versions schedule async work from opposite starting points:

| | 1.0 `AsyncFunction` | 2.0 `async` `@JS` |
| --- | --- | --- |
| Where the body starts | off the JS thread, from the first statement | on the JS thread |
| When it leaves the JS thread | never runs there | at the first real suspension point |
| A body with no `await` | still runs off the JS thread | runs entirely on the JS thread |

A 2.0 async member is `@JavaScriptActor`-isolated and stays on the JS thread until it actually suspends. So the dangerous case is a function marked `async` whose body never awaits anything, or awaits only after doing substantial work. In 1.0 that body was off the JS thread from the start; migrated verbatim to 2.0, it now blocks the JS thread for its full duration. Nothing in the JS contract reveals this: the function still returns a promise.

Audit every `AsyncFunction` you migrate for what the body does before its first `await`:

- No `await` at all, or synchronous work ahead of the first `await`: the work is on the JS thread. Treat it as a regression unless the body is trivial.
- Blocking I/O, file or database access, image or crypto work, or an unbounded loop: never leave this on the JS actor.
- `.runOnQueue(...)` in 1.0: the queue was the contract. See the continuation pattern below.

To restore the 1.0 behavior, use the `@JS` macro's `.concurrent` option:

```swift
// Body runs off the JS thread, like a 1.0 AsyncFunction.
@JS(.concurrent)
func process(input: String) async throws -> String {
  return try self.processor.process(input)
}

// The option is variadic, so it combines with an explicit JS name.
@JS("doWork", .concurrent)
func performWork() async throws {}
```

Only the body moves. Arguments are still decoded on the JS thread and the result is still encoded back on it, so `.concurrent` changes execution, not the JS contract. This makes it the preferred fix for a migrated function that relied on 1.0 background execution: the intent is explicit and the body stays as written.

Three constraints:

- `.concurrent` is valid only on an `async` function. On anything else it is diagnosed on the `@JS` attribute.
- You must still write `async` yourself. The macro cannot add it, but the diagnostic for a synchronous function carries a fix-it that inserts it.
- The call sends the module or shared object off the JS thread, so in Swift 6 language mode the class must be `Sendable`. `Module` and `SharedObject` are not `Sendable`, so `@unchecked Sendable` is the only conformance a subclass can have. `@ExpoModule` and `@SharedObject` add it when the class is not `Sendable` yet, so do not declare it. A subclass of a migrated module or shared object gets a warning until it declares `@unchecked Sendable` again. The compiler no longer checks this state, so check that the off-thread code touches only state that is safe to share, and say in a comment what guards it.

#### Returning a `Task` in Swift

A synchronous `@JS` function that returns a `Task` also gives JS a promise (shape 3), and the task can run the work off the JS thread. That happens only when the task does not inherit `@JavaScriptActor`:

```swift
// The detached task runs on the concurrent thread pool. The function returns right away.
@JS
func clearCache() -> Task<Void, any Error> {
  return Task.detached {
    try FileManager.default.removeItem(at: self.cacheDirectory)
  }
}
```

- The macro isolates a synchronous `@JS` function to `@JavaScriptActor`, and `Task { }` inherits that isolation. The executor of that actor runs each job immediately on the current thread, so the body of a `Task { }` runs on the JS thread before the function even returns. Use `Task.detached { }`, or mark the function `nonisolated` so that its `Task { }` runs on the concurrent thread pool.
- In Swift 6 language mode the closure sends `self` off the JS thread, so the class needs the `@unchecked Sendable` conformance described under `.concurrent`.
- Throw inside the task, not from the function. An error that the function throws before it returns the task reaches JS as a synchronous exception, where a 1.0 `AsyncFunction` rejected its promise.

For a plain migration, prefer `@JS(.concurrent)`: it keeps the `async` signature and the body as written. Return a `Task` when the work already is one.

#### Sync and async pairs in Swift

1.0 modules often register one body twice: a `Function` for synchronous calls and an `AsyncFunction` that runs the same work off the JS thread. Merge the pair with `.withAsync`, which binds the function under its own JS name and again under the given name as a promise-returning variant that runs on the concurrent thread pool:

```swift
// 1.0
Function("readSync") { (path: String) throws -> String in
  return try self.readFile(path)
}
AsyncFunction("read") { (path: String) throws -> String in
  return try self.readFile(path)
}

// 2.0
@JS("readSync", .withAsync("read"))
func readSync(path: String) throws -> String {
  return try readFile(path)
}
```

Constraints:

- The function must be synchronous. On an `async` function the macro rejects the option and points to `.concurrent`.
- The name must be a string literal, and the option can appear only once.
- The variant is not isolated to the JS thread, so the body must be safe on any thread. A function isolated to a global actor such as `@MainActor` is rejected; mark it `nonisolated` when its isolation comes from elsewhere.
- In Swift 6 language mode the class needs the `@unchecked Sendable` conformance described under `.concurrent`.

#### Queue-pinned functions in Swift

For `.runOnQueue(.main)`, mark the `async` function `@MainActor`. The macro then does not isolate it to the JS thread, and the body runs on the main actor. `expo-haptics` migrated this way in SDK 58:

```swift
// 1.0
AsyncFunction("selectionAsync") {
  UISelectionFeedbackGenerator().selectionChanged()
}
.runOnQueue(.main)

// 2.0
@JS
@MainActor
func selectionAsync() async {
  UISelectionFeedbackGenerator().selectionChanged()
}
```

For a function pinned to any other queue, prefer restructuring the work onto the Swift Concurrency model (structured concurrency, an actor, or a detached task for blocking work). When that is not feasible because the queue itself is the contract, for example a library that must be called from one serial queue, convert to an `async` method that dispatches to that queue inside a checked continuation:

```swift
// 1.0
AsyncFunction("process") { (input: String) -> String in
  return try self.processor.process(input)
}
.runOnQueue(processingQueue)

// 2.0
@JS
func process(input: String) async throws -> String {
  return try await withCheckedThrowingContinuation { continuation in
    processingQueue.async {
      do {
        continuation.resume(returning: try self.processor.process(input))
      } catch {
        continuation.resume(throwing: error)
      }
    }
  }
}
```

## Properties and constants

A `Property` getter runs on every JS read. A `Constant` computes its value on the first JS read and caches it. Preserve both evaluation time and mutability.

### Kotlin properties

Use `@JS val` with a getter for a live read, or `@JS var` with the original getter and setter. Add `@Constant` to a getter-only `@JS val` for a constant. Keep context-dependent work out of initializers.

```kotlin
@JS
var volume = 1.0

@JS
@Constant
val buildInfo: String
  get() = computeBuildInfo()
```

### Swift properties

Map a getter to a getter-only `@JS var` and a getter/setter pair to a settable stored or computed `@JS var`.

```swift
// 1.0
Property("volume") { self.volume }
  .set { self.volume = $0 }

// 2.0
@JS
var volume: Double = 1
```

Access control does not define JS mutability. Verify whether the declaration is syntactically settable; a stored `var` normally produces a JS setter.

Map a 1.0 `Constant` to `@JS(.cached)` on a getter-only computed property. The first read stores the value as a read-only data property on the JS object, so later reads skip the native getter.

```swift
// 1.0
Constant("buildInfo") { computeBuildInfo() }

// 2.0
@JS(.cached)
var buildInfo: String {
  computeBuildInfo()
}
```

`.cached` on a function, an initializer, a stored property, a property with a setter, or a `lazy var` is a build error. To keep a JS name that differs from the Swift name, put the name first: `@JS("buildInfo", .cached)`. A `@JS lazy var` also caches its first value, but its first read is not safe when two threads read it at once, so prefer `.cached`.

A `@JS let` also produces a read-only JS property, but it initializes with the module instance. Use it only for a cheap value whose evaluation time does not matter, such as a literal:

```swift
@JS
let apiVersion = 3
```

Avoid `.cached` and `lazy var` on a live `Property` getter. Both freeze the first value.

## Events

Replace `Events(...)` and `sendEvent(...)` with a typed `@Event`. Both platforms strip a leading `on` by default. Give the original wire name explicitly so listeners keep receiving `onProgress`. Check empty payloads and when listeners run.

### Kotlin events

Initialize an `@Event val` directly with `event<T>()`. Leave `@JS` off it. In this example, the module starts and stops progress updates as listeners subscribe and unsubscribe.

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

- For `sendEvent("ready")` with an empty object, use `event<Map<String, String>>()` and send `emptyMap()` to preserve `{}`.
- Move `OnStartObserving` and `OnStopObserving` into the event callbacks. They run on the first subscription and last removal **per event**. If several events share a receiver, check their `isObserved` flags before unregistering it.
- Emission on the JS thread calls listeners immediately. Other threads schedule delivery, so finish updating state first and avoid mutating the payload afterward.

### Swift events

Declare a typed function property.

```swift
@Record
struct ProgressEvent {
  var percent: Double
}

// Explicit string preserves the old wire name.
@Event("onProgress")
var onProgress: (ProgressEvent) -> Void

func report(percent: Double) {
  onProgress(ProgressEvent(percent: percent))
}
```

Swift also decapitalizes the remainder of the name, so `onProgress` without an explicit wire name emits `progress`.

For payloads, create or reuse a `JavaScriptEncodable` type instead of preserving an untyped dictionary. A `[String: Any]` payload also works, written with `sending`: `var onInfo: (sending [String: Any]) -> Void`. Migrate `OnStartObserving` and `OnStopObserving` to the `didStartListening(event:)`/`didStopListening(event:)` lifecycle hooks (see Lifecycle).

A `() -> Void` event sends `undefined` to the listener. A 1.0 `sendEvent("name")` without a body sent `{}`, so a listener that reads a field of its argument throws after a verbatim migration. Check the JS listeners. When any of them reads the argument, keep an object payload with an empty record:

```swift
@Record
struct ReadyEvent {}

@Event("onReady")
var onReady: (ReadyEvent) -> Void

// Sends {} as before.
onReady(ReadyEvent())
```

Use `() -> Void` only when no listener reads the argument, or when the user approves the change.

Default `@Event` dispatch schedules onto the JS thread, and the listeners run later, also when the event is sent on the JS thread. The property is callable from any thread. Map a 1.0 `sendEvent` to the default. `@Event(sync:)` does not exist. Two options run the listeners before the call returns:

- `.inline` does it when the call is on the JS thread. On other threads, it schedules the event. It never blocks.
- `.blocking` does it on any thread. A call from another thread waits for the JS thread, so it can freeze the UI or deadlock. Never call it from an `async` function.

Use an option only when the user asks for it, and prefer `.inline`. With either option, the event can reach the listeners before events sent earlier without an option, and the listeners can call back into the module before the call returns.

## Shared objects

Move instance behavior from the `Class(...)` block onto the shared object. Keep the JS constructor, instance methods, and static methods on their original receivers.

### Kotlin shared objects

Replace a `Class` block with `@ExpoSharedObject("Cache")` on a subclass of `io.github.expo.modules.v2.SharedObject`. List the class in its module with `@ExpoModule("Storage", classes = [Cache::class])`. Mark the JS constructor with `@JS constructor` and expose instance members with `@JS`. Move release cleanup to `sharedObjectDidRelease()`.

A single public constructor can become callable from JS even without `@JS`. Check that `new Storage.Cache(...)` is supposed to work. A listed class needs a JS constructor. SDK 59's Kotlin plugin has no equivalent for static JS members on a shared object. Keep the module on 1.0 if moving a member would change its JS receiver.

### Swift shared objects

```swift
// 2.0
@SharedObject
final class Download: SharedObject {
  @JS
  init(url: URL) {
    self.url = url
  }

  @JS
  func pause() {}

  @JS
  var progress: Double { currentProgress }
}

@ExpoModule(classes: [Download.self])
final class DownloadModule: Module {}
```

Drop the leading owner argument used by instance DSL closures; use `self` in the real instance method. Preserve constructor arity and JS member names.

`@SharedObject` accepts any direct or indirect `SharedObject` subclass. That includes a `SharedRef<T>` subclass, such as `final class AudioPlayer: SharedRef<AVPlayer>`. Keep the superclass as it is.

The 1.0 DSL has no inheritance between JS classes: each `Class(...)` block exposes only its own entries. In 2.0, the JS class of a `@SharedObject` class extends the JS class of its nearest `@SharedObject` superclass. So when both classes of a Swift hierarchy migrate, the JS subclass also gets the `@JS` members of the superclass, and its instances are `instanceof` the superclass. That adds to the JS API: say so in the handoff. JavaScript cannot create a subclass through the `@JS init` of its superclass, so give each subclass that JS creates its own `@JS init`.

A `@MainActor` `@JS` function on a shared object returns a promise, also when it is synchronous. Do not add `@MainActor` to a member that 1.0 exposed as a synchronous `Function`, unless the user approves the change.

Core supplies the decoration and construction hooks for instance members, static members, and the `@JS init`. Never create both a 1.0 `Class(...)` entry and a 2.0 registration for the same class without confirming that core intentionally merges them.

Static members belong to shared objects, not modules: a module is exported to JS as an instance, so Swift `static` members on a `Module` class are not useful there. Keep module-level values as instance `@JS` members.

#### Static members

A static member installs on the JS class object itself, so JS reaches it as `Download.supportedSchemes()`, not through an instance. The 1.0 DSL has dedicated components for this: `StaticFunction` and `StaticAsyncFunction`. Unlike `Function`, they do not receive the instance as their first argument. There is no static *property* component in 1.0, so a static value was exposed as a `StaticFunction` returning it.

```swift
// 1.0
Class(Download.self) {
  Constructor { (url: URL) in Download(url: url) }

  // Instance function: receives the owner as its first argument.
  Function("pause") { (download: Download) in
    download.pause()
  }

  // Static: no owner argument, callable as Download.supportedSchemes()
  StaticFunction("supportedSchemes") { () -> [String] in
    Download.supportedSchemes
  }
}
```

```swift
// 2.0
@SharedObject
final class Download: SharedObject {
  @JS
  init(url: URL) { self.url = url }

  @JS
  func pause() {}

  @JS
  static func supportedSchemes() -> [String] {
    return Self.schemes
  }
}
```

`StaticFunction` and `StaticAsyncFunction` both collapse into a `static` (or `class`) Swift declaration, with `async` carrying the distinction, exactly as `Function`/`AsyncFunction` do for instance members. Because 1.0 had no static property component, a `StaticFunction` that only returns a stored value can become a `@JS static var` in 2.0. That changes the JS contract from a call to a property access, so do it only when the user asks; a syntax migration keeps it a function.

Instance members bind onto the class prototype, while `static`/`class` members bind onto the JS class object through a separate hook. Confirm a migrated static member by calling it on the JS class, not on an instance: an instance-side test passes whether or not static binding works.

## Records

Replace `@Field` wrappers with `@Record`. Preserve each JS key and check missing values, `undefined`, and explicit `null` separately.

### Kotlin records and enums

Use a data class and drop `: Record`. Each primary constructor property becomes a JS key. Use the original `@Field("key")` name and keep internal state out of the constructor.

```kotlin
@Record
data class Options(val source: String, val retries: Int = 3, val label: String? = null)
```

Preserve defaults for omittable fields, including `= null`. Defaults apply to missing or `undefined` values. Check nullable `@Required` fields carefully because a missing key can also decode as `null`.

Have enums that cross the bridge implement `io.github.expo.modules.v2.Enumerable`. Preserve the existing string or integer values. This marker also protects enum conversion in R8 builds.

### Swift records

Encode requiredness in the declaration.

```swift
@Record
struct Options {
  var source: URL       // required
  var retries: Int = 3  // omittable; default applies
  var label: String?    // omittable and nullable
}
```

Rules:

- non-optional with no default: required
- any property with a default: omittable
- optional type: omittable and nullable

Preserve the 1.0 contract exactly. For example, migrate `@Field var source: URL? = nil` to `var source: URL?`, not to `var source: URL`, unless the user approved a breaking change.

Every non-`static`, non-`private`/`fileprivate`, non-`lazy` stored property is part of the 2.0 record surface. If the old type contains stored bookkeeping that was not a 1.0 field, make it `private` with a default value, move it out of the record, or leave the type on 1.0. Verify that each field supports the required `JavaScriptDecodable`/`JavaScriptEncodable` direction. Free-form fields such as `[String: Any]?` are accepted.

`@Record` applies to a struct, or to a `final class` with no inheritance clause. A 1.0 record class (`class Options: Record`) must become `final` and drop `: Record`. The macro adds the conformance, and other protocol conformances go in an extension. When the class has a superclass or subclasses, convert it to a struct only if no Swift caller relies on reference semantics; otherwise keep it on 1.0.

## Unions

When replacing `Either` with `@Union`, keep the original order of alternatives. The first matching variant wins. Test overlapping cases such as `Int` and `Double`.

### Kotlin unions

Apply `@Union` to a sealed interface or sealed class.

### Swift unions

Apply `@Union` to a non-generic `enum` whose every case carries exactly one associated value.

```swift
// 1.0: JS `string | SourceOptions`, unwrapped by probing each side.
@JS
func load(_ source: Either<String, SourceOptions>) throws {
  if let text: String = source.get() {
    load(url: URL(string: text))
  } else if let options: SourceOptions = source.get() {
    load(url: options.url, headers: options.headers)
  }
}
```

```swift
// 2.0: the same JS type, as a named enum.
@Union
enum Source {
  case text(String)
  case options(SourceOptions)   // a @Record
}

@JS
func load(_ source: Source) throws {
  switch source {               // exhaustive; each payload keeps its static type
  case .text(let text):
    load(url: URL(string: text))
  case .options(let options):
    load(url: options.url, headers: options.headers)
  }
}
```

In this example `Either<String, SourceOptions>` becomes two cases in the same order, so JS can still pass a string or an options object.

Besides `switch`, a value unwraps by payload type without naming the case, which is the closest analogue to 1.0's `get()`:

```swift
let text = try source.as(String.self)              // throws on a mismatch
let options = try? source.as(SourceOptions.self)   // SourceOptions?
```

A type the union does not carry is a compile error, not a runtime `nil`. A mismatch on a held value throws, where 1.0's `get()` returned `nil`, so a migrated probe chain must become a `switch` or a `try?`.

Constraints, each a compile error: a generic enum, no cases, a case with no payload or more than one, a default value on the payload, and two cases with the identical payload spelling.

Treat adopting `@Union` as an API-shape change to raise with the user rather than a mechanical step: it renames nothing in JS, but it does restructure Swift call sites.

## Views

2.0 views are **experimental** in SDK 59. Migrate a view only when the user asks for it. Explain the platform limits first.

### Kotlin views

The 0.3.2 Android runtime supports props but has no view events or ref methods. A module that needs either stays on 1.0.

- Replace a `View` block with `@ExpoView` on a class taking only a `Context` and extending `io.github.expo.modules.v2.react.views.ExpoNativeView<Props>(context)`. List a top-level view in `@ExpoModule("Cards", views = [CardView::class])`. Preserve named views and put the default view first.
- Replace `Prop` entries with `val` properties on a no-argument `@ViewProps` class. Initializers supply defaults, including when JS removes a prop. Apply changes in `didUpdateProps(diff: PropsDiff<Props>)` using `diff.changed { title }` and `diff.newProps.title`. Import `PropsDiff` from `io.github.expo.modules.v2.views`.

### Swift views

- UIKit views work.
- A 2.0 SwiftUI view renders only inside an `@expo/ui` `<Host>`.
- A 2.0 view can't size itself. Its style in JS must give the size. Check every JS call site before you migrate the view.

Otherwise keep `View`, `Prop`, view `Events`, and `OnViewDidUpdateProps` on the DSL. A module that migrates its other members and keeps its views on the DSL is a normal mixed-mode result.

A 2.0 view declares its props and events once, in a `@ViewProps` struct, and the view class reads them from `props`:

```swift
// 1.0
View(PlayerView.self) {
  Events("onEnd")

  Prop("isMuted") { (view: PlayerView, isMuted: Bool?) in
    view.player.isMuted = isMuted ?? true
  }

  AsyncFunction("play") { (view: PlayerView) in
    view.player.play()
  }
}

// 2.0
@ViewProps
public struct PlayerViewProps {
  var isMuted = true
  var onEnd: () -> Void
}

@ExpoView<PlayerViewProps>
public final class PlayerView: ExpoNativeView {
  let player = AVPlayer()

  public func didUpdateProps(_ diff: PlayerViewProps.Diff) {
    if diff.changed(.isMuted) {
      player.isMuted = props.isMuted
    }
  }

  @JS
  func play() {
    player.play()
  }

  func playerDidEnd() {
    props.onEnd()
  }
}

@ExpoModule("Player", views: [PlayerView.self])
public final class PlayerModule: Module {}
```

| 1.0 | 2.0 |
| --- | --- |
| `View(MyView.self) { ... }` | `@ExpoView<MyViewProps>` on the view, listed in `@ExpoModule(views:)` |
| `ExpoView` superclass, `init(appContext:)` | `ExpoNativeView` superclass, `init(frame:)` |
| `Prop("name") { (view, value: T?) in view.x = value ?? fallback }` | `var name: T = fallback` in the `@ViewProps` struct |
| `OnViewDidUpdateProps`, or work in each `Prop` setter | `didUpdateProps(_:)` with `diff.changed(.name)` |
| `Events("onEnd")` and an `EventDispatcher` property | `var onEnd: (Payload) -> Void` in the `@ViewProps` struct, called as `props.onEnd(payload)` |
| `AsyncFunction("play") { (view: MyView) in ... }` | `@JS func play()` on the view class |

Rules:

- A value prop needs an initial value or an optional type. It has that value until React sets the prop and again after React removes it. Use the fallback of the 1.0 setter (`value ?? fallback`) as the initial value.
- An event prop takes no parameter or one `JavaScriptEncodable` payload. Its JS name is the property name as written, with no `on` prefix stripped. JS gets the payload in `event.nativeEvent`, as before. Pass a record directly; drop `toDictionary()`.
- A `@JS` function on a UIKit view runs on the main actor and returns a promise in JS, as a 1.0 view `AsyncFunction` did. Its argument and result types must be `Sendable`.
- Keep the view name. A 2.0 view is registered under its type name, or the name in `@ExpoView<Props>("CustomName")`. Remove its `View(...)` entry from `definition()`: when the module still has a DSL view with the same name, core does not register the 2.0 view.
- The first 2.0 view of a module is its default view, the one that `requireNativeView('ModuleName')` returns, only when the module has no DSL views left.
- A SwiftUI view is a `View` struct with `@ExpoView<Props>`. The macro adds `props`, `children`, and `appContext`. For `@JS` functions or state, add a `ViewState<Props>` subclass with `@ViewState`, and use `@ExpoView<Props, State>`.

## Lifecycle

Match the original setup and cleanup timing. Check subscription changes, app state changes, and module teardown separately.

| 1.0 | Kotlin 2.0 | Swift 2.0 |
| --- | --- | --- |
| `OnCreate` | No equivalent. Use `by lazy` only if setup can wait until first use. | `didCreate()` |
| `OnDestroy` | `override fun onDestroy()` | `willDestroy()` |
| `OnStartObserving` | `event(onStartObserving = …)` | `didStartListening(event:)` |
| `OnStopObserving` | `event(onStopObserving = …)` | `didStopListening(event:)` |

### Kotlin context and lifecycle

A module gets its context after construction. If setup must run before any JS call, verify a hook with that timing before migrating.

- Import `androidContext`, `reactContext`, and nullable `currentActivity` from `io.github.expo.modules.v2.react`. Use `expo.modules.v2.legacyAppContext` for services such as permissions and scoped directories. For another 2.0 module, import `io.github.expo.modules.v2.module` and call `context.module<OtherModule>()`.
- Replace `OnActivityEntersForeground`, `OnActivityEntersBackground` and `OnActivityDestroys` with a React Native `LifecycleEventListener`. Use `ActivityEventListener` for `OnActivityResult` and `OnNewIntent`. Register with `reactContext` and remove the listener during cleanup. Activity destruction and module destruction can happen at different times.

### Swift lifecycle

| 1.0 | Swift 2.0 |
| --- | --- |
| `OnAppEntersForeground` | `appWillEnterForeground()` |
| `OnAppBecomesActive` | `appDidBecomeActive()` |
| `OnAppEntersBackground` | `appDidEnterBackground()` |

- Use the `override` keyword when the class inherits `Module`/`BaseModule`; define the hooks directly (no `override`) when the conformance comes only from `@ExpoModule`. Hooks added only in a subclass of a macro module are not called; keep them on the class that declares the conformance.
- The listening hooks receive the event name. A module-wide 1.0 `OnStartObserving` ignores the argument; a per-event `OnStartObserving("name")` becomes a comparison on it.
- `didCreate()` runs after the module is registered, slightly later than 1.0 `OnCreate`, which fires before registration; `willDestroy()` runs at holder teardown. Verify nothing depends on the earlier timing before migrating `OnCreate`.
- DSL lifecycle components can remain during an incremental migration and each fires exactly once, but do not implement a DSL component and its hook for the same behavior, or the work runs twice.
- The three app hooks run on the main thread.

`OnAppContextDestroys` has no 2.0 hook. Keep it in `definition()`.

## Mixed mode

**Kotlin** — The two APIs use different `Module` base classes. Migrate whole classes within a package. If a member or view must stay on the DSL, keep its class and registration on 1.0. If a record or shared object still crosses a 1.0 boundary, keep a compatible representation for that boundary.

**Swift** — Core merges `@ExpoModule` with a non-empty `definition()`. Keep only unsupported entries in the DSL and avoid duplicate names across macro and DSL registrations. `expo-sqlite` is a shipped example: its `@ExpoModule` lists two shared-object classes in `classes:`, while one more shared-object class stays in `definition()`.

Before deleting a Swift `definition()`, check for any remaining entries.

- `Name(...)` entry whose name differs from the `@ExpoModule` name
- views or view events that stay on the DSL
- `OnAppContextDestroys` or other lifecycle components without a 2.0 hook
- queue-pinned functions

## Contract checklist

For every migrated member compare before and after:

| Concern | Must remain stable |
| --- | --- |
| Module | registration name and `requireNativeModule` key |
| Function | JS name, accepted arity, omitted/default behavior, sync/Promise result, error codes |
| Property | JS name, read/write behavior, evaluation/caching |
| Event | listener string, payload shape, timing |
| Record | field names, requiredness, nullability, defaults |
| Shared object | constructor shape, prototype vs constructor placement, identity, class chain |
| View | view name, prop names and their values when unset, event names and payloads, ref functions, size from the JS style |
| Execution | JS thread, UI thread, background work, ordering |
