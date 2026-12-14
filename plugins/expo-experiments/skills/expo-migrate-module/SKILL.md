---
name: expo-migrate-module
description: Migrate an existing Expo native module from the Expo Modules API 1.0 definition DSL to 2.0 (v2) with Android/Kotlin annotations or Apple/Swift macros. Use when migrating ModuleDefinition or definition() to @ExpoModule, @JS, @Event, @Record, @ExpoSharedObject, @SharedObject, or @ExpoView while preserving the JavaScript and TypeScript contract. Excludes creating new modules and general Expo SDK upgrades.
license: MIT
---

# Migrate an Expo Module

Migrate only the requested platforms. If both implementations exist and the scope is unclear, confirm which to migrate. Treat the JS/TypeScript bindings, call sites, and tests as the contract. Keep JS wrappers and public types unchanged unless the user asks for an API change.

## Prerequisite

Use `expo` `59.0.0` (SDK 59) or newer. Check the installed version with `npm ls expo` or the lockfile. Check the example app separately if the repository has one. If either target is older, stop and tell the user to upgrade first.

Expo Modules API 2.0 is a **public beta** in SDK 59. Before a large migration, tell the user that the API can still change. Check the [overview](https://docs.expo.dev/modules/v2/overview/) and [migration guide](https://docs.expo.dev/modules/v2/migrate/from-v1/) against the installed source.

## References

Read the migration map for each requested platform before editing. Consult the examples and compatibility checks as needed.

- **Android (Kotlin)** — [Migration map, Gradle setup and verification](references/android.md) and a [worked Kotlin example](references/android-example.md).
- **Apple (Swift)** — [Migration map and mixed mode](references/migration-map.md), [worked Swift example](references/example.md), and [compatibility checks and scanners](references/compatibility.md).

## Workflow

### 1. Establish the contract

Inspect repository instructions and the worktree before editing. Locate the module classes, records, shared objects, native views, JS/TS bindings, tests, example app, Android Gradle file or Apple podspec, `expo-module.config.json`, and installed or checked-out `expo-modules-core`.

Inventory every exported item before rewriting it:

- module and shared-object JS names
- function names, arity, labels, defaults, nullability, sync/async behavior, errors, and queue/thread semantics (note which `AsyncFunction` bodies do blocking or long-running work, any `.runOnQueue(...)`, and sync/async pairs that share a body, such as `readSync` and `read`)
- property names, mutability, and constant caching behavior
- event wire names and payload shapes, including events sent with no body (1.0 `sendEvent("name")` sends `{}`)
- record field names, defaults, requiredness, and nullability
- shared-object constructors and instance/static placement (`Function` vs `StaticFunction`/`StaticAsyncFunction`)
- lifecycle hooks, app lifecycle listeners, and views (view names, props with their defaults, view events, and ref functions)

Use the TypeScript declarations and JS call sites to resolve ambiguity. Do not silently "improve" requiredness, rename an event, or change sync behavior during a syntax migration.

### 2. Verify the available 2.0 surface

Check the compiler plugin and runtime the target actually uses. Treat an export as blocked if support is missing or migration would change the JS contract. Migrate views only when requested.

- **Android** — Decide per module class. The two Kotlin `Module` base classes are different. A 2.0 class cannot keep a 1.0 `definition()`. If one member is blocked or a DSL view must stay, keep that whole class and its registration on 1.0. Other classes in the same package can migrate.
- **Apple** — Decide per member. Check each macro declaration and matching core hook. Prefer mixed mode. Keep `definition()` for remaining DSL elements and delete it only when empty and `@ExpoModule` preserves the resolved name.

A Swift DSL member that takes or returns `JavaScriptValue` does not compile since SDK 58, so it cannot stay in the DSL. Migrate it to `@JS` with a `borrowing JavaScriptValue` parameter, as described in `references/migration-map.md`.

### 3. Apply the migration

#### Android (Kotlin)

Enable `expoModule { v2 true }` in the module's `android/build.gradle`. Switch the base class and annotations to `io.github.expo.modules.v2`. Move the original JS name to `@ExpoModule` and remove only the migrated class from the Android module list in `expo-module.config.json`. The Kotlin compiler plugin discovers it. Leave `apple.modules` alone.

Audit every `AsyncFunction`. A `@JS suspend fun` starts on the JS thread. Move blocking work off that thread and keep UI work on the main thread. Check event names, payloads, and listener lifetime against the inventory.

If you cannot fix a build or behavior regression, undo only your migration of the affected class and restore its 1.0 registration. Continue with independent classes. Report what blocked the migration.

#### Apple (Swift)

Migrate one group at a time, starting with the module name, then functions, properties/constants, events, shared objects, records, and requested views.

- Preserve every existing JS-visible name explicitly when Swift naming rules or macro defaults differ.
- Keep original optional/default behavior. An optional 1.0 record field must not become required merely because 2.0 can express required fields.
- Keep same-JS-name overloads on the DSL. The plugin does not dispatch overloads, and it reports two `@JS` members with one JS name on one object as a build error.
- Preserve async threading behavior. A 1.0 `AsyncFunction` body ran off the JS thread; a 2.0 `async` `@JS` member starts on it and leaves only at the first `await`. A body that never awaits therefore blocks the JS thread, with no change to the JS signature. Audit what runs before the first `await`, and never leave blocking I/O on the JS actor. Fix with `@JS(.concurrent)`, return a `Task.detached` from a synchronous function, or restructure onto Swift Concurrency or a continuation. A plain `Task { }` in a `@JS` function that is not `nonisolated` starts on the JS thread, so it does not help. Queue-pinned functions get the same treatment; `.runOnQueue(.main)` becomes a `@MainActor` `async` function. Merge a sync/async pair that shares a body into one function with `.withAsync("name")`. See the threading section in `references/migration-map.md`.
- Migrate views only when the user asks for it. 2.0 views (`@ExpoView`, `@ViewProps`, `@ViewState`) are **experimental**: UIKit views work, a 2.0 SwiftUI view renders only inside an `@expo/ui` `<Host>`, and a 2.0 view can't size itself, so its style in JS must give the size. Otherwise keep the view on the DSL, which is a normal mixed-mode result. See the views section in `references/migration-map.md`.
- `@Event(sync:)` does not exist. Map a 1.0 `sendEvent` to a default `@Event`. Use the `.inline` or `.blocking` option only when the user asks for listeners that run before the call returns.
- Map `OnAppEntersForeground`, `OnAppBecomesActive`, and `OnAppEntersBackground` to the `appWillEnterForeground()`, `appDidBecomeActive()`, and `appDidEnterBackground()` hooks. Keep `OnAppContextDestroys` in `definition()`: 2.0 has no hook for it.
- Keep the JS payload of every event. A `() -> Void` `@Event` sends `undefined`, but a 1.0 `sendEvent("name")` without a body sent `{}`. When JS code reads that payload, give the event an empty `@Record` payload type, which encodes to `{}`, or ask the user before you change it.
- Keep the Apple configuration in `expo-module.config.json` as it is. When it has an `apple.modules` list (even an empty one), autolinking links only those classes. The entries are bare Swift class names, so renaming a class during migration detaches the module silently: it builds, then is absent at runtime. Without the list, autolinking links the `public` or `open` `@ExpoModule` classes that it finds in the package sources. It does not find a class that is still on the 1.0 DSL alone. A migrated class must stay `public` or `open` in both cases. Remove the list only when the user asks and every module class qualifies.
- Never write macro-generated symbols into the module's source. The macro emits them; hand-writing or overriding them is not part of a migration.

After each group, search for old DSL entries and call sites that should have moved. Avoid broad formatting or unrelated cleanup.

#### When a Swift equivalent is missing or a group fails

If a Swift member is blocked or a group fails to build or breaks the contract, follow these steps.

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

### 4. Verify behavior

#### Android (Kotlin)

Run the [Gradle and runtime checks](references/android.md#verify-the-migration) and the available JS/TS tests. In a rebuilt app, resolve both migrated and remaining DSL modules by their original JS names. Compare each export with the inventory from step 1. If there is no host app, report which checks remain unverified.

#### Apple (Swift)

1. Run `npx --no-install expo-modules swift:check ios` from the module package root. It reports macro errors and warnings in seconds, without a build. `references/compatibility.md` describes it.
2. Build or type-check the Apple module against the target `expo-modules-core`.
3. Run native unit tests and JS/TS tests.
4. Build and launch the example app when the repository provides one.
5. Confirm that autolinking still links every module class. With an `apple.modules` list, each entry must match a Swift class name as it now stands. Without the list, run the `scanPackages` check in `references/compatibility.md` and confirm that it reports every class as `public` or `open`. A stale entry or a missed class builds clean and fails only at runtime, so the example app must actually resolve the module, not merely compile.
6. Compare the final exported surface with the inventory from step 1. The `scanExports` check in `references/compatibility.md` lists the JS names, parameters, and sync/async shape of every migrated member. Members that stay in the DSL are not in its output.
7. Search for stale `Name`, migrated `Function`/`AsyncFunction`/`StaticFunction`/`StaticAsyncFunction`/`Property`/`Constant`/`Events`/`View`/`Prop` entries, old `sendEvent` calls and view `EventDispatcher` properties, `@Field`, and duplicate registrations. Search the source you wrote, not macro expansion output.

Expansion alone is insufficient: `swift:check` runs only the macros, so generated code with no diagnostics can still fail to link or run against a mismatched core. If dependencies changed or macro plugin flags are missing, reinstall JS dependencies as appropriate, run the repository's CocoaPods installation workflow, and restart Xcode before diagnosing plugin communication failures.

## Handoff

Describe capabilities by their public annotations or macros and observable JS behavior. Keep compiler-generated symbols and core internals out of the report. Include a missing hook only in a tracking issue where it explains the gap.

Report:

- which platforms and module classes or members moved to 2.0
- which members intentionally remain in the 1.0 DSL and why
- any compatibility-sensitive choices, especially event names, record requiredness, constants, and queues
- the commands run and any verification not completed

## Submitting Feedback
If this skill has an error, or misleading or outdated information, tell the user and offer to report it to Expo. A report is optional, and the user decides. Do not send a report before the user agrees.
The `feedback` command of the agent CLI sends a report. Its `--help` lists the categories (`skills` with the subject "expo-migrate-module", `agent-cli` for a problem with the agent CLI, `evals` when an agent repeatedly fails at an Expo task) and the data that a report sends. Show the user the message, and tell the user that the report also carries project and environment details. If you cannot ask the user, put the command with your message in your final summary, so the user can send it. Do not include secrets or personal data.
