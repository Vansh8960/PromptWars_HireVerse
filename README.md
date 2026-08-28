# HireSense — Groq setup (fixed)

This build uses Groq `openai/gpt-oss-20b` through `/api/chat`.

## Why the previous build returned 400

GPT-OSS supports JSON mode, but JSON mode needs explicit JSON instructions, and its reasoning output must not be returned as raw `<think>` content alongside JSON. The fixed proxy sets `reasoning_format: "hidden"`, uses `max_completion_tokens`, explicitly asks for one JSON object, and returns the real provider validation message when a request is rejected. Groq documents these requirements and the GPT-OSS model support. 

## Local test

1. Open PowerShell in the project folder.
2. Create `.env.local` with:

```text
GROQ_API_KEY=PASTE_YOUR_NEW_GROQ_KEY_HERE
```

3. Start the local Vercel server:

```powershell
npx vercel dev
```

4. Open `http://localhost:3000`.

Do not put the key in `index.html`, `pipeline.js`, or client-side JavaScript.

## Vercel deployment

Add `GROQ_API_KEY` under Project → Settings → Environment Variables, then redeploy.

## Important security note

The API key previously pasted into the project code/chat should be revoked and replaced. Never ship a hard-coded Groq key in the repository or browser bundle.


## Local run (Windows PowerShell)

1. Create a file named `.env.local` in the project root (same level as `index.html`).
2. Put your Groq key in it:
   `GROQ_API_KEY=your_real_key_here`
3. Run:
   `npx vercel dev`
4. Open `http://localhost:3000`.

Do not put the API key in `index.html`, `pipeline.js`, or a committed `.env` file.

### Important pipeline fix in this build

The UI now safely handles partial reviewer responses. Previously, `runPipeline()` rendered after each reviewer completed while the other reviewer slots were still undefined. The renderer then tried to read `o.confidence`, causing:
`Cannot read properties of undefined (reading 'confidence')`.

Reviewer responses are now normalized before storage/rendering, so a missing optional field cannot stop the entire pipeline.
