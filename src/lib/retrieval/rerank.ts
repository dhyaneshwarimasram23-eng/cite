import "server-only";

import { optionalEnv } from "@/lib/env";

import type { RetrievedChunk } from "./types";

const ENDPOINT = "https://api.voyageai.com/v1/rerank";
const MODEL = "rerank-2.5";

/**
 * Voyage Rerank 2.5 cross-encoder over (query, chunk) pairs, run after RRF to
 * pick the final top-K. No-op (returns the input unchanged) when VOYAGE_API_KEY
 * is missing or rate-limited (429) — retrieval still works using RRF order.
 */
export async function rerank(
  query: string,
  chunks: RetrievedChunk[],
  topK: number,
): Promise<RetrievedChunk[]> {
  const apiKey = optionalEnv("VOYAGE_API_KEY");
  if (!apiKey || chunks.length === 0) return chunks.slice(0, topK);

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query,
      documents: chunks.map((c) => c.text),
      model: MODEL,
      top_k: topK,
    }),
  });
  if (res.status === 429) {
    console.warn("Voyage rerank rate-limited (429); falling back to hybrid RRF order.");
    return chunks.slice(0, topK);
  }
  if (!res.ok) {
    throw new Error(`Voyage rerank failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as { data?: { index: number; relevance_score: number }[] };
  const rows = data.data ?? [];
  return rows
    .map((r) => {
      const c = chunks[r.index];
      if (!c) return null;
      return { ...c, score: r.relevance_score };
    })
    .filter((c): c is RetrievedChunk => c !== null);
}
