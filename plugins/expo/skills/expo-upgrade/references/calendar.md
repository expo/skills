# expo-calendar: `Calendar` class statics (SDK 59)

SDK 59 drops the `Expo` prefix from the four classes and moves the ten module functions to static methods. Arguments and return values are the same. The old names still work but are deprecated.

| SDK 58                          | SDK 59                                   |
| ------------------------------- | ---------------------------------------- |
| `ExpoCalendar`                  | `Calendar`                               |
| `ExpoCalendarEvent`             | `CalendarEvent`                          |
| `ExpoCalendarReminder`          | `CalendarReminder`                       |
| `ExpoCalendarAttendee`          | `CalendarAttendee`                       |
| `ExpoCalendar.get()`            | `Calendar.get()`                         |
| `ExpoCalendarEvent.get()`       | `CalendarEvent.get()`                    |
| `ExpoCalendarReminder.get()`    | `CalendarReminder.get()`                 |
| `getCalendars()`                | `Calendar.getAll()`                      |
| `createCalendar()`              | `Calendar.create()`                      |
| `getDefaultCalendarSync()`      | `Calendar.getDefaultSync()`              |
| `presentPicker()`               | `Calendar.presentPicker()`               |
| `getCalendarPermissions()`      | `Calendar.getPermissions()`              |
| `requestCalendarPermissions()`  | `Calendar.requestPermissions()`          |
| `getRemindersPermissions()`     | `Calendar.getRemindersPermissions()`     |
| `requestRemindersPermissions()` | `Calendar.requestRemindersPermissions()` |
| `getSourcesSync()`              | `Calendar.getSourcesSync()`              |
| `listEvents()`                  | `CalendarEvent.list()`                   |

`listEvents` moves to `CalendarEvent`, not `Calendar`. `presentPicker`, `getRemindersPermissions`, `requestRemindersPermissions`, and `getSourcesSync` keep their names, but they move too. Remove their named imports from `expo-calendar` and call them on `Calendar`.

Everything else stays top-level: `useCalendarPermissions`, `useRemindersPermissions`, enums (`EntityTypes`, `Frequency`, ...), types. The type of the `Calendar.create()` argument is `CalendarDetails`.

## Traps

- **Instance methods and other names.** Methods on an instance do not change: `calendar.listEvents(start, end)`, `calendar.createEvent()`, `event.getAttendees()`. The app can also define its own functions with these names. Change only the ones imported from `expo-calendar` or `expo-calendar/next`.
- **Star imports.** Replace any `import * as X from 'expo-calendar'` or `const X = require('expo-calendar')` (most often named `Calendar`) with named imports for only the symbols the file uses, for example `import { Calendar, CalendarEvent, EntityTypes } from 'expo-calendar'` or `const { Calendar, CalendarEvent, EntityTypes } = require('expo-calendar')`. Never keep the whole module and call `X.Calendar.*`. Remove the `X.` prefix from every member that is not a static in the table, including enums, types, and hooks: a leftover `Calendar.EntityTypes` or `Calendar.useCalendarPermissions` is `undefined`, and plain JavaScript reports nothing.
- **Name clashes.** `Calendar` is a common name, for example the `Calendar` component from `react-native-calendars` or the app's own component. If a named import clashes with an existing identifier, alias it: `import { Calendar as DeviceCalendar } from 'expo-calendar'`. Do not use `ExpoCalendar` as the alias: it is the deprecated class name.
- **Legacy and `/next`.** Do not change imports from `expo-calendar/legacy` or calls on them, including the legacy `Calendar` type. If the legacy import is already named `Calendar` and the file also needs the new class, alias the new one: `import { Calendar as CalendarNext } from 'expo-calendar'`. `expo-calendar/next` is an alias for `expo-calendar` and gets the same migration.
- **Legacy methods on the root.** Legacy methods imported from `expo-calendar`, such as `getCalendarsAsync`, `createEventAsync`, or `requestCalendarPermissionsAsync`, are throwing stubs since SDK 56: they pass the type check and throw at runtime. Move that import to `expo-calendar/legacy`.
- **Object keys.** The old names also appear as keys of objects, for example in a `jest.mock` factory, a manual mock, component props, or a wrapper object. Do not put the `Calendar.` prefix on a key. `Calendar.getAll: jest.fn()` is a syntax error. Change the call sites one by one, and leave the keys of the app's own objects and props as they are.
- **Jest mocks.** Nest only the ten functions under `Calendar` and `CalendarEvent` in every `jest.mock('expo-calendar', ...)` factory and manual mock (`__mocks__/expo-calendar.*`), keeping other exports top-level. Rename a mocked class key (`ExpoCalendar: { get: jest.fn() }`) to the new name and merge it into the same `Calendar` object. `Calendar` is a class, so when wrapping `jest.requireActual('expo-calendar')` do not replace it with a spread object; mock its statics with `jest.spyOn(Calendar, 'getAll')`. Update test assertions and `jest.spyOn` calls to the new names:

  ```ts
  jest.mock('expo-calendar', () => ({
    Calendar: {
      getAll: jest.fn(),
      create: jest.fn(),
      getDefaultSync: jest.fn(),
      presentPicker: jest.fn(),
      getPermissions: jest.fn(),
      requestPermissions: jest.fn(),
      getRemindersPermissions: jest.fn(),
      requestRemindersPermissions: jest.fn(),
      getSourcesSync: jest.fn(),
    },
    CalendarEvent: { list: jest.fn() },
    useCalendarPermissions: jest.fn(),
  }));
  ```

## Done when

1. No file imports, re-exports, calls, or mocks the four deprecated classes or the ten deprecated functions at the top level of `expo-calendar` (or `expo-calendar/next`), and no star import or whole-module `require` of them remains.
2. Every static call on the imported `Calendar`, `CalendarEvent`, or `CalendarReminder` (including aliased imports) is in the table.
3. Every hit of this search is a name that does not come from `expo-calendar` or `expo-calendar/next`: another package, `expo-calendar/legacy`, or a name the app defines itself:

   ```sh
   grep -rlE "expo-calendar(/next)?['\"]" --include='*.[cm][jt]s' --include='*.[jt]s' --include='*.[jt]sx' --exclude-dir=node_modules . \
     | xargs grep -nE "import \* as \w+ from ['\"]expo-calendar(/next)?['\"]|(const|let|var) +\w+ *= *require\(['\"]expo-calendar|import\(['\"]expo-calendar|ExpoCalendar|\b(getCalendars|createCalendar|getDefaultCalendarSync|getCalendarPermissions|requestCalendarPermissions)\b|(^|[^.'\"[:alnum:]_])(presentPicker|listEvents|getRemindersPermissions|requestRemindersPermissions|getSourcesSync)( *[(,}]| as |$)|\w\.(Calendar|CalendarEvent|CalendarReminder|CalendarAttendee|AlarmMethod|AttendeeRole|AttendeeStatus|AttendeeType|Availability|CalendarAccessLevel|CalendarDialogResultActions|CalendarType|DayOfTheWeek|EntityTypes|EventAccessLevel|EventStatus|Frequency|MonthOfTheYear|ReminderStatus|SourceType)\.|\w\.use(Calendar|Reminders)Permissions\b|\b[A-Z]\w*\.listEvents\b"
   ```

4. The type check and the tests pass.
