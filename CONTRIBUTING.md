# Contributing to HireSense

## Development principles

- Keep browser code dependency-light and progressively rendered.
- Keep API credentials server-side; never hard-code secrets in source files.
- Prefer small, named helper functions over repeated inline logic.
- Validate and normalize model output before rendering it.
- Escape untrusted text before inserting it with `innerHTML`.
- Keep prompt construction deterministic so it remains easy to test.
- Add or update tests whenever a pure pipeline utility changes.

## Before committing

Run:

```powershell
npm run check
npm run format:check
```

If formatting fails, run:

```powershell
npm run format
```

## File responsibilities

| File | Responsibility |
| --- | --- |
| `index.html` | UI, styling, routing, rendering, sample scenarios |
| `pipeline.js` | Pure parsing, normalization, and prompt helpers |
| `api/chat.js` | Server-side Groq proxy and request safety |
| `pipeline.test.js` | Unit tests for pure pipeline behavior |
| `.env.local` | Local secret storage; never commit this file |
