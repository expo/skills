# Name every session

Pass `--name "<description>"` on every `simulator:start`. The name appears in `simulator:list`, `simulator:get`, and on the **Simulator sessions** page on expo.dev. Without it, every row reads "Simulator session" over a random id, so nobody can tell the sessions apart. Write the name for a person who scans that list days later.

```bash
--name "Checkout flow screenshots"     # what you did
--name "Dev build — dark mode fix"     # what you were testing
--name "Login repro for issue 412"     # why it exists
```

- Take the purpose from the user's request, not from the mode or the tooling (`Mode C session`, `agent-device ios`, and `test` say nothing). If the user gives a name, use it as-is.
- Use 3–6 words, about 40 characters. The name is a single-line title in a narrow column, so text past about 50 characters is cut off. (The API accepts up to 255 characters and rejects an empty name.)
- Include a ticket or PR number when there is one.
- Use sentence case and keep identifiers in their real casing (`Dev build for expo-router v4`, `Repro for EXPO-1234`). No trailing period.
- Leave out what the table already shows: session id, platform, date, duration, and creator.
- Name each new session for its own run. Do not reuse an old name for different work.
