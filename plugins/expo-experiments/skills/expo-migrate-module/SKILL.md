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

Use the sections for the requested platforms in each reference.

- [Migration map](references/migration-map.md) covers each DSL feature in Kotlin and Swift. Read the relevant sections before editing.
- [Compatibility checks](references/compatibility.md) cover Gradle setup, Swift macros, module discovery, and build and runtime checks.
- [Worked example](references/example.md) migrates the same `Downloader` API on both platforms.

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

Use the [compatibility checks](references/compatibility.md) to verify the compiler plugin and runtime the target actually uses. Treat an export as blocked if support is missing or migration would change the JS contract. Migrate views only when requested.

- **Android** — Decide per module class. The two Kotlin `Module` base classes are different. A 2.0 class cannot keep a 1.0 `definition()`. If one member is blocked or a DSL view must stay, keep that whole class and its registration on 1.0. Other classes in the same package can migrate.
- **Apple** — Decide per member. Check each macro declaration and matching core hook. Prefer mixed mode. Keep `definition()` for remaining DSL elements and delete it only when empty and `@ExpoModule` preserves the resolved name.

Since SDK 58, a Swift DSL member that takes or returns `JavaScriptValue` cannot compile. Migrate it to `@JS` and use `borrowing JavaScriptValue` for parameters.

### 3. Apply the migration

Work through the [migration map](references/migration-map.md) one feature at a time. Preserve JS names, optional arguments, record defaults, [union order](references/migration-map.md#unions), and error behavior. Never write compiler-generated symbols into the module.

| Feature | Android (Kotlin) | Apple (Swift) |
| --- | --- | --- |
| [Module](references/migration-map.md#module-and-naming) | Enable `expoModule { v2 true }` in the module's Gradle file. Switch to `io.github.expo.modules.v2.Module` and move `Name` to `@ExpoModule`. | Keep the `Module` superclass. Move `Name` to `@ExpoModule` and remove the DSL entry, which would take precedence. |
| [Registration](references/compatibility.md#autolinked-module-discovery) | Remove only the migrated class from `android.modules` or the matching `android.projects[].modules`. The compiler plugin discovers it. | Keep `apple.modules` as it is. Preserve the Swift class name and `public` or `open` access. |
| [Functions](references/migration-map.md#functions) | Use `@JS fun` and `@JS suspend fun`. Keep sync and async exports separate. | Use `@JS` methods. Keep same-name overloads in the DSL. Use `.withAsync("name")` for a sync/async pair that shares a body. |
| [Blocking work](references/migration-map.md#async-functions) | Use `withContext(Dispatchers.IO)` for blocking I/O and `Dispatchers.Main` for UI work. | Use `@JS(.concurrent)` for blocking work and `@MainActor` for `.runOnQueue(.main)`. A plain `Task { }` can inherit the JS actor. |
| [Properties and constants](references/migration-map.md#properties-and-constants) | Use `@JS val` or `@JS var` for live values. Add `@Constant` to a getter for a cached value. | Use `@JS var` for live values and `@JS(.cached)` on a getter-only computed property for a cached value. |
| [Events](references/migration-map.md#events) | Use `@Event(name = "onProgress")` with `event<T>()` and per-event observing callbacks. | Use `@Event("onProgress")` with the default dispatch and the module's listening hooks. |
| [Records](references/migration-map.md#records) | Put `@Record` on a data class. Use the original `@Field` keys as constructor property names. | Put `@Record` on a struct or final class. Preserve defaults and optionality. |
| [Shared objects](references/migration-map.md#shared-objects) | List `@ExpoSharedObject` classes in `@ExpoModule(classes = [Cache::class])`. Static JS members can block the class migration. | List `@SharedObject` classes in `@ExpoModule(classes: [Cache.self])`. Keep static members on the JS class. |
| [Views](references/migration-map.md#views) | Keep the module on 1.0 if a view must stay on the DSL. | Keep individual DSL views in `definition()`. |

Audit each `AsyncFunction`. Both `suspend` and `async` exports can start on the JS thread. Check the work before the first suspension and preserve queue ordering. Keep the original event wire name and payload, including `{}` for a bodyless `sendEvent`. Check [lifecycle timing](references/migration-map.md#lifecycle) and listener cleanup. Explain the experimental limits before migrating a requested view.

After each group, search for old DSL entries and call sites that should have moved. Avoid broad formatting or unrelated cleanup.

#### When an equivalent is missing or a group fails

If a Kotlin class cannot migrate safely, undo only your migration of that class and restore its 1.0 registration. Continue with independent classes. Report what blocked the migration.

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

Continue with the remaining Swift groups.

### 4. Verify behavior

Run the [integration checks](references/compatibility.md#integration-verification) for each target.

- **Android** — Compile and test the library, then build the host app from the edited sources. The app build checks compiler discovery across modules.
- **Apple** — Run `npx --no-install expo-modules swift:check ios` from the module package root, then build or type-check against the target `expo-modules-core`. Verify `apple.modules` or run `scanPackages` when the list is absent. Compare `scanExports` with the inventory, accounting for members that remain in the DSL.

Run native and JS/TS tests. Launch the rebuilt example app and resolve every affected module by its original JS name, including any that stayed on 1.0. Use the [contract checklist](references/migration-map.md#contract-checklist) to compare behavior with the inventory from step 1. A successful build alone cannot prove that the app loads the module. If there is no host app, report which checks remain unverified.

Search the edited sources for stale `Name`, migrated `Function`/`AsyncFunction`/`StaticFunction`/`StaticAsyncFunction`/`Property`/`Constant`/`Events`/`View`/`Prop` entries, old `sendEvent` calls and view `EventDispatcher` properties, `@Field`, and duplicate registrations.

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
