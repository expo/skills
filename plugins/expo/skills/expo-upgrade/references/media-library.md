# expo-media-library: `MediaLibrary` namespace (SDK 59)

SDK 59 adds a named export `MediaLibrary`. Only five functions move into it, with the same arguments and return values. The old names still work but are deprecated.

| SDK 58                       | SDK 59                                    |
| ---------------------------- | ----------------------------------------- |
| `getPermissionsAsync()`      | `MediaLibrary.getPermissions()`           |
| `requestPermissionsAsync()`  | `MediaLibrary.requestPermissions()`       |
| `presentPermissionsPicker()` | `MediaLibrary.presentPermissionsPicker()` |
| `addListener()`              | `MediaLibrary.addListener()`              |
| `removeAllListeners()`       | `MediaLibrary.removeAllListeners()`       |

`presentPermissionsPicker`, `addListener`, and `removeAllListeners` keep their names, but they move too. Remove their named imports from `expo-media-library` and call them on `MediaLibrary`.

Everything else stays top-level and is not in the namespace: `usePermissions`, `Asset`, `Album`, `Query`, enums, types.

## Traps

- **Star imports.** Replace any `import * as X from 'expo-media-library'` or `const X = require('expo-media-library')` (most often named `MediaLibrary`) with named imports for only the symbols the file uses, for example `import { MediaLibrary, Asset, usePermissions } from 'expo-media-library'` or `const { MediaLibrary, Asset, usePermissions } = require('expo-media-library')`. Never keep the whole module and call `X.MediaLibrary.*`. Remove the `X.` prefix from every member not in the table, including enums and types: a leftover `MediaLibrary.usePermissions` or `MediaLibrary.Asset` is `undefined`, and plain JavaScript reports nothing. If a named import clashes with an existing identifier, alias it: `import { Asset as MediaLibraryAsset } from 'expo-media-library'`.
- **Legacy and `/next`.** Do not change imports from `expo-media-library/legacy` or calls on them. If the legacy import is already named `MediaLibrary` and the file also needs the new namespace, alias the new one: `import { MediaLibrary as MediaLibraryNext } from 'expo-media-library'`. `expo-media-library/next` is an alias for `expo-media-library` and gets the same migration.
- **Legacy methods on the root.** Legacy methods imported from `expo-media-library`, such as `saveToLibraryAsync`, `createAssetAsync`, `getAssetsAsync`, or `presentPermissionsPickerAsync`, are throwing stubs since SDK 56: they pass the type check and throw at runtime. Move that import to `expo-media-library/legacy`.
- **Other packages.** Other Expo packages export functions with the same names, for example `requestPermissionsAsync` in `expo-notifications`. Change only the ones imported from `expo-media-library` or `expo-media-library/next`.
- **Object keys.** The five names also appear as keys of objects, for example in a `jest.mock` factory, a manual mock, component props, or a wrapper object. Do not put the `MediaLibrary.` prefix on a key. `MediaLibrary.presentPermissionsPicker: jest.fn()` is a syntax error. Change the call sites one by one, and leave the keys of the app's own objects and props as they are.
- **Jest mocks.** Nest only the five functions under a `MediaLibrary` key in every `jest.mock('expo-media-library', ...)` factory and manual mock (`__mocks__/expo-media-library.*`), keeping other exports top-level. When wrapping `jest.requireActual('expo-media-library')`, also spread `...actual.MediaLibrary` inside `MediaLibrary` so unmocked functions stay intact, and update test assertions and `jest.spyOn` calls to the new names:

  ```ts
  jest.mock('expo-media-library', () => ({
    MediaLibrary: {
      getPermissions: jest.fn(),
      requestPermissions: jest.fn(),
      presentPermissionsPicker: jest.fn(),
      addListener: jest.fn(),
      removeAllListeners: jest.fn(),
    },
    usePermissions: jest.fn(),
  }));
  ```

## Done when

1. No file imports, re-exports, calls, or mocks the five deprecated functions at the top level of `expo-media-library` (or `expo-media-library/next`), and no star import or whole-module `require` of them remains.
2. Every member access on the imported `MediaLibrary` namespace (including aliased imports) is one of the five functions in the table.
3. Every hit of this search is a name that does not come from `expo-media-library` or `expo-media-library/next`: another package, `expo-media-library/legacy`, or a function the app defines itself:

   ```sh
   grep -rlE "expo-media-library(/next)?['\"]" --include='*.[cm][jt]s' --include='*.[jt]s' --include='*.[jt]sx' --exclude-dir=node_modules . \
     | xargs grep -nE "import \* as \w+ from ['\"]expo-media-library(/next)?['\"]|(const|let|var) +\w+ *= *require\(['\"]expo-media-library|import\(['\"]expo-media-library|getPermissionsAsync|requestPermissionsAsync|(^|[^.'\"[:alnum:]_])(presentPermissionsPicker|addListener|removeAllListeners)( *[(,}]| as |$)|\w\.(MediaLibrary|Asset|Album|Query|AlbumType|AssetField|AssetUriVersion|MediaSubtype|MediaType|PermissionStatus)[.(]|\w\.usePermissions\b"
   ```

4. The type check and the tests pass.
