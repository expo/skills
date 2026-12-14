# Migrate one Android class in a package

`CacheStatsModule` and `CleanerModule` share a Gradle project. Migrate only `CacheStatsModule`. JS reads `CacheStats.directory` and calls `await CacheStats.countAsync({})`. The promise resolves to a number and `onCount` sends `{ count }`. Hidden files are excluded unless JS passes `{ includeHidden: true }`.

## Before

```kotlin
package expo.modules.cache

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class CountOptions : Record {
  @Field("includeHidden")
  val hidden: Boolean = false
}

class CacheStatsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CacheStats")
    Events("onCount")

    Constant("directory") { appContext.cacheDirectory.path }

    AsyncFunction("countAsync") { options: CountOptions ->
      val count = appContext.cacheDirectory.listFiles()?.count {
        options.hidden || !it.isHidden
      } ?: 0
      sendEvent("onCount", mapOf("count" to count))
      count
    }
  }
}
```

## After

Enable `v2 true` in the existing `expoModule` block in `android/build.gradle`. In `expo-module.config.json`, change only the Android module list.

```diff
 "android": {
   "modules": [
-    "expo.modules.cache.CacheStatsModule",
     "expo.modules.cache.CleanerModule"
   ]
 }
```

```kotlin
package expo.modules.cache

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
data class CountOptions(val includeHidden: Boolean = false)

@Record
data class CountEvent(val count: Int)

@ExpoModule("CacheStats")
class CacheStatsModule : Module() {
  @JS
  @Constant
  val directory: String
    get() = legacyAppContext.cacheDirectory.path

  @Event(name = "onCount")
  private val onCount = event<CountEvent>()

  @JS
  suspend fun countAsync(options: CountOptions): Int = withContext(Dispatchers.IO) {
    val count = legacyAppContext.cacheDirectory.listFiles()?.count {
      options.includeHidden || !it.isHidden
    } ?: 0
    onCount(CountEvent(count))
    count
  }
}
```

- The constructor property takes the old `@Field` key, `includeHidden`. The default keeps `{}` valid.
- The getter reads the context after registration. `legacyAppContext` preserves Expo's scoped cache directory. `@Constant` caches the path on the first JS read.
- The explicit event name preserves `onCount`. With a bare `@Event`, listeners would have to subscribe to `count`.
- `withContext` moves the directory scan off the JS thread. The function still returns a promise.

Rebuild the example app. Resolve `CacheStats` and the existing cleaner by their original names. Subscribe to `onCount`, call `countAsync({})` and `countAsync({ includeHidden: true })`, and check that each payload's `count` matches the result. Remove the listener and check that the next call no longer invokes it.
