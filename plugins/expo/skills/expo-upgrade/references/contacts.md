# expo-contacts: `Contacts` namespace (SDK 59)

SDK 59 adds a named export `Contacts`. Only four functions move into it, with the same arguments and return values. The old names still work but are deprecated.

| SDK 58                               | SDK 59                                        |
| ------------------------------------ | --------------------------------------------- |
| `getPermissionsAsync()`              | `Contacts.getPermissions()`                   |
| `requestPermissionsAsync()`          | `Contacts.requestPermissions()`               |
| `addContactsChangeListener()`        | `Contacts.addContactsChangeListener()`        |
| `removeAllContactsChangeListeners()` | `Contacts.removeAllContactsChangeListeners()` |

`addContactsChangeListener` and `removeAllContactsChangeListeners` keep their names, but they move too. Remove their named imports from `expo-contacts` and call them on `Contacts`.

Everything else stays top-level and is not in the namespace: `Contact`, `Group`, `Container`, `ContactAccessButton`, enums such as `ContactField`, types. `Contact` (the class) and `Contacts` (the namespace) are different exports. `Contact.getPermissions()` does not exist.

## Traps

- **Star imports.** Replace any `import * as X from 'expo-contacts'` or `const X = require('expo-contacts')` (most often named `Contacts`) with named imports of only the symbols the file uses, for example `import { Contacts, Contact, ContactField } from 'expo-contacts'` or `const { Contacts, Contact, ContactField } = require('expo-contacts')`. Never keep the whole module and call `X.Contacts.*` or `Contacts.Contacts.*`. Then remove the `X.` prefix from every member that is not in the table, including enums and types. A leftover `Contacts.Contact` or `Contacts.ContactField` is `undefined`, and plain JavaScript reports nothing.
- **Legacy and `/next`.** Do not change imports from `expo-contacts/legacy` or calls on them, even when the file names that import `Contacts`. If the legacy import is already named `Contacts` and the file also needs the new namespace, alias the new one: `import { Contacts as ContactsNext } from 'expo-contacts'`. `expo-contacts/next` is an alias of `expo-contacts` and gets the same migration.
- **Legacy methods on the root.** Legacy methods imported from `expo-contacts`, such as `getContactsAsync` or `presentFormAsync`, are throwing stubs since SDK 56: they pass the type check and throw at runtime. Move that import to `expo-contacts/legacy`.
- **Name clashes.** An app often has its own `Contacts`, for example a screen, a component, or a constants object. Alias the import on a clash: `import { Contacts as ExpoContacts } from 'expo-contacts'`.
- **Other packages.** Other Expo packages export functions with the same names, for example `requestPermissionsAsync` in `expo-notifications`. Change only the ones imported from `expo-contacts` or `expo-contacts/next`.
- **Object keys.** The four names also appear as keys of objects, for example in a `jest.mock` factory, a manual mock, component props, or a wrapper object. Do not put the `Contacts.` prefix on a key. `Contacts.getPermissions: jest.fn()` is a syntax error. Change the call sites one by one, and leave the keys of the app's own objects and props as they are.
- **Jest mocks.** Nest only the four functions under a `Contacts` key in every `jest.mock('expo-contacts', ...)` factory and in the manual mock at `__mocks__/expo-contacts.*`. Keep the other exports top-level. When the factory wraps `jest.requireActual('expo-contacts')`, spread `...actual.Contacts` inside `Contacts`. Update `jest.spyOn` calls and assertions to the new names:

  ```ts
  jest.mock('expo-contacts', () => ({
    Contacts: {
      getPermissions: jest.fn(),
      requestPermissions: jest.fn(),
      addContactsChangeListener: jest.fn(),
      removeAllContactsChangeListeners: jest.fn(),
    },
    Contact: { getAll: jest.fn() },
  }));
  ```

## Done when

1. No file imports, re-exports, calls, or mocks one of the four functions at the top level of `expo-contacts` or `expo-contacts/next`, and no star import of them remains.
2. Every member access on the imported `Contacts` namespace, also under an alias, is one of the four functions.
3. Every hit of this search is a name that does not come from `expo-contacts` or `expo-contacts/next`: another package, `expo-contacts/legacy`, or a function the app defines itself:

   ```sh
   grep -rlE "expo-contacts(/next)?['\"]" --include='*.[cm][jt]s' --include='*.[jt]s' --include='*.[jt]sx' --exclude-dir=node_modules . \
     | xargs grep -nE "import \* as \w+ from ['\"]expo-contacts(/next)?['\"]|(const|let|var) +\w+ *= *require\(['\"]expo-contacts|import\(['\"]expo-contacts|getPermissionsAsync|requestPermissionsAsync|(^|[^.'\"[:alnum:]_])(addContactsChangeListener|removeAllContactsChangeListeners)( *[(,}]| as |$)|\w\.(Contacts|Contact|ContactField|Group|Container)\."
   ```

4. The type check and the tests pass.
