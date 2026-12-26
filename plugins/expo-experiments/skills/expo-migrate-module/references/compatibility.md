# Expo Modules API 2.0 Compatibility Checks

On Apple platforms, the Expo Modules API 2.0 design and implementation evolve across three packages: the `expo-modules-macros` compiler plugin, `expo-modules-core`, and `expo-modules-jsi`. Verify the installed dependencies instead of relying on an SDK-number claim. The Kotlin API is not in these packages. See [Android capabilities](#android-capabilities).

A fourth package, `expo-modules-cli`, provides the `expo-modules` command for module authors. `expo` depends on it and exposes the command as its own bin, so every project that depends on `expo` has it. Its `swift:check` and `swift:expand` commands run the macros of the installed `expo-modules-macros` version on Swift sources, without a build. See "Inspect the generated code".

The macro and scanner checks apply to Swift. For Android, check the [capabilities](#android-capabilities), [migration hazards](#android-hazards), [classpath discovery](#android-classpath-discovery), and [app build](#android-build).

## Find the actual declarations

Locate `ExpoModulesMacros.swift` in the target repository or installed dependencies (use your search tool, or portable shell commands - do not assume `rg` is installed):

```bash
find . -name 'ExpoModulesMacros.swift' -not -path '*/node_modules/.cache/*'
```

Inspect the macros that the user's source can import, and the options that `@JS` accepts:

```bash
grep -nE 'public macro (ExpoModule|JS|Event|SharedObject|JSClass|Record|Union|ViewProps|ExpoView|ViewState)' <path-to-ExpoModulesMacros.swift>
grep -nE '^  case ' <path-to-ExpoModulesMacros.swift>
```

In SDK 59, core declares `@ExpoModule`, `@JS`, `@Event`, `@SharedObject`, `@JSClass`, `@Record`, `@Union`, `@ViewProps`, `@ExpoView`, and `@ViewState`, the `@JS` options `.concurrent`, `.withAsync`, and `.cached`, and the `@Event` options `.inline` and `.blocking`.

A declaration proves only that Swift recognizes the attribute, not that the code the macro generates will compile and run against the installed core.

## Check paired core support

The three packages can drift independently, so a successful macro expansion does not prove the generated code links or is called at runtime. The binding hooks live in `expo-modules-core`. The value conversions, including free-form `Any`, `Task`, and closure callbacks, live in `expo-modules-jsi`. Search both.

> The symbol names in this section are macro internals, for your own verification only. Never print them in the conversation, name them in your report, or write them into the migrated module's source. Report a capability by its macro (`@JS static`, `@Event(.blocking)`) and by observable JS behavior. See the reporting rule in `SKILL.md`.

**Fast pre-check.** Search core and JSI for the hooks the generated code calls, to rule out an unsupported capability before you write any Swift:

```bash
grep -rnE '_decorateModule|_decorateClass|_constructInstance|_jsName|_viewTypes|EventOptions|didCreate|appWillEnterForeground|decodeAnyDictionary|encodeAny|extension Task: JavaScriptEncodable|JavaScriptCallback|JSOptions|withAsync|UnionCaseMismatch' <expo-modules-core> <expo-modules-jsi>
```

An absent hook is strong evidence the capability is unavailable. A present one is weaker: it proves the symbol exists, not that its signature matches what the plugin generates or that core ever calls it.

**Confirm by compiling.** Write the smallest `@JS` member that uses the capability. Run `swift:check` (see "Inspect the generated code") to see the macro's own errors without a build. Then build the module target against the installed core and read the diagnostics:

- The build succeeds: the capability is supported end to end.
- The macro reports an error or warning: the plugin itself rejects the construct. The diagnostic names the supported alternative.
- Expansion succeeds but the build fails on a missing symbol or an override with nothing to override: the plugin is ahead of core. Keep the member in the 1.0 DSL.

Then exercise the member from the example app or a test, because a binding can link and still never be invoked.

## Capability gates

Treat these as independent capabilities. Confirm each by compiling a minimal member that uses it, then calling it from JS. The SDK 59 column records what SDK 59 provides at the floor in `SKILL.md`. Use it to decide where to look first, not in place of the checks.

| Capability | Macro surface | Hook to grep (internal) | SDK 59 | Confirm by |
| --- | --- | --- | --- | --- |
| Module functions/properties | `@ExpoModule`, `@JS` | `_decorateModule` and its call site | yes | calling the function and reading the property from JS |
| Module name | `@ExpoModule("Name")` | `_jsName` and the name lookup that reads it | yes, but a `Name(...)` entry wins over it | resolving the module under its expected JS name |
| Records | `@Record` | coding conformances and field decode/encode | yes, on a struct or a `final class` with no inheritance clause | round-tripping a record argument and a record return value |
| Async events | `@Event` | `EventEmitter` on modules and shared objects | yes | receiving an emitted event through the module's JS listener |
| Shared-object instances | `@SharedObject`, `@JS` | `_decorateClass(prototype:in:)`, `_constructInstance` | yes | constructing one from JS and calling an instance member |
| Shared-object static members | `@JS static` | `_decorateClass(constructor:in:)`, distinct from the `prototype:` overload | yes | calling the member on the JS class itself, not an instance |
| Shared-object subclasses | `@SharedObject` on a `SharedRef<T>` subclass or another indirect subclass | none, the compiler checks the superclass | yes | constructing one from JS and calling a member |
| Lazy properties | `@JS lazy var` | none, the macro binds a getter that stores the value | yes | reading the property twice from JS and seeing one native evaluation |
| Tuples | tuples in `@JS`, `@Record`, `@Union`, `@Event`, and closure arguments | `decodeTuple` and `encodeTuple` in JSI | yes | round-tripping an unlabeled tuple as an array and a labeled one as an object |
| Inline and blocking events | `@Event(.inline)`, `@Event(.blocking)` | `EventOptions` | yes | observing the listener run before the emit call returns |
| Task-returning functions | `@JS` returning `Task` | `JavaScriptEncodable` for `Task` in JSI (encode-only) | yes | awaiting the returned promise in JS |
| Views | `@ViewProps`, `@ExpoView`, `@ViewState` | `_viewTypes` and the macro declarations in `ExpoModulesMacros.swift` | **experimental**: UIKit views work, a SwiftUI view renders only inside an `@expo/ui` `<Host>`, and the JS style must give the size | rendering the view, updating every prop from JS, and calling each ref function |
| Module lifecycle methods | lifecycle members on the module class | `AnyModule` requirements and holder call sites | yes | observing each hook fire |
| App lifecycle methods | `appWillEnterForeground()`, `appDidBecomeActive()`, `appDidEnterBackground()` | `AnyModule` requirements | yes; `OnAppContextDestroys` has no hook | observing each hook fire when the app changes state |
| Cached constants | `@JS(.cached)` | `cached` in `JSOptions` | yes | reading the property twice from JS and seeing one native evaluation |
| Free-form `Any` | `@JS` and `@Record` with `Any`, `[Any]`, `[String: Any]` | `decodeAny…` and `encodeAny…` in JSI | yes | passing a JS object through and back |
| Closure arguments | `@JS` with a function-typed parameter | `JavaScriptCallback` in JSI | yes | calling the closure from native code and reading the JS result |
| Off-JS-thread async start | `@JS(.concurrent)` | `JSOptions` and the options-taking `@JS` overload | yes | the `@JS` declaration accepting the option |
| Promise variant of a sync function | `@JS("nameSync", .withAsync("name"))` | `withAsync` in `JSOptions` | yes | calling both JS names |
| Typed N-case unions | `@Union` | `Union` macro declaration and `UnionCaseMismatch` | yes | round-tripping each case through the JS boundary |
| Autolinked `@ExpoModule` discovery | none, it is a build-time step | `scanPackages` in `expo-modules-autolinking` | yes | the module loading without an `apple.modules` list |

If a capability cannot be confirmed, keep that item in the 1.0 DSL.

### Android capabilities

The Kotlin API is not in `node_modules`. `node_modules/expo-modules-core/android/build.gradle` pins it with `expoModulesV2Version` (`0.3.2` in SDK 59) and gets it from Maven Central as `io.github.expo:expo-modules-v2-react`. To read the declarations, open `expo-modules-v2-react-<version>-sources.jar` from `https://repo1.maven.org/maven2/io/github/expo/expo-modules-v2-react/<version>/`. The `v2` Gradle flag is in `expo-module-gradle-plugin/src/main/kotlin/expo/modules/plugin/gradle/ExpoModuleExtension.kt` of `expo-modules-core`.

Also check the [migration map](migration-map.md) for limits on signatures, constructors, lifecycle hooks, static members, and views. If a feature is missing, keep the entire Kotlin class and its registration on 1.0.

## Known migration hazards

Use this only as a warning list; installed source wins.

- Async threading changed architecturally, not just syntactically: a 2.0 `async` member starts on the JS thread and leaves it at the first suspension point, where a 1.0 `AsyncFunction` never ran there. A verbatim migration can move blocking work onto the JS thread with no signature change. `@JS(.concurrent)` restores the 1.0 behavior. In Swift 6 language mode, `.concurrent`, `.withAsync`, and a detached `Task` need the module or shared object to be `@unchecked Sendable`, which `@ExpoModule` and `@SharedObject` add. See the threading section in `references/migration-map.md`.
- Same-JS-name `@JS` overload grouping and dispatch were designed but never built. The plugin reports two `@JS` members with one JS name on one object as a build error. A shared object's static and instance members bind onto different JS objects, so they can share a name.
- `@Union` decoding is first-match in case-declaration order, so preserving a 1.0 `Either`'s type order is part of the contract. See the unions section in `references/migration-map.md`.
- Argument errors change their `code` and message. JS code or tests that compare `error.code` or a message break. Errors that the body throws keep their code but lose the 1.0 message prefix. See "Error changes" below.
- 2.0 views are experimental. A 2.0 SwiftUI view renders only inside an `@expo/ui` `<Host>`, and a 2.0 view can't size itself. When the module still has a DSL view with the same name, core does not register the 2.0 view.
- `@Event(sync:)` does not exist. The `.inline` and `.blocking` options run the listeners before the call returns, and an event with either option can reach the listeners before events sent earlier without one.
- A `@MainActor` `@JS` function on a shared object returns a promise, also when it is synchronous.
- The JS class of a `@SharedObject` subclass extends the JS class of its nearest `@SharedObject` superclass, so it inherits the superclass members. 1.0 `Class(...)` blocks had no inheritance.
- Shared-object `@JS static`/`class` members bind onto the JS class object through a `constructor:`-labeled decoration hook, separate from the `prototype:` one used for instance members. Instance support does not imply static support, so confirm a static member by calling it on the JS class.
- Async `@JS` bindings are two-phase: arguments decode synchronously before the asynchronous boundary, and return values encode on the JS thread. A 1.0 async function whose argument decoding had side effects ordered after the hop can therefore observe a different order.
- Since SDK 58, `JavaScriptValue` is a non-copyable struct, and DSL `Function`, `AsyncFunction`, `Property`, and `Field` no longer accept it in their signatures. A DSL member that takes or returns a `JavaScriptValue` no longer compiles. Migrate it to `@JS` and take the value as `borrowing JavaScriptValue`. To keep the value after the call returns, store `value.ref()` and read it back with `take()` or `withUnwrappedValue(_:)`. Write `.undefined()` and `.null()`, which are functions now.
- Core reads the `@ExpoModule` name only when the module has no `Name(...)` entry. In mixed mode a leftover `Name(...)` wins, so a mismatch between the two names is silent.
- A no-payload `@Event` (`() -> Void`) sends `undefined`. A 1.0 `sendEvent("name")` without a body sent `{}`.
- `OnAppContextDestroys` has no 2.0 hook. It stays in `definition()`. `OnAppEntersForeground`, `OnAppBecomesActive`, and `OnAppEntersBackground` map to hooks.
- The listening hooks run once per event and synchronously on the JS thread. A 1.0 module-wide `OnStartObserving` ran only for the first event with a listener, and later on a background queue. See "Listening hooks" in `references/migration-map.md`.
- 1.0 ran each `AsyncFunction` with a synchronous closure and no `.runOnQueue` on one serial queue. `.concurrent` bodies do not use it, so two calls can overlap. An `AsyncFunction` with an `async` closure never used that queue.
- A `@JS` override of `SharedObject.init()` needs `nonisolated`. The error shows only in a build, not in `swift:check`.

### Error changes

The 2.0 bindings make their own argument errors. On iOS, a wrong argument count throws `Exceptions.ArgumentsRangeMismatch` (`CommonExceptions.swift` in `expo-modules-core`). Other Swift errors reach JS as a plain `Error` (`JavaScriptError.from(_:in:)` in `expo-modules-jsi`).

| Case | 1.0 iOS | 2.0 iOS | 1.0 Android | 2.0 Android |
| --- | --- | --- | --- | --- |
| Too few arguments | `ERR_INVALID_ARGS_NUMBER` | `ERR_ARGUMENTS_RANGE_MISMATCH` | `ERR_INVALID_ARGS_NUMBER` | no code |
| Wrong argument type | `ERR_ARGUMENT_CAST` | no code, an `Error` whose message starts with `TypeError:` | `ERR_UNEXPECTED` | no code |
| `CodedException` thrown by the body | its code | its code | its code | its code |

The messages change too. In these patterns, `<f>` is the JS function name, `<M>` is the module name, `<n>` and `<m>` are argument counts, and `\n` is a line break:

- Too few arguments: 1.0 says `Calling the '<f>' function has failed\n→ Caused by: Received <m> arguments, but <n> was expected` on iOS, with `Call to function '<M>.<f>' has been rejected.` as the first line on Android. 2.0 says `'<f>' takes <n> argument(s), but received <m>` on iOS and `<f> expects <n> argument(s), but received <m>` on Android.
- Wrong argument type: 2.0 iOS says `TypeError: Value cannot be represented as <Type>`, and 2.0 Android says `Expected a number, got a string` for a string passed as a number. Neither names the argument or the record field, as the 1.0 iOS message did.
- A thrown `CodedException` loses the 1.0 first line and the `\n→ Caused by: ` before its message. Only its own message is left.
- After the first read, assignment to a migrated constant (`@JS(.cached)` on iOS, `@JS @Constant` on Android) says `Cannot assign to read-only property '<name>'`. The 1.0 `Constant` said `Cannot assign to property '<name>' which has only a getter`. A getter-only `@JS` property keeps the 1.0 message.

Search the JS sources and tests for `.code` and `.message` checks on calls into the module. Report each one in the handoff, because the migration changes what it sees.

### Android hazards

- A Kotlin class cannot keep DSL entries after it switches base classes. Confirm that siblings on 1.0 still resolve through the module list.
- A Kotlin event emitted on the JS thread invokes listeners immediately, before the emitting call returns. 1.0 always delivered later, and SDK 59 has no option to keep that. Check reentrant calls, listener cleanup, and JS code that sets state after the call. If JS depends on the 1.0 timing, keep the class on 1.0, or get the user's approval for the change.
- The event `onStartObserving` and `onStopObserving` callbacks run before `addListener` and `remove()` return. 1.0 ran them after.
- A React Native `LifecycleEventListener` that replaces `OnActivityEntersBackground` and similar components can register only lazily, so it misses app state changes before the first use of the module.
- The module context is unavailable during construction. Check initialization timing and access to scoped services.

## Macro features that affect a migration

All of them are present at the `expo` `59.0.0` floor in `SKILL.md`.

### Free-form `Any`

`Any`, `[Any]`, and `[String: Any]` are accepted as `@JS` arguments, return values, and properties, and as `@Record` fields. One optional layer (`[String: Any]?`) also works, and so do nested types built from `Any`, arrays, `String`-keyed dictionaries, and optionals (`[String: [Any]]`). They convert through dedicated free-form methods in JSI, not through `JavaScriptDecodable`/`JavaScriptEncodable`.

A 1.0 DSL member with a loosely typed dictionary can therefore keep its Swift signature. Prefer a typed `@Record` only when the user asks for an API-shape change.

### Closure arguments

A `@JS` function or initializer can take a closure parameter, such as `(Point) throws -> Size` or `(String) async throws -> Data`. JS passes a function for it. Native code can store the closure and call it from any thread.

- A closure that returns a value must be `throws`, so that an error from JS can reach the caller.
- A throwing or value-returning closure blocks the caller until JS returns. An `async` closure suspends instead and awaits the promise that the JS function returns.
- A non-throwing `Void` closure returns before JS reads its arguments, so do not change a class instance after passing it to one.
- An optional closure (`((Int) -> Void)?`) turns JS `null` and `undefined` into `nil`.
- A closure nested in another type, such as an array, is not a closure parameter.
- The closure type accepts only the `@escaping` and `@Sendable` attributes. Its parameters cannot be variadic, `inout`, closures, or free-form `Any`, and it cannot use typed throws.
- A `@JS` function cannot return a closure, and a `@JS` property cannot have a closure type.

### Parameters and names

- `inout` and `isolated` parameters are build errors, because a `@JS` argument is a fresh value decoded from JS. `borrowing`, `consuming`, and `sending` parameters are accepted.
- A backticked Swift name binds under its bare name: ``@JS func `default`()`` is `default` in JS.

### `.withAsync`

`@JS("readSync", .withAsync("read"))` binds a synchronous function under its own JS name, and binds it again under the given name as a function that returns a promise and runs the body on the concurrent thread pool. See the threading section in `references/migration-map.md`. The macro rejects it on an `async` function, a property, or an initializer, and on a function isolated to a global actor.

### Records

`@Record` types convert without an app context. A `@Record` class must be `final` and have no inheritance clause, or the build fails; declare its protocol conformances in an extension. A 1.0 `class Options: Record` therefore becomes `@Record final class Options`, or a struct.

### Static members on shared objects

`static` and `class` `@JS` members of a `@SharedObject` class bind onto the JS class itself, so JS calls them as `Cache.open(name)`. A 1.0 `StaticFunction` or `StaticAsyncFunction` migrates to one. See the static members section in `references/migration-map.md`.

### `lazy` properties and shared-object subclasses

- A `@JS lazy var` is read-only from JS. Its first read stores the value as a data property on the JS object, so later reads do not call native code. On a frozen JS object the value is not stored, and each read calls the getter. For a 1.0 `Constant`, prefer `@JS(.cached)` on a getter-only computed property, which stores the value in the same way. A `lazy var` is not safe when two threads read it for the first time at once.
- `@SharedObject` accepts a `SharedRef<T>` subclass and any other indirect `SharedObject` subclass. The compiler, not the macro, reports a class that is not a `SharedObject` subclass. Each `@SharedObject` class binds its own `@JS` members, and its JS class extends the JS class of its nearest `@SharedObject` superclass, so it also inherits the members of that class. In 1.0, a `Class(...)` block could not inherit from another.

### Tuples

A tuple can cross the boundary as a `@JS` argument, result, or property, a `@Record` property, a `@Union` or `@Event` payload, or a parameter or result of a closure argument that is not `async`.

- An unlabeled tuple such as `(Int, String)` converts to an array with one value per element. A labeled tuple such as `(x: Double, y: Double)` converts to an object with one property per label.
- A tuple must have two or more elements, all labeled or none, and each element must be convertible. Tuples nest in other tuples, optionals, arrays, and `String`-keyed dictionaries.
- A type alias of a tuple, such as `typealias Span = (start: Int, end: Int)`, resolves only when the `@ExpoModule` or `@SharedObject` class body declares it.

### Package and binary names

The package is `expo-modules-macros`, formerly `@expo/expo-modules-macros-plugin`, and the executable is `ExpoModulesMacros`, formerly `ExpoModulesMacros-tool`. `pod install` adds `-load-plugin-executable <plugin>/apple/ExpoModulesMacros#ExpoModulesMacros` to `OTHER_SWIFT_FLAGS`. Look for that flag when the compiler cannot find the macro implementation.

## Autolinked module discovery

Autolinking scans the package sources for `@ExpoModule` classes when it generates the modules provider. The rules that matter for a migration:

- When `expo-module.config.json` has an `apple.modules` list, even an empty one, autolinking uses only that list and ignores the scan.
- Without the list, it links every scanned class that is `public` or `open` and compiles for the target platform. An `internal` class gets a warning, and a lower access level opts the class out silently.
- A class inside an `#if` condition that the scanner cannot evaluate statically, such as `#if DEBUG` or `canImport(...)`, is skipped with a warning. List such a class in `apple.modules`.
- The scan skips `Tests`, `UITests`, `__tests__`, `__mocks__`, `example`, `examples`, `e2e`, `Pods`, `node_modules`, `.build`, and `.git` directories. A module class kept under one of those names needs the list.
- The scan finds only classes with the `@ExpoModule` attribute. A package that still has a module on the 1.0 DSL alone needs the list.

Run the scanners yourself as migration checks. Run this from the module package root, and pass the scanner's name, `scanPackages` or `scanExports`, as the argument:

```bash
node -e "
const path = require('path');
let dir = process.cwd();
for (const name of ['expo', 'expo-modules-core', 'expo-modules-macros']) {
  dir = path.dirname(require.resolve(name + '/package.json', { paths: [dir] }));
}
require(dir)[process.argv[1]](['ios']).then((r) => console.log(JSON.stringify(r, null, 2)));
" scanPackages
```

The script resolves `expo`, then `expo-modules-core` from it, then `expo-modules-macros` from that, which is how `expo-modules-cli` finds the macros. Only `expo` has to be a dependency of the module, so the script also works with pnpm and bun isolated installs, where `expo-modules-core` cannot be resolved from the module root.

`scanPackages` reports the detected `modules`, `sharedObjects`, `classes`, and `views`, each with its Swift `name`, `jsName`, `accessLevel`, and `platforms`, plus `warnings`. It catches an `@ExpoModule` that landed in a conditional block or on a non-public class. `scanModules` is an older name of the same scanner.

`scanExports` reports the macro-declared surface under `exports`: `modules`, `sharedObjects`, `classes`, `records`, `enums`, `unions`, and `views`. Each module lists its `functions`, `properties`, `events` (with `jsName`, `payload`, and `dispatch`), and `classes`. Compare it against the inventory from step 1. It does not report members that stay in the DSL.

### Android classpath discovery

Keep 1.0 classes, services, publication settings, `platforms`, and the Apple config intact. The Kotlin compiler plugin discovers `@ExpoModule` classes on the compile classpath when `expo` builds. In `expo-module.config.json`, remove the migrated class's fully qualified entry from `android.modules` or the matching `android.projects[].modules`. Entries can be strings or objects with a `class` field. Drop the list if empty. Never register the same JS name through both paths.

## Inspect the generated code

`expo-modules-cli` has two commands that run the macros on Swift sources without a build. Both find the `expo-modules-macros` version through the package's `expo` and `expo-modules-core`, which is the version the iOS build compiles with. Run them from the module package root:

```bash
# Only the macro errors and warnings, and a summary. The exit code is 1 when there is an error.
npx --no-install expo-modules swift:check ios

# The code that the macros generate, for a file or for one type or member.
npx --no-install expo-modules swift:expand ios/MyModule.swift
npx --no-install expo-modules swift:expand --symbol MyModule.load ios/MyModule.swift
```

`expo` declares the `expo-modules` bin itself and forwards it to `expo-modules-cli`, so every package manager links it into `node_modules/.bin`, also with pnpm and bun isolated installs. `pnpm exec expo-modules` and `bunx expo-modules` run the same command. It needs `expo` installed in the module package; when the command is missing, install the module's dependencies. `--no-install` keeps `npx` from downloading a package from npm in that case. A path is a `.swift` file or a directory. In a directory, only the files that use a macro are expanded, and test and example directories are skipped. The diagnostics use the compiler's `<file>:<line>:<column>: error: <message>` format. `--json` prints a report instead of text, and then the exit code is 0 even when there is an error.

Use `swift:check` to find a macro error fast, and `swift:expand` to see why a binding does not behave as expected. Do not copy the expansion into the module source, and do not quote it to the user: it consists of the internal symbols that the handoff rule in `SKILL.md` keeps out of reports. The macros see only syntax, so code with no diagnostics can still fail to type-check, build, or link against the installed core.

## Integration verification

Use the target project's own commands. A robust sequence is:

1. Run macro/unit tests if working inside the macros package.
2. Run `npx --no-install expo-modules swift:check ios` on the module's iOS sources.
3. Compile the migrated native module against the installed core.
4. Re-run CocoaPods installation when plugin dependencies or injection changed. An app that uses Swift Package Manager for React Native, such as an SDK 59 example app made by `create-expo-module` (`"ios": { "useCocoaPods": false }` in its app config), has no CocoaPods step. There, `pod install` stops with `This app uses Swift Package Manager for React Native (... has .spm-injected.json), so pod install would break the Xcode project`. Use the app's SwiftPM workflow instead. `scripts/spm/README.md` in the installed `expo` package describes it. It names `node <path to react-native>/scripts/setup-apple-spm.js update`, run from the app root, for added, removed, or changed flavored Expo frameworks.
5. Restart Xcode after swapping a macro plugin binary; cleaning DerivedData alone may not reload it.
6. Build the example app and execute existing JS/TS behavior tests.

Do not report a migration complete based only on `swift:check`, `swift:expand`, or textual expansion tests.

### Android build

Use the host app's Android directory and adapt the Gradle project name, variant, and available test tasks. These commands target the [example module](example.md) in a Gradle project named `:expo-downloader`.

```sh
./gradlew projects
./gradlew :expo-downloader:compileDebugKotlin :expo-downloader:testDebugUnitTest
./gradlew :app:assembleDebug
```

If the module also ships a prebuilt AAR, confirm Gradle builds the edited sources. Check `expo.autolinking.android.buildFromSource` in the app's `package.json`. A library compile alone cannot verify app-level discovery.

If a module is missing, check both the library's `v2` flag and the app's autolinking before changing any JS.

Run the native and JS/TS tests. Launch the rebuilt app and resolve every affected module by its original name. Exercise omitted arguments, error codes, property writes, repeated constant reads, event payloads, and teardown. Construct and release shared objects. For views, render the existing wrapper, update and remove props, and check events and ref methods.
