# Housing Society Helper (Agentic RAG)

A live, full-stack **Agentic RAG** assistant built for the **Maharashtra Co-operative Housing Society Model Bye-Laws (2014)**. Ask questions about society rules—like sinking fund contributions, parking, maintenance charges, AGM quorum, or transfer fees—and get concise answers with clickable inline citations linked directly to the exact source passage.

🔗 **Live Demo:** [https://cite22.vercel.app](https://cite22.vercel.app)

---

## Credits & What I Built

This project extends the open-source [feRpicoral/cite](https://github.com/feRpicoral/cite) RAG architecture. On top of the base pipeline, I implemented and deployed the following changes:

* **Gemini Integration (`@ai-sdk/google@2`):** Switched LLM synthesis to **Google Gemini (`gemini-3.5-flash-lite`)** and pinned `@ai-sdk/google@2` to resolve AI SDK v5 (`v2` vs. `v4`) model-specification compatibility.
* **Voyage AI 429 Rate-Limit Fallback:** Added a graceful fallback during reranking so queries automatically fall back to hybrid RRF (Reciprocal Rank Fusion) search order instead of failing when free-tier Voyage AI returns HTTP `429`.
* **English Synthesis Guardrail:** Updated `src/lib/chat/synthesize.ts` to remove conflicting language instructions and guarantee consistent English replies unless the user asks in another language.
* **Production Free-Tier Deployment:** Configured and deployed the full stack across **Vercel**, **Supabase**, and **Inngest Cloud** (`/api/inngest` with 5 registered functions including `cite-audit-message`).

---

## Tech Stack

* **Frontend & API:** Next.js 16, TypeScript, Tailwind CSS
* **Database & Retrieval:** Supabase (document storage, chunking, hybrid vector + keyword search)
* **Reranking:** Voyage AI (with automatic RRF fallback on 429)
* **LLM Synthesis:** Google Gemini (`gemini-3.5-flash-lite`) via Vercel AI SDK v5
* **Background Audits:** Inngest Cloud (`cite-audit-message` verifies whether each generated claim is supported by its cited passage)
* **Hosting:** Vercel

---

## How It Works

1. **Hybrid Retrieval:** Searches stored Maharashtra Model Bye-Laws chunks using both vector similarity and keyword search combined via Reciprocal Rank Fusion (RRF).
2. **Reranking + Fallback:** Sends candidate chunks to Voyage AI for reranking; if rate-limited (`429`), gracefully falls back to RRF order.
3. **Cited Synthesis:** Streams a concise, English answer from Gemini with clickable inline `[1]`, `[2]` citations.
4. **Automated Citation Audit:** After each reply, Inngest runs `cite-audit-message` in the background to verify whether every claim is actually supported by the cited passage.

---

## Sample Verification

* **Query:** *"What is the minimum contribution to the Sinking Fund?"*
* **Retrieved Answer:** `0.25% per annum of the cost of construction of each flat` (excluding the proportionate cost of land, as certified by the architect), with inline citation `[1]`.
* **Audit Result:** `1 supported` (verified by Inngest background job).
