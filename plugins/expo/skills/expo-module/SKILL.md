---
name: expo-module
description: Guide for creating and writing Expo native modules and views using the Expo Modules API (Swift, Kotlin, TypeScript). Covers module definition DSL, the Expo Modules API 2.0 Swift macros for iOS (@ExpoModule, @JS, @Event, @SharedObject, @Record), native views, shared objects, config plugins, lifecycle hooks, autolinking, and type system. Use when building or modifying native modules for Expo. Exclude migrations from the definition DSL to Expo Modules API 2.0 in Swift or Kotlin. Use expo-migrate-module (from the expo-experiments plugin) for those.
license: MIT
---

# Writing Expo Modules

Complete reference for building native modules and views using the Expo Modules API. Covers Swift (iOS), Kotlin (Android), and TypeScript.

## When to Use

- Creating a new Expo native module or native view
- Adding native functionality (camera, sensors, system APIs) to an Expo app
- Wrapping platform SDKs for React Native consumption
- Building config plugins that modify native project files
- Adding Android, Apple, or web support to an existing Expo module
- Editing `expo-module.config.json`, config plugins, or lifecycle hooks

To migrate an existing module from the definition DSL to Expo Modules API 2.0 (the Swift macros `@ExpoModule`, `@JS`, `@Event`, or the Kotlin annotations), use the `expo-migrate-module` skill (from the `expo-experiments` plugin) instead.

## References

Consult these resources as needed:

```
references/
  create-expo-module.md      Scaffolding and add-platform-support workflow, defaults, and quirks
  native-module.md           Module definition DSL: Name, Function, AsyncFunction, Property, Constant, Events, type system, shared objects
  modules-api-2.md           Expo Modules API 2.0 for iOS: @ExpoModule, @JS, @Event, @SharedObject, @JSClass, @Record, @Union, threads, typegen, experimental views
  native-view.md             Native view components: View, Prop, EventDispatcher, view lifecycle, ref-based functions
  lifecycle.md               Lifecycle hooks: module, iOS app/AppDelegate, Android activity/application listeners
  config-plugin.md           Config plugins: modifying Info.plist, AndroidManifest.xml, reading values in native code
  module-config.md           expo-module.config.json fields, file placement, and autolinking behavior
```

## Choose the API

The Expo Modules API has two ways to write the native side:

- **Module definition DSL**: a `definition()` function with `Name`, `Function`, `AsyncFunction`, `View`, and other components. It is stable. Use it for Android (Kotlin), and for modules that already use it. If a Kotlin module class already uses Expo Modules API 2.0 (imports from `io.github.expo.modules.v2`, and `v2 true` in the `expoModule` block of `android/build.gradle`), keep it on 2.0, because a Kotlin class can't mix the two APIs.
- **Expo Modules API 2.0**: Swift macros (`@ExpoModule`, `@JS`, `@Event`) on plain declarations. It is a **beta** in SDK 59 and later, and its API can still change. Use it for iOS (Swift) when the user asks for it or the module already uses it. On SDK 59 or later, you can suggest it for a new iOS module. Check the version with `npm ls expo` or the lockfile: it needs `expo` 59.0.0 or later.

API 2.0 also has Kotlin annotations, but this skill covers API 2.0 only for iOS. So with API 2.0 on iOS, write the Android side of a new module with the DSL. Give both platforms the same module name and the same JavaScript API, including event names and payloads. See "Expo Modules API 2.0 (iOS)" below.

## Quick Start

Prefer `create-expo-module` over manually creating native module files and directories. In practice, the best path is usually to create the scaffold first and then build on top of it. The scaffold sets up the expected layout, `expo-module.config.json`, podspec or Gradle files, TypeScript bindings, and the standalone example app flow.

If an existing Expo module only needs another platform, use `create-expo-module add-platform-support` instead of manually copying native directories.

See [references/create-expo-module.md](references/create-expo-module.md) before scaffolding or extending a module. It covers:

- local vs standalone modules
- `--platform`, `--features`, `--barrel`, `--package-manager`, and non-interactive mode
- `expo.autolinking.nativeModulesDir`
- `add-platform-support` behavior and quirks

## Recommended Workflow

1. Choose the scaffold type first:
   - **Local module** for one app
   - **Standalone module** for reuse, monorepos, or publishing
2. Determine native `expo-module` features that you will need.
   - Based on the user's instructions determine which feature scaffolding will be useful.
   - Available features: `Constant`, `Function`, `AsyncFunction`, `Event`, `View`, `ViewEvent`, `SharedObject`
3. Scaffold deliberately:
   - pass an explicit slug or path
   - choose `--platform` intentionally instead of relying on defaults
   - use `--features` to choose code samples which you will modify in the next step to match the real implementation.
4. Replace generated example code with the real implementation.
5. If you add a new platform later, prefer `add-platform-support` over manual file copying.

## Practical Scaffolding Rules

- Feature examples are **opt-in**. A newly scaffolded module may be minimal if no features were selected.
- `ViewEvent` implies `View`.
- Local modules do **not** generate an `index.ts` barrel by default. Use `--barrel` only if you want one.
- In non-interactive local scaffolding, pass the positional slug or path explicitly. `--name` changes the native class name, not the folder name.
- Local modules live in `expo.autolinking.nativeModulesDir` when configured, otherwise in `modules/`.
- Standalone modules have their own package metadata, scripts, and usually an example app. Local modules use the host app's tooling instead.

## Core File Shapes

The Swift and Kotlin DSL share the same structure. Swift is usually the clearest primary example; consult the references for feature-specific details.

## Module Structure Reference

The Swift and Kotlin DSL share the same structure. Both platforms are shown here for reference — in other reference files, Swift is shown as the primary language unless the Kotlin pattern meaningfully differs.

**Swift (iOS):**

```swift
import ExpoModulesCore

public class MyModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MyModule")

    Function("hello") { (name: String) -> String in
      return "Hello \(name)!"
    }
  }
}
```

**Kotlin (Android):**

```kotlin
package expo.modules.mymodule

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MyModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MyModule")

    Function("hello") { name: String ->
      "Hello $name!"
    }
  }
}
```

**TypeScript:**

```typescript
import { requireNativeModule } from "expo";

const MyModule = requireNativeModule("MyModule");

export function hello(name: string): string {
  return MyModule.hello(name);
}
```

### expo-module.config.json

```json
{
  "platforms": ["android", "apple"],
  "apple": {
    "modules": ["MyModule"]
  },
  "android": {
    "modules": ["expo.modules.mymodule.MyModule"]
  }
}
```

Note: iOS uses just the class name; Android uses the fully-qualified class name (package + class). See `references/module-config.md` for all fields.

## Expo Modules API 2.0 (iOS)

Read [references/modules-api-2.md](references/modules-api-2.md) before you write a 2.0 module. The short form:

```swift
import ExpoModulesCore

@Record
struct ProgressEvent {
  var percent: Double
}

@ExpoModule("MyModule")
public final class MyModule: Module {
  @JS
  func hello(name: String) -> String {
    "Hello \(name)!"
  }

  // Long work: .concurrent runs the body off the JavaScript thread.
  @JS(.concurrent)
  func downloadAsync(url: URL) async throws -> String {
    // ...
  }

  // Without a name, @Event drops the "on" prefix and sends "progress".
  // Pass the name that the Android DSL uses in Events(...), so both platforms send "onProgress".
  @Event("onProgress")
  var onProgress: (ProgressEvent) -> Void
}
```

- Scaffold with `create-expo-module`. Then remove the `modules` list from the `apple` object of `expo-module.config.json`, so autolinking finds the `@ExpoModule` class. Remove the `apple` object only when nothing else is left in it. Keep `android.modules`.
- Make the module class `public`, and do not add `Name(...)` or `definition()` for the 2.0 members.
- An `async` `@JS` function returns a promise, but it starts on the JavaScript thread. Use `@JS(.concurrent)` for long work, and `@MainActor` for main-thread work.
- After each change, run `npx --no-install expo-modules swift:check ios`. Generate the TypeScript types with `npx --no-install expo-modules typegen`.
- Views (`@ExpoView`, `@ViewProps`, `@ViewState`) are **experimental**. Use the DSL for views unless the user asks for 2.0 views.
- To migrate an existing DSL module to 2.0, use the `expo-migrate-module` skill.

## Submitting Feedback
If this skill has an error, or misleading or outdated information, tell the user and offer to report it to Expo. A report is optional, and the user decides. Do not send a report before the user agrees.
The `feedback` command of the agent CLI sends a report. Its `--help` lists the categories (`skills` with the subject "expo-module", `agent-cli` for a problem with the agent CLI, `evals` when an agent repeatedly fails at an Expo task) and the data that a report sends. Show the user the message, and tell the user that the report also carries project and environment details. If you cannot ask the user, put the command with your message in your final summary, so the user can send it. Do not include secrets or personal data.
