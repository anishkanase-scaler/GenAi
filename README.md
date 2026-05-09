# NotebookLM RAG — Assignment 03

A NotebookLM-style RAG app: upload a PDF or text file, and ask grounded questions about it. Answers are produced from retrieved chunks of the document only — never from the model's general knowledge — and cite page numbers inline.

- **Live demo**: _add your Vercel URL here after deploying_
- **Repo**: _this repository_

---

## Architecture

```
┌──────────────── Browser (app/page.jsx) ────────────────┐
│   Upload zone   →   Chat thread (localStorage session) │
└────────────┬───────────────────────┬────────────────────┘
             │ POST /api/upload      │ POST /api/chat
             ▼                       ▼
   ┌──────────────────┐     ┌──────────────────────────┐
   │ WebPDFLoader      │    │ Qdrant similarity search  │
   │  → splitter       │    │  (k = 4)                  │
   │  → embeddings     │    │  → gpt-4.1-mini           │
   │  → Qdrant Cloud   │    │  → grounded answer        │
   └──────────────────┘     └──────────────────────────┘
              Qdrant Cloud (one collection per upload)
```

## Tech stack

| Layer        | Choice                                                              |
| ------------ | ------------------------------------------------------------------- |
| Framework    | Next.js 15 (App Router), JavaScript                                 |
| LLM          | Google `gemini-2.5-flash` (chat) — free tier                        |
| Embeddings   | Google `gemini-embedding-001` (3072-dim) — free tier                  |
| Splitter     | LangChain `RecursiveCharacterTextSplitter`                          |
| Vector store | Qdrant Cloud (free tier)                                            |
| PDF loader   | LangChain `WebPDFLoader` (Blob-based, serverless-friendly)          |
| Hosting      | Vercel                                                              |

The chat call uses Google's **OpenAI-compatible endpoint**
(`https://generativelanguage.googleapis.com/v1beta/openai/`), so we keep the
familiar `openai` SDK and only change `baseURL` + `apiKey`. Embeddings go
through the dedicated `@langchain/google-genai` package, which is what the
LangChain Qdrant integration expects.

## RAG pipeline

```
Ingestion → Chunking → Embedding → Storage → Retrieval → Generation
```

1. **Ingestion** — `app/api/upload/route.js` accepts `multipart/form-data`. PDFs are parsed with `WebPDFLoader` (one Document per page, page numbers in `metadata.loc.pageNumber`). Plain `.txt` files become a single Document.
2. **Chunking** — `RecursiveCharacterTextSplitter` with **`chunkSize: 1000`, `chunkOverlap: 150`**. Page metadata is preserved on every chunk via `splitter.splitDocuments(docs)`.
3. **Embedding** — each chunk is embedded with `gemini-embedding-001` (3072-dim).
4. **Storage** — written to Qdrant Cloud under a fresh per-upload collection (`doc_<uuid>`), so different uploads never bleed into each other.
5. **Retrieval** — at chat time, the user query is embedded and the top-k=4 most similar chunks are pulled from Qdrant.
6. **Generation** — retrieved chunks are formatted as `[Page N]\n<text>` blocks and passed to `gemini-2.5-flash` with a strict system prompt. The model is instructed to refuse with the exact sentence `"I couldn't find that in the document."` if the answer isn't in context.

### Chunking strategy — why these numbers?

- **`chunkSize: 1000` characters (≈ 250 tokens)**: small enough that a retrieved chunk is focused on one idea, large enough to carry a full paragraph of explanation. Larger chunks dilute similarity scores; smaller chunks lose surrounding context.
- **`chunkOverlap: 150` characters (15%)**: prevents sentences from being cut at chunk boundaries, which is the single biggest source of recall loss. 15% is the commonly recommended default.
- **`RecursiveCharacterTextSplitter`** picks split points at paragraph → newline → sentence → word boundaries (in that order), so chunks rarely break mid-sentence.

### Grounding (anti-hallucination)

The system prompt enforces three rules:

1. Use only the provided context.
2. Refuse with an exact sentence if the context doesn't contain the answer.
3. Cite page numbers inline like `[p.3]`.

`temperature: 0` keeps the model deterministic and reduces drift.

---

## Local setup

### 1. Prereqs

- Node.js 18.18+
- A Google AI Studio API key (free) — <https://aistudio.google.com/apikey>
- A Qdrant Cloud account (free) — <https://cloud.qdrant.io>

### 2. Get a Qdrant Cloud cluster

1. Go to <https://cloud.qdrant.io>, sign up (GitHub login works).
2. Click **"Create Cluster"** → free tier → any region.
3. Wait ~2 minutes for provisioning. Copy the **cluster URL** (looks like `https://xxxx.aws.cloud.qdrant.io:6333`).
4. Open the **"Access"** tab → **"Create API Key"** → copy it once (you can't see it again).

### 3. Configure env

```bash
cp .env.example .env.local
# then edit .env.local with your real keys:
#   GEMINI_API_KEY=...           (from aistudio.google.com/apikey)
#   QDRANT_URL=https://...cloud.qdrant.io:6333
#   QDRANT_API_KEY=...           (from Qdrant Cloud → Access tab)
```

### 4. Install + run

```bash
npm install
npm run dev
# open http://localhost:3000
```

Upload a small PDF (≤ 4 MB), then start asking questions.

---

## Deploying to Vercel

1. Push this repo to **public** GitHub.
2. Go to <https://vercel.com> → **"Add New… → Project"** → import the repo.
3. In **Environment Variables**, add (for both Production and Preview):
   - `GEMINI_API_KEY`
   - `QDRANT_URL`
   - `QDRANT_API_KEY`
4. Click **Deploy**. Build takes ~1 minute.
5. Open the generated URL and paste it back into the top of this README.

---

## Project layout

```
GenAi-2/
├── app/
│   ├── layout.jsx              # root layout
│   ├── page.jsx                # upload + chat UI (single-page app)
│   ├── globals.css             # plain CSS (dark theme)
│   └── api/
│       ├── upload/route.js     # PDF/TXT → chunks → Qdrant
│       └── chat/route.js       # question → retrieve → grounded answer
├── lib/
│   ├── embeddings.js           # shared OpenAIEmbeddings factory
│   └── qdrantConfig.js         # { url, apiKey, collectionName } from env
├── next.config.mjs             # serverExternalPackages: ['pdf-parse']
├── .env.example                # env var template
├── .gitignore
├── package.json
└── README.md
```

---

## Known limits

- **Upload size: 4 MB.** Vercel's hobby tier caps function request bodies at 4.5 MB; this is enforced on both client and server.
- **Function timeout: 10 s on Hobby plan.** Embedding a very large PDF can exceed this. As a rule of thumb, keep PDFs under ~30 pages on Hobby. The code declares `maxDuration: 60` which only takes effect on Pro.
- **Single document per session.** Uploading a new file replaces the chat session. Each upload still gets its own Qdrant collection (`doc_<uuid>`), so old data is never mixed in.
- **Chat is stateless.** The model does not see previous turns — keeps token cost low and prevents drift, but means follow-up pronouns ("explain that more") may not always resolve. Re-state the topic if needed.

---

## Verification checklist

- [ ] Upload a small PDF → ask a question whose answer IS in the doc → answer cites page numbers.
- [ ] Ask a question whose answer is NOT in the doc → returns exactly `"I couldn't find that in the document."` (proves grounding).
- [ ] Upload a `.txt` file → still works.
- [ ] Refresh the page → chat session is restored from localStorage.
- [ ] Click "× new doc" → session clears, can upload a different file.
- [ ] Check the Qdrant Cloud dashboard → see `doc_<uuid>` collections being created per upload.

---

## License

MIT — for educational use as part of the GenAI course Assignment 03.
