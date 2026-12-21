---
name: expo-migrate-module
description: Migrate an existing Expo native module from the Expo Modules API 1.0 definition DSL to 2.0 (v2) with Apple/Swift macros or Android/Kotlin annotations. Use when migrating ModuleDefinition or definition() to @ExpoModule, @JS, @Event, @Record, @SharedObject, @ExpoSharedObject, or @ExpoView while preserving the JavaScript and TypeScript contract. Excludes creating new modules and general Expo SDK upgrades. Requires Expo SDK 59 or later.
license: MIT
---

# Migrate an Expo Module

Migrate only the requested platforms. If both implementations exist and the scope is unclear, confirm which to migrate. When the user requests both platforms, migrate Swift first, then Kotlin.

**Apple (Swift)**

Migrate the Swift side of an existing Expo module without changing its observable JS API. Treat the current JS/TypeScript surface and tests as the compatibility contract. Leave Kotlin on the 1.0 DSL unless the user explicitly expands the task.

**Android (Kotlin)**

Leave the Swift implementation and Apple registration unchanged during the Android migration. Migrate one Kotlin module class at a time. Preserve the JS/TypeScript contract and tests.

## Prerequisite

Use `expo` `59.0.0` (SDK 59) or newer. SDK 58 and older have an earlier, experimental version of the macros, without the app lifecycle hooks, the `.inline` and `.blocking` events, and views. Do not use their macros, and do not migrate on them. Before editing, check the installed version (`npm ls expo`, or the lockfile). If it is older, stop and tell the user to upgrade first.

Check the example app's own dependencies too, not only the module root. The example app is the integration surface you build and launch in step 4, so it needs the same floor.

This is a floor, not a guarantee: the API can still change, so step 2 must still verify the installed source.

Expo Modules API 2.0 is a **public beta** in SDK 59. Its docs are at https://docs.expo.dev/modules/v2/overview/, and the migration guide is at https://docs.expo.dev/modules/v2/migrate/from-v1/. The API can still change. Say this to the user before a large migration. On Apple platforms, prefer incremental mixed mode over converting a module wholesale. A Kotlin class can't mix the two APIs, so on Android migrate one whole class at a time.

## References

- Read `references/migration-map.md` before changing source. It contains the 1.0-to-2.0 mappings, semantic traps, and mixed-mode rules.
- Read `references/example.md` for a full before/after walkthrough of one module, including a blocking async function that must stay off the JS thread. Consult it when you need to see how the per-member rules compose.
- Read `references/compatibility.md` when the checked-out `expo-modules-core` version or branch is not known to support every requested macro. It explains how to verify the actual compile-time and runtime surface instead of guessing from a version number, gives the SDK 59 status of each capability, and shows how to run the module scanners and the `expo-modules-cli` checks.

For Android, use the Kotlin sections in the [migration map](references/migration-map.md#kotlin-module) and [worked example](references/example.md#kotlin-before-migration).

## Workflow

### 1. Establish the contract

Inspect repository instructions and the worktree before editing. Locate the Swift module classes, records, shared objects, native views, JS/TS bindings, tests, example app, podspec, `expo-module.config.json`, and installed or checked-out `expo-modules-core`.

For Android, locate the Kotlin module classes and the module's `android/build.gradle` or `android/build.gradle.kts`. Use the same inventory for both platforms.

Inventory every exported item before rewriting it:

- module and shared-object JS names
- function names, arity, labels, defaults, nullability, sync/async behavior, errors, and queue/thread semantics (note which `AsyncFunction` bodies do blocking or long-running work, any `.runOnQueue(...)`, and sync/async pairs that share a body, such as `readSync` and `read`)
- property names, mutability, and constant caching behavior
- event wire names and payload shapes, including events sent with no body (1.0 `sendEvent("name")` sends `{}`)
- record field names, defaults, requiredness, and nullability
- shared-object constructors and instance/static placement (`Function` vs `StaticFunction`/`StaticAsyncFunction`)
- lifecycle hooks, app lifecycle listeners, and views (view names, props with their defaults, view events, and ref functions)

Use the TypeScript declarations and JS call sites to resolve ambiguity. Do not silently "improve" requiredness, rename an event, or change sync behavior during a syntax migration.

Before you edit, build the example app and record the results of JS checks that builds and `scanExports` do not show: error `code` values for a wrong argument count and type, whether a listener runs before the emitting call returns, and module state right after `addListener` and `remove()`. Step 4 compares the migrated build with these results.

### 2. Verify the available 2.0 surface

#### Apple (Swift)

Inspect the macro declarations and matching core hooks in the dependency actually used by the target. Do not assume that all items in the 2.0 design are present because one macro compiles.

Classify each 1.0 item as:

- **Migrate:** both its macro and required core runtime support exist.
- **Keep in DSL:** 2.0 has no equivalent (such as `OnAppContextDestroys` or same-JS-name overloads), it is a view that the user did not ask to migrate, or it is an `OnCreate` whose work must run before registration. A member whose move would change the JS contract stays only when the user chooses it.
- **Blocked:** migration would alter the JS contract or requires unavailable runtime support.

A DSL member that takes or returns `JavaScriptValue` does not compile since SDK 58, so it cannot stay in the DSL. Migrate it to `@JS` with a `borrowing JavaScriptValue` parameter, as described in `references/migration-map.md`.

Prefer an incremental mixed-mode result over speculative generated code. Keep `definition()` for any remaining DSL elements; delete it only when it is empty and the resolved module name is preserved by `@ExpoModule`.

#### Android (Kotlin)

Check that the [Kotlin API supports each export](references/compatibility.md#android-capabilities). The two Kotlin APIs use different `Module` base classes. A 2.0 class cannot keep a 1.0 `definition()`. If a member is blocked or a view must stay on the DSL, keep the whole class and its registration on 1.0. Other classes in the same package can migrate.

### 3. Apply the migration

#### Apple (Swift)

Migrate one semantic group at a time: module naming, functions, properties/constants, events, shared objects, records, then views. Keep the diff narrow.

Follow these invariants:

- Preserve every existing JS-visible name explicitly when Swift naming rules or macro defaults differ.
- Keep original optional/default behavior. An optional 1.0 record field must not become required merely because 2.0 can express required fields.
- Keep same-JS-name overloads on the DSL. The plugin does not dispatch overloads, and it reports two `@JS` members with one JS name on one object as a build error.
- Preserve async threading behavior. A 1.0 `AsyncFunction` body ran off the JS thread. A 2.0 `async` `@JS` member starts on the JS thread and leaves it only at the first `await`, so a body that never awaits blocks the JS thread, with no change to the JS signature. Never leave blocking work on the JS actor: use `@JS(.concurrent)`, a `Task.detached`, or a continuation, and a `@MainActor` function for `.runOnQueue(.main)`. A plain `Task { }` in a `@JS` function that is not `nonisolated` starts on the JS thread, so it does not help. Merge a sync/async pair that shares a body with `.withAsync("name")`. 1.0 ran each `AsyncFunction` with a synchronous closure on one serial queue, so serialize `.concurrent` bodies where callers rely on order. The threading section in `references/migration-map.md` has the details, including APIs that Swift rejects in async code.
- Migrate views only when the user asks for it. 2.0 views (`@ExpoView`, `@ViewProps`, `@ViewState`) are **experimental**: UIKit views work, a 2.0 SwiftUI view renders only inside an `@expo/ui` `<Host>`, and a 2.0 view can't size itself, so its style in JS must give the size. Otherwise keep the view on the DSL, which is a normal mixed-mode result. See the views section in `references/migration-map.md`.
- `@Event(sync:)` does not exist. Map a 1.0 `sendEvent` to a default `@Event`. Use the `.inline` or `.blocking` option only when the user asks for listeners that run before the call returns.
- Map `OnAppEntersForeground`, `OnAppBecomesActive`, and `OnAppEntersBackground` to the `appWillEnterForeground()`, `appDidBecomeActive()`, and `appDidEnterBackground()` hooks. Keep `OnAppContextDestroys` in `definition()`: 2.0 has no hook for it.
- Move `OnStartObserving` and `OnStopObserving` to the `didStartListening(event:)`/`didStopListening(event:)` hooks, also a module-wide observer (one without an event name). The hooks run once per event and synchronously on the JS thread, before `addListener` returns. So when one piece of work serves more than one event, start it for the first event and stop it after the last. Do not keep an observer in `definition()`, unless JS depends on the 1.0 timing (for example, it reads state that the observer sets right after `addListener`) and the user chooses to keep it. See "Listening hooks" in `references/migration-map.md`.
- Keep the JS name of each shared-object class: a 1.0 `Class("Name", Type.self)` becomes `@SharedObject("Name")`. A `@JS` override of `init()` needs `nonisolated`, and only a build reports a missing one.
- Keep the JS payload of every event. A `() -> Void` `@Event` sends `undefined`, but a 1.0 `sendEvent("name")` without a body sent `{}`. When JS code reads that payload, give the event an empty `@Record` payload type, which encodes to `{}`, or ask the user before you change it.
- Keep the `apple` part of `expo-module.config.json` as it is. When it has an `apple.modules` list (even an empty one), autolinking links only those classes. The entries are bare Swift class names, so renaming a class during migration detaches the module silently: it builds, then is absent at runtime. Without the list, autolinking links the `public` or `open` `@ExpoModule` classes that it finds in the package sources. It does not find a class that is still on the 1.0 DSL alone. A migrated class must stay `public` or `open` in both cases. Remove the list only when the user asks and every module class qualifies.
- During the Swift migration, do not change Kotlin. Do not change JS wrappers or public `.d.ts` files unless the user requested an API change.
- Never write macro-generated symbols into the module's source. The macro emits them; hand-writing or overriding them is not part of a migration.

After each group, search for old DSL entries and call sites that should have moved. Avoid broad formatting or unrelated cleanup.

#### Android (Kotlin)

- In `android/build.gradle`, set `v2 true` (`v2 = true` in `build.gradle.kts`) in the `expoModule` block. The block comes from the `expo-module-gradle-plugin` plugin. If the module still uses the legacy `ExpoModulesCorePlugin.gradle` script, switch to the plugin first. Switch to `io.github.expo.modules.v2.Module` and move `Name` to `@ExpoModule`. Replace all DSL entries before removing `definition()`.
- Remove only the migrated class from [the Android module list](references/compatibility.md#android-classpath-discovery). The compiler plugin discovers it.
- Audit every `AsyncFunction`. A [suspending export](references/migration-map.md#kotlin-coroutines) starts on the JS thread. Move blocking I/O to `Dispatchers.IO` and UI work to `Dispatchers.Main`. 1.0 async calls ran one at a time, so [preserve their order](references/migration-map.md#kotlin-coroutines) where callers rely on it.
- Preserve JS names, argument defaults, the codes of errors that the module throws, property mutability, constant caching, event payloads, and listener lifetimes. Argument errors change their code and message, see [Error changes](references/compatibility.md#error-changes). Migrate [views](references/migration-map.md#kotlin-views) only on request. Leave JS wrappers and public types unchanged unless the user requests an API change.
- Check timing that JS can see. A 2.0 event emitted on the JS thread reaches its listeners before the call returns, and the observing callbacks run before `addListener` returns. 1.0 did both later. A React Native lifecycle listener that replaces `OnActivityEntersBackground` can register only lazily. See [Kotlin events](references/migration-map.md#kotlin-events) and [Kotlin context and lifecycle](references/migration-map.md#kotlin-context-and-lifecycle).

### When a 2.0 equivalent is missing or a group fails

#### Apple (Swift)

When step 2 classified an item as **Blocked**, or a migrated group fails to build or breaks the contract, do not force it. Stop on that group and:

1. **Ask the user how to proceed** for that item, with two options:
   - **Co-exist:** keep the item in the 1.0 `definition()` DSL alongside the migrated `@ExpoModule` (mixed mode) and continue with the other groups.
   - **Revert:** back out the group's edits, leaving it untouched on 1.0, and move on.

   Default to co-existence when mixed mode is verified safe, since it preserves the most progress. Revert when the half-applied change left the module in a non-building state and cannot be salvaged incrementally.

2. **Open a tracking issue on `expo/expo`** noting the functionality that 2.0 does not yet cover, so the gap is recorded rather than silently worked around. Use `gh issue create --repo expo/expo` and confirm with the user before posting (per repo conventions, do not post outward-facing comments without approval). Include:
   - the 1.0 member and its JS contract
   - the specific macro or core hook that is missing (cite the evidence gap from `references/compatibility.md`)
   - the installed `expo` version, or the `expo-modules-core` branch when the module builds against a checkout

   Reference the issue in the handoff so the remaining DSL entry is traceable to a known limitation.

Keep going with the groups that do migrate cleanly; one blocked member does not block the rest.

#### Android (Kotlin)

If a class cannot migrate safely, undo only your migration of that class and restore its 1.0 registration. A Kotlin class has no mixed mode, so keeping the whole class on 1.0 is the only fallback. Continue with independent classes. When a missing 2.0 feature blocks the class, offer a tracking issue on `expo/expo` as in the Apple steps above, and confirm with the user before posting. Report what blocked the migration.

### 4. Verify behavior

#### Apple (Swift)

Run the narrowest available checks first, then the real integration surface:

1. Run `npx --no-install expo-modules swift:check ios` from the module package root. It reports macro errors and warnings in seconds, without a build. `references/compatibility.md` describes it.
2. Build or type-check the Apple module against the target `expo-modules-core`.
3. Run native unit tests and JS/TS tests.
4. Build and launch the example app when the repository provides one.
5. Confirm that autolinking still links every module class. With an `apple.modules` list, each entry must match a Swift class name as it now stands. Without the list, run the `scanPackages` check in `references/compatibility.md` and confirm that it reports every class as `public` or `open`. A stale entry or a missed class builds clean and fails only at runtime, so the example app must actually resolve the module, not merely compile.
6. Compare the final exported surface with the inventory from step 1. The `scanExports` check in `references/compatibility.md` lists the JS names, parameters, and sync/async shape of every migrated member. Members that stay in the DSL are not in its output.
7. Search for stale `Name`, migrated `Function`/`AsyncFunction`/`StaticFunction`/`StaticAsyncFunction`/`Property`/`Constant`/`Events`/`View`/`Prop` entries, old `sendEvent` calls and view `EventDispatcher` properties, `@Field`, and duplicate registrations. Search the source you wrote, not macro expansion output.
8. Run the JS checks that you recorded before the edits (see "Establish the contract") against the migrated build, and compare the results. `references/compatibility.md` lists the expected error changes.

Expansion alone is insufficient: `swift:check` runs only the macros, so generated code with no diagnostics can still fail to link or run against a mismatched core. If dependencies changed or macro plugin flags are missing, reinstall JS dependencies as appropriate, run the repository's CocoaPods installation workflow (or, in an app that uses Swift Package Manager for React Native, its SwiftPM workflow, because `pod install` refuses to run there; see step 4 of "Integration verification" in `references/compatibility.md`), and restart Xcode before diagnosing plugin communication failures.

#### Android (Kotlin)

Run the [Gradle and runtime checks](references/compatibility.md#android-build) and the available JS/TS tests. Resolve both migrated and remaining DSL modules by their original names in the rebuilt app. Compare every export with the inventory from step 1. Run the JS checks that you recorded before the edits against the migrated build, and compare the results. On Android, listeners and observing callbacks run before the JS call returns. Check for duplicate registrations and stale DSL entries. If no host app is available, report which checks remain unverified.

## Handoff

Never print macro-generated or core-internal symbol names to the user. `references/compatibility.md` cites them so you can grep for them, and the `swift:expand` output is full of them, but they are implementation details that change between plugin revisions, and they are noise in a report. Name a capability by its macro (`@JS static`, `@Event(.blocking)`) and by observable JS behavior. Say "the installed core does not support this event option yet", not the name of the missing method. The exception is a tracking issue on `expo/expo`, where the specific missing hook is the point.

For Android, identify each migrated or blocked class by name and describe its public annotations and JS behavior. Omit compiler-generated symbols.

Report:

- which members moved to 2.0
- which members intentionally remain in the 1.0 DSL and why
- any compatibility-sensitive choices, especially event names, record requiredness, constants, and queues
- error codes and messages that changed, and the JS code or tests that read them
- the commands run and any verification not completed

## Submitting Feedback
If this skill has an error, or misleading or outdated information, tell the user and offer to report it to Expo. A report is optional, and the user decides. Do not send a report before the user agrees.
The `feedback` command of the agent CLI sends a report. Its `--help` lists the categories (`skills` with the subject "expo-migrate-module", `agent-cli` for a problem with the agent CLI, `evals` when an agent repeatedly fails at an Expo task) and the data that a report sends. Show the user the message, and tell the user that the report also carries project and environment details. If you cannot ask the user, put the command with your message in your final summary, so the user can send it. Do not include secrets or personal data.
