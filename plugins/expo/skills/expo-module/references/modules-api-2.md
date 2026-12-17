# Expo Modules API 2.0 (Swift, iOS)

Expo Modules API 2.0 writes the Swift side of a module as plain declarations with macros, instead of a `definition()` DSL. A compiler plugin generates the code that binds them to JavaScript. The macros come with `ExpoModulesCore`, so the iOS build needs no extra setup.

- It is a **beta** in SDK 59 and later (`expo` 59.0.0 or later). The API can still change. Tell the user this before you write a large module with it.
- It needs Xcode with Swift 6.3 or later, and iOS 16.4, tvOS 16.4, or macOS 13.4 or later. The module can use the Swift 5 or Swift 6 language mode.
- This skill uses it for **iOS only**. API 2.0 also has Kotlin annotations, which this skill doesn't cover. Write the Android side with the module definition DSL (`references/native-module.md`), with the same module name and the same JavaScript API.
- Docs: https://docs.expo.dev/modules/v2/overview/

## Set up a module

1. Scaffold the module with `create-expo-module` (`references/create-expo-module.md`).
2. In `expo-module.config.json`, remove the `modules` list from the `apple` object. Remove the `apple` object only when nothing else is left in it, and keep other keys, such as `appDelegateSubscribers`. Without the list, autolinking scans the Swift files for `@ExpoModule` classes. Keep `android.modules` for the Kotlin DSL module:

   ```json
   {
     "platforms": ["apple", "android"],
     "android": {
       "modules": ["expo.modules.mymodule.MyModule"]
     }
   }
   ```

   An `apple.modules` list turns off the scan, also an empty list. If the package also has an iOS module on the DSL, keep the list and add every module class to it, including the `@ExpoModule` classes.

3. Replace the Swift module class:

   ```swift
   import ExpoModulesCore

   @ExpoModule("MyModule")
   public final class MyModule: Module {
     @JS
     func hello(name: String) -> String {
       "Hello \(name)!"
     }
   }
   ```

4. Load it in TypeScript by name, as any module: `requireNativeModule<MyModule>('MyModule')`. This works on Android and iOS.
5. Rebuild the app. Native changes need a new build.

Rules for the module class:

- Make it `public` (or `open`). Autolinking can use only `public` and `open` classes. The macro shows a warning and a fix-it.
- The argument of `@ExpoModule` is the JavaScript name. Without it, the name is the class name. Do not add a `Name(...)` entry.
- Keep `: Module`. `@Event` needs it, and the lifecycle hooks below override methods of `Module`.
- `@JS` works only on members in the class body. `@JS` on a member of an extension, on a module `init`, on a `static` member of a module, or on a generic function is a build error.
- `@ExpoModule` adds an `@unchecked Sendable` conformance, so you don't need to declare it. Keep state that more than one thread uses behind a lock or an actor.
- `@ExpoModule`, `@SharedObject`, and `@JSClass` isolate each `@JS` member to `JavaScriptActor`, except `.concurrent` and `.withAsync` functions, and members that are `nonisolated` or isolated to another global actor, such as `@MainActor`. So the lifecycle hooks, such as `didCreate()`, and the body of a `.concurrent` function can't read or write a `@JS` property synchronously: it is a build error, and `swift:check` doesn't report it. For a property that more than one thread uses, keep the value in a `Mutex` of `ExpoModulesCore` (`private let value = Mutex(0)`) and mark the `@JS` property `nonisolated`.

## Check the macros and generate TypeScript types

`expo` provides the `expo-modules` command, so a module that depends on `expo` has it. Run it in the module directory. `--no-install` keeps `npx` from downloading a package; when the command is missing, install the module's dependencies.

```bash
# Macro errors and warnings, without a build. Exit code 1 on an error.
npx --no-install expo-modules swift:check ios
# Apply the fix-its of the macros, then check again.
npx --no-install expo-modules swift:check --fix ios
# Print the code that the macros generate, for one member.
npx --no-install expo-modules swift:expand --symbol MyModule.hello ios/MyModule.swift
# Write the TypeScript types of the Swift API to src/native.types.ts.
npx --no-install expo-modules typegen
# In CI: exit code 1 when src/native.types.ts is out of date.
npx --no-install expo-modules typegen --check
```

- Run `swift:check` after each change. It is fast, but it sees only syntax. Type errors still need an Xcode build.
- `typegen` reads only the Swift files. Use its types with `requireNativeModule<MyModule>('MyModule')`. Its default export uses `requireOptionalNative`, which is `null` on Android, on web, and for local modules, so do not use the default export for a cross-platform module.
- You can add doc comments to `src/native.types.ts`. `typegen` keeps them when it writes the file again.
- The mock generator does not read `@JS` members.

## Functions

```swift
@JS
func add(a: Int, b: Int) -> Int { a + b }

// Another JavaScript name.
@JS("import")
func importKey(key: String) -> Bool { ... }

// JavaScript can leave out trailing arguments that have a default value or an optional type.
@JS
func greet(name: String, loudly: Bool = false) -> String { ... }
```

- Each argument and result type must convert to and from JavaScript. A type that does not convert is a build error.
- Two `@JS` members with the same JavaScript name on one object are a build error. There are no overloads.
- To get a JavaScript value without a conversion, take `borrowing JavaScriptValue`. A synchronous function can add `in runtime: borrowing JavaScriptRuntime` as its last parameter. JavaScript does not pass it.
- A closure parameter takes a JavaScript function: `onProgress: @escaping (Double) -> Void`. A closure that returns a value must be `throws`, and it blocks the caller until JavaScript returns. An `async` closure waits for the promise of the JavaScript function.

## Asynchronous functions and threads

JavaScript calls `@JS` functions on the JavaScript thread. An `async` function returns a promise, but it also **starts on the JavaScript thread**. Long work there blocks JavaScript.

```swift
// The promise settles with the result, or rejects with the thrown error.
@JS
func loadAsync(url: URL) async throws -> String { ... }

// The body runs on the concurrent thread pool. Use it for file I/O, hashing, and other long work.
@JS(.concurrent)
func digestAsync(data: Data) async -> Data { ... }

// Main-thread work (UIKit): mark an async function @MainActor.
@JS
@MainActor
func impactAsync(style: ImpactStyle) async {
  UIImpactFeedbackGenerator(style: style.toFeedbackStyle()).impactOccurred()
}

// readTextSync(path) returns the text. readText(path) returns a promise and runs on the concurrent thread pool.
@JS("readTextSync", .withAsync("readText"))
func readText(path: String) throws -> String { ... }

// A synchronous function can return a Task. JavaScript gets a promise that settles with its result.
// Task { } inherits JavaScriptActor, so its work before the first await runs on the JavaScript thread. Use Task.detached { } for blocking work.
@JS
func fetchAsync(url: URL) -> Task<Data, any Error> {
  Task { try await URLSession.shared.data(from: url).0 }
}
```

- `.concurrent` is valid only on an `async` function. Arguments and the result still convert on the JavaScript thread. Only the body moves.
- `.withAsync("name")` is valid only on a synchronous function that is not isolated to a global actor, such as `@MainActor`. The name must be a string literal. The body must be safe on any thread.
- To give a name and an option, put the name first: `@JS("bytes", .concurrent)`.
- A JavaScript value (`JavaScriptValue`, `JavaScriptObject`) is valid only on the JavaScript thread. A `.concurrent` or `.withAsync` function cannot take or return one, and an `async` function cannot return one.
- When the isolation of a `@JS` function comes from another place, such as a protocol, the error points into the generated code. Mark the function `nonisolated`.

## Properties and constants

```swift
// Read and write from JavaScript. The getter runs on each read.
@JS
var volume: Double = 1.0

// Read-only.
@JS
var isMuted: Bool { volume == 0 }

// Constant: the getter runs once, and JavaScript gets a read-only value.
@JS(.cached)
var isSupported: Bool { true }

// A symbol key instead of a name: Symbol.toStringTag, Symbol.iterator, or Symbol.for("app.id").
@JS(symbol: .toStringTag)
var tag: String { "MyModule" }
```

- `.cached` is valid only on a getter-only computed property. Prefer it to a `@JS lazy var` for a constant.
- A stored `var` gives a JavaScript setter. A `let` or a getter-only property is read-only.

## Events

```swift
@Record
struct ProgressEvent {
  var percent: Double
}

@ExpoModule("MyModule")
public final class MyModule: Module {
  // The JavaScript name drops the "on" prefix: this sends "progress".
  @Event
  var onProgress: (ProgressEvent) -> Void

  // An explicit JavaScript name.
  @Event("onChangeTheme")
  var onChangeTheme: (String) -> Void

  func report(percent: Double) {
    onProgress(ProgressEvent(percent: percent))
  }
}
```

```ts
const subscription = MyModule.addListener('progress', (event) => console.log(event.percent));
subscription.remove();
```

- Call the property from any thread to send the event. By default, the event is scheduled on the JavaScript thread and the listeners run later.
- When the Android side uses the DSL, pass the name that it uses in `Events(...)`, such as `@Event("onProgress")`, so both platforms send the same event.
- `() -> Void` is an event without a payload. JavaScript gets `undefined`. A DSL `sendEvent` without a body sends `{}`, so when Android stays on the DSL, give the event an empty record payload (`@Record struct EmptyEvent {}`), which sends `{}` on both platforms.
- A payload with `Any`, such as `[String: Any]`, needs `sending`: `var onInfo: (sending [String: Any]) -> Void`.
- `@Event(.inline)` runs the listeners before the call returns, when the call is on the JavaScript thread. On other threads, it schedules the event. It never blocks.
- `@Event(.blocking)` runs the listeners before the call returns, on any thread. A call from another thread waits for the JavaScript thread. It can freeze the UI or deadlock. Never call it from an `async` function. Prefer `.inline`.
- With `.inline` and `.blocking`, the listeners can call back into the module before the call returns. Send the event after the state is up to date.
- To start and stop native work with the listeners, override `didStartListening(event:)` and `didStopListening(event:)`. The `event` argument is the JavaScript name.

## Lifecycle hooks and app context

Override the hooks of `Module`:

| DSL component | API 2.0 hook |
| --- | --- |
| `OnCreate` | `didCreate()` |
| `OnDestroy` | `willDestroy()` |
| `OnStartObserving` | `didStartListening(event:)` |
| `OnStopObserving` | `didStopListening(event:)` |
| `OnAppEntersForeground` | `appWillEnterForeground()` |
| `OnAppBecomesActive` | `appDidBecomeActive()` |
| `OnAppEntersBackground` | `appDidEnterBackground()` |

```swift
public override func didCreate() {
  // Set up the module here, not in an initializer.
}
```

- `didCreate()` runs after the app context registers the module.
- The three app hooks run on the main thread.
- Other components, such as `OnAppContextDestroys`, have no hook. Keep them in a `definition()` function in the same class.
- `appContext` is a weak, optional reference. It gives other modules (`appContext?.moduleRegistry.get(moduleWithName:)`), the app directories (`appContext?.config.documentDirectory`, `appContext?.config.cacheDirectory`), and `appContext?.utilities?.currentViewController()`.

## Shared objects

```swift
@SharedObject
public final class Cache: SharedObject {
  private var values: [String: String] = [:]

  // The JavaScript constructor. A class can have one @JS init.
  @JS
  init(name: String) { ... }

  @JS
  func get(_ key: String) -> String? { values[key] }

  // Binds to the JavaScript class: MyModule.Cache.open(name).
  @JS
  static func open(_ name: String) async -> Cache { ... }

  public override func sharedObjectDidRelease() {
    // Free native resources.
  }
}

@ExpoModule("MyModule", classes: [Cache.self])
public final class MyModule: Module {}
```

```ts
const cache = new MyModule.Cache('images');
cache.get('logo');
```

- The class is a subclass of `SharedObject`, directly or not (for example `SharedRef<T>`). Make it `public`.
- The JavaScript name is the class name. Pass another one with `@SharedObject("NativeCache")`.
- A `@JS init` can throw. A failable or `async` initializer is a build error; use a `static async` function. A class without a `@JS init` cannot be created from JavaScript, but native functions can return it.
- A shared object can be an argument or a result of a `@JS` function.
- The JavaScript class of a subclass extends the JavaScript class of its nearest `@SharedObject` superclass, and inherits its `@JS` members. Give each subclass that JavaScript creates its own `@JS init`.
- A `@MainActor` function returns a promise, also when it is synchronous. Its argument and result types must be `Sendable`. `@MainActor` on the class makes each `@JS` function run on the main actor. Its `@JS init` must then be `nonisolated`.
- Shared objects can have `@Event` properties too. An event sent before the object has its JavaScript object, for example from `init`, is dropped.

### JavaScript classes without a shared object

`@JSClass` gives any class a JavaScript class, without the shared object features (no events). Export it with `@ExpoModule(classes:)`. JavaScript gets an instance only from the `@JS init`. A `@JS` function can take an instance, but cannot return one. A `SharedObject` subclass cannot use `@JSClass`.

## Records

```swift
@Record
struct Options {
  var name: String        // Required
  var count: Int = 0      // Optional, because it has a default value
  var note: String?       // Optional and nullable
}
```

- Every stored property is a field, except `static`, `private`, `fileprivate`, `lazy`, and computed properties. There is no `@Field`.
- A record is a struct, or a `final` class with no inheritance clause. Declare the conformances of a class in an extension.
- A `let` field with a default value is a build error. A `private` or `fileprivate` stored property needs a default value, unless it is an optional `var`.
- A missing required field throws `RecordPropertyRequiredException`.
- A record converts only from and to JavaScript values, not from a native dictionary.

## Unions and enums

```swift
// TypeScript: string | SourceOptions
@Union
enum Source {
  case text(String)
  case options(SourceOptions)   // a @Record
}

@JS
func load(_ source: Source) {
  switch source {
  case .text(let text): ...
  case .options(let options): ...
  }
}

// A string or number in JavaScript: "jpeg" or "png".
enum ImageFormat: String, Enumerable {
  case jpg = "jpeg"
  case png
}
```

- Each union case has exactly one associated value, and each payload type is used once.
- Decoding tries the cases in declaration order and takes the first match. Put the most specific case first (for example `Int32` before `Double`).
- `try source.as(String.self)` gets the payload without a `switch`. It throws when another case is held.

## Types

| JavaScript | Swift |
| --- | --- |
| `boolean`, `string` | `Bool`, `String` |
| `number` | `Int`, `UInt`, `Int8` to `Int32`, `UInt8` to `UInt32`, `Double`, `Float`, `CGFloat` |
| `bigint` | `Int64`, `UInt64` |
| `null`, `undefined` | an optional type |
| `Array`, `Object`, `Set` | `Array`, `Dictionary` with `String` keys, `Set` |
| `Date`, URL or path string, color | `Date`, `URL`, `UIColor`, `CGColor`, SwiftUI `Color` |
| `Uint8Array`, `ArrayBuffer`, typed arrays | `Data`, `ArrayBuffer`, `TypedArray` |
| fixed-size array or object | an unlabeled or labeled tuple, such as `(Double, Double)` or `(x: Double, y: Double)` |
| any value, converted at runtime | `Any`, `[Any]`, `[String: Any]` |
| any value, without a conversion | `borrowing JavaScriptValue` (argument) |
| `Promise` (result) | `Task` |

## Errors

```swift
final class InvalidPathException: GenericException<String> {
  override var code: String { "ERR_INVALID_PATH" }
  override var reason: String { "Invalid path: \(param)" }
}

@JS
func open(path: String) throws {
  if path.isEmpty {
    throw InvalidPathException(path)
  }
}
```

- A synchronous function throws in JavaScript. An `async` or `.withAsync` function rejects its promise, also for wrong arguments.
- An `Exception` without a `code` gets `ERR_` and the class name in upper snake case, without a trailing `Exception` or `Error`.
- Another Swift error gives a JavaScript `Error` without a `code`.

## Mixed mode

An `@ExpoModule` class can also have a `definition()` function, for DSL components that have no 2.0 form, such as `OnAppContextDestroys`. Core merges both. Do not register one JavaScript name in both places, and do not add `Name(...)`.

## Views (experimental)

Views of API 2.0 are **experimental** in the beta. Use them only when the user agrees. Otherwise, write the view with the DSL (`references/native-view.md`).

- UIKit views work.
- A SwiftUI view renders only inside a `<Host>` of `@expo/ui`.
- A view cannot size itself. Give it a size in its `style`.

```swift
@ViewProps
public struct CardProps {
  var title = "Untitled"     // A value prop needs an initial value or an optional type.
  var radius: Double = 0
  var onTap: () -> Void      // A function-typed prop is an event, with no payload or one.
}

@ExpoView<CardProps>
public final class CardView: ExpoNativeView {
  let titleLabel = UILabel()

  public func didUpdateProps(_ diff: CardProps.Diff) {
    if diff.changed(.title) {
      titleLabel.text = props.title
    }
  }

  // JavaScript calls ref.current.flip(true). It runs on the main actor and returns a promise.
  @JS
  func flip(animated: Bool) { ... }
}

@ExpoModule("MyModule", views: [CardView.self])
public final class MyModule: Module {}
```

```tsx
import { requireNativeView } from 'expo';

const NativeCardView = requireNativeView('MyModule', 'CardView');

<NativeCardView style={{ width: 200, height: 100 }} title="Hello" onTap={() => {}} />;
```

- The view name is the type name. Pass another one with `@ExpoView<CardProps>("CustomName")`.
- An event prop calls the JavaScript handler. The handler gets the payload in `event.nativeEvent`.
- `@ViewProps(extending: CardProps.self)` adds the props and events of another props struct. Read them from `props.base`.
- A SwiftUI view is a `View` struct with `@ExpoView<Props>`. The macro adds `props`, `children`, and `appContext`. For `@JS` functions or state, add a `ViewState<Props>` subclass with `@ViewState`, and use `@ExpoView<Props, State>`.
