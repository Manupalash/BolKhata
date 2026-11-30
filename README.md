# BolKhaata

**Say one sentence in Telugu, Hindi or English, and your sales, stock and customer credit update together.** A voice-first ledger (installable PWA) for small Indian traders.

> *“Ramesh ko 20 piece Kanchi silk, 1200 rate, aadha udhaar… nahi, 15 piece.”*
> → Sale to Ramesh: 15 × ₹1,200 = **₹18,000**, ₹9,000 paid, **₹9,000 pending**, with the correction ~~20~~ → 15 shown before you confirm.

## Run it

```bash
docker compose up --build
```

Open <http://localhost:3000>. No `.env` file and no API key are needed.

On the first screen, tap **Srinivas** (owner) or **Ravi** (staff). There is no PIN or password, so anyone who can open the app can act as the owner. Run it only on a trusted device or network.

The database lives in `./data/bolkhaata.db`. On first start the app migrates it and loads a demo shop (6 customers, 12 products, a week of entries). To reset the demo, stop the app, delete `./data/bolkhaata.db*` and start again. "Today" figures are dated from the day the database was first seeded.

### What works without keys

| Feature | No keys |
| --- | --- |
| Login, dashboards, customer ledgers, stock, history, undo/redo, summary, WhatsApp links | ✅ |
| Manual entry (same confirm screen and same transaction code as voice) | ✅ |
| Read-back with the browser's voice | ✅ |
| Voice and typed-sentence parsing | ❌ A banner says **“AI key not set: voice parsing disabled”** |

To enable voice, copy `.env.example` to `.env`, set the keys and run `docker compose up --build` again. With Groq, put the same key in both `LLM_API_KEY` and `STT_API_KEY`.

## Environment variables

All are optional. Empty values count as unset.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Server port (Compose fixes it at 3000) |
| `DB_PATH` | `./data/bolkhaata.db` | SQLite file (`/app/data/bolkhaata.db` in Docker) |
| `LLM_BASE_URL` | `https://api.groq.com/openai/v1` | Any OpenAI-compatible chat API |
| `LLM_API_KEY` | empty | Enables sentence parsing |
| `LLM_MODEL` | `llama-3.3-70b-versatile` | Model name |
| `STT_PROVIDER` | `groq` | `groq`, `sarvam` or `browser` |
| `STT_BASE_URL` | `https://api.groq.com/openai/v1` | Used by the `groq` provider |
| `STT_API_KEY` | empty | Used by the `groq` provider |
| `STT_MODEL` | `whisper-large-v3` | Used by the `groq` provider |
| `SARVAM_API_KEY` | empty | For Sarvam speech-to-text and text-to-speech |
| `TTS_PROVIDER` | `browser` | `browser` or `sarvam` |
| `FUZZY_MATCH_THRESHOLD` | `0.75` | Names scoring lower are treated as new |

## Switching AI providers

*“What happens if a service gets costly or stops working?”* Change environment variables and restart. No code changes. Each provider sits behind a small interface (`LlmClient`, `SttProvider`, `TtsProvider`).

**Parser (LLM).** Any OpenAI-compatible endpoint, with no provider-specific code:

```env
# Groq (default)
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_MODEL=llama-3.3-70b-versatile
# OpenRouter
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=meta-llama/llama-3.3-70b-instruct
# OpenAI
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
# Ollama on the host machine (any non-empty key turns the parser on)
LLM_BASE_URL=http://host.docker.internal:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=llama3.1
```

Use one block at a time, with that provider's `LLM_API_KEY`. On Linux, Ollama also needs `extra_hosts: ["host.docker.internal:host-gateway"]` in the Compose service. Each provider call times out after 10 s, which a slow local model may exceed.

**Speech-to-text.** `STT_PROVIDER=groq` (any OpenAI-compatible `/audio/transcriptions`), `sarvam` (suited to Telugu/Hindi code-mixing) or `browser` (Web Speech API, with a हिन्दी / తెలుగు / English toggle). If the chosen provider has no key, the app uses the browser. If the browser has no speech support, a text box appears.

**Text-to-speech.** `TTS_PROVIDER=browser` or `sarvam`. If Sarvam fails, the browser voice takes over. The text is always on screen.

## How it works

```
mic → /api/stt → /api/parse (LLM → strict JSON → Zod) → server matching + arithmetic
    → read-back card → "haan" or tap → POST /api/entries (one SQLite transaction) → WhatsApp
```

- **The LLM only proposes.** The server fills default rates, recomputes `total = Σ qty × rate`, derives `pending = total − paid`, and warns if a spoken total disagrees. Invalid JSON gets one retry with the error, then a pre-filled manual form.
- **Names are never invented.** Matching uses names and nicknames (Jaro-Winkler blended with edit distance). Close scores prompt “Ramesh Kumar ya Ramesh Reddy?”. Unknown names prompt “Add karun?” and a form.
- **One entry, one transaction.** New customer or product, entry, items, stock and balance all commit or none do. A per-confirmation idempotency key stops double records. A sale that would make stock negative is rejected unless you tap *Record anyway*.
- **Append-only history.** Undo adds a mirror-image reversal, redo adds a new entry, and edit does undo plus a new entry atomically. SQLite triggers reject changes to saved amounts and any deletion.
- **Money** is integer paise. “Today” means India time, whatever the server's time zone.
- **Spoken queries** are answered from SQL, never from the model's memory.
- **Return rule:** a return reduces what the customer owes by its value minus any cash refunded. “Payments received” counts credit repayments; cash taken during a sale is shown separately on the summary.
- **Access:** people pick their name to sign in (no PIN), so owner and staff limits prevent mistakes but are not security. Staff see their own history and can undo only their own entries from today. AI keys stay on the server.

## Development and tests

Needs Node 22 or newer.

```bash
npm ci
npm run dev:server   # API on :3001
npm run dev:web      # UI on :5173, proxies /api
npm run typecheck
npm test             # ledger, matching, parser contract and API tests (no keys needed)
LLM_API_KEY=your_key npm run test:parser   # also runs tests/utterances.json against your model
```

`tests/utterances.json` holds 18 sentences with their expected JSON. The prompt's few-shot examples deliberately use different sentences, so the live run is not just testing memorised answers.

**Mic note:** browsers allow the microphone only on `https://` or `http://localhost`. Any hosted link must use HTTPS. Because there is no PIN, any hosted link must also be protected by a login at the reverse proxy.

## Demo script (3 minutes)

Steps 3–5 need `LLM_API_KEY` (and `STT_API_KEY`, or a browser with speech recognition such as Chrome). Start from a fresh database.

| Time | Do | Show |
| --- | --- | --- |
| 0:00 | `docker compose up --build`, open <http://localhost:3000>, tap **Srinivas** | One command, staff picker |
| 0:20 | Point at Home | Today's sales, credit and payments from seed data |
| 0:35 | Say *“Ramesh ko 20 piece Kanchi silk, 1200 rate, aadha udhaar… nahi, 15 piece.”* | It asks “Ramesh Kumar ya Ramesh Reddy?” → say or tap **Ramesh Kumar** |
| 1:00 | Listen to the read-back, then say **“haan”** | ~~20~~ → 15, ₹18,000 / ₹9,000 / ₹9,000. Stock 40 → 25, balance → ₹24,500, History updated |
| 1:20 | Tap **Send on WhatsApp** | Pre-written message in the customer's language |
| 1:35 | Say *“Suresh ko 3 bedsheet”* → “haan” → fill the small form → confirm | “Suresh naya customer hai. Add karun?” Customer and entry are created together |
| 2:05 | Ask *“Ramesh Kumar ka kitna baaki hai?”* | Spoken and on-screen answer. (Asking just “Ramesh” prompts the which-Ramesh question first) |
| 2:20 | History → **Undo** the Suresh sale | Stock and balance revert; the reversal is linked and the original struck through |
| 2:40 | Open **Stock**, then **Summary** | Low-stock items pinned in red; totals, top customers, staff filter |

## Roadmap

Voice-based speaker identification is out of scope for this build. Each entry already stores `staff_id`, so a voice-ID provider could set it later.

## Layout

```
server/src   Hono API, SQLite (better-sqlite3 + Drizzle), ledger, matching, providers, prompt
web/src      React + Vite + Tailwind PWA
shared       API types, money helpers, spoken-reply classifier
tests        Vitest suites and parser fixtures
```

MIT licensed.
