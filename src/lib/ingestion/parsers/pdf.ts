import { optionalEnv } from "@/lib/env";
import type { DocumentLocation } from "@/lib/ingestion/location";

import type {
  DocumentParser,
  NormalizedDocument,
  NormalizedPart,
  ParseOptions,
  TextSegment,
} from "./types";

const API_BASE = "https://api.cloud.llamaindex.ai/api/v2/parse";
const POLL_INTERVAL_MS = 2_000;
const MAX_POLL_ATTEMPTS = 300; // 10 minutes

/**
 * LlamaParse v2-backed PDF parser. Requires LLAMA_CLOUD_API_KEY.
 *
 * Uses direct REST calls because the official Node SDKs ship ESM-incompatible
 * directory imports that break the Next.js bundler.
 *
 * Each page's `items` (paragraphs, headings, tables, lists with bounding
 * boxes) becomes one TextSegment, preserving the citation→region mapping.
 */
export class PdfParser implements DocumentParser {
  canParse(mime: string, filename: string): boolean {
    return mime === "application/pdf" || filename.toLowerCase().endsWith(".pdf");
  }

  async parse(buffer: Buffer, opts: ParseOptions): Promise<NormalizedDocument> {
    const apiKey = optionalEnv("LLAMA_CLOUD_API_KEY");
    if (!apiKey) {
      throw new Error(
        "LLAMA_CLOUD_API_KEY is not set; configure it in .env.local before ingesting PDFs.",
      );
    }

    const jobId = await uploadJob(apiKey, buffer, opts.filename, opts.mimeType);
    const result = await waitForAndFetchResult(apiKey, jobId);

    const pages = result.items?.pages ?? result.pages ?? [];

    const parts: NormalizedPart[] = pages.map((page, index) => {
      const items = page.items ?? [];
      const segments: TextSegment[] = [];
      let cursor = 0;
      const bodyParts: string[] = [];

      for (const item of items) {
        const text = (item.md ?? item.value ?? "").trim();
        if (!text) continue;
        const bbox = pickBbox(item);
        const charStart = cursor;
        const charEnd = cursor + text.length;
        const location: DocumentLocation = {
          kind: "pdf",
          page: index,
          charStart,
          charEnd,
          bbox,
        };
        segments.push({ text, location });
        bodyParts.push(text);
        cursor = charEnd + 1;
      }

      return {
        index,
        body: bodyParts.join("\n"),
        metadata: {
          kind: "pdf",
          pageNumber: index + 1,
          width: Number(page.width ?? 0),
          height: Number(page.height ?? 0),
          rotation: Number(page.rotation ?? 0),
        },
        segments,
      };
    });

    return { format: "PDF", pageCount: parts.length, parts };
  }
}

async function uploadJob(
  apiKey: string,
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
  form.append(
    "configuration",
    JSON.stringify({
      tier: "agentic",
      version: "latest",
    }),
  );

  const res = await fetch(`${API_BASE}/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`LlamaParse upload failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as { id: string };
  return data.id;
}

async function waitForAndFetchResult(apiKey: string, jobId: string): Promise<V2ParseResult> {
  for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
    const res = await fetch(`${API_BASE}/${jobId}?expand=items`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) {
      throw new Error(`LlamaParse status check failed (${res.status}): ${await res.text()}`);
    }
    const body = (await res.json()) as V2ParseResult;
    const status = body.job?.status ?? body.status;

    if (status === "COMPLETED" || status === "SUCCESS") return body;
    if (status === "FAILED" || status === "ERROR" || status === "CANCELLED") {
      const detail = body.job?.error_message ?? body.error_message ?? "no detail";
      throw new Error(`LlamaParse job ${status}: ${detail}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error("LlamaParse job timed out");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface V2ParseResult {
  status?: string;
  error_message?: string;
  job?: {
    status: string;
    error_message?: string;
  };
  items?: {
    pages?: PageRaw[];
  };
  pages?: PageRaw[];
}

interface PageRaw {
  items?: PageItem[];
  width?: number;
  height?: number;
  rotation?: number;
}

interface PageItem {
  md?: string;
  value?: string;
  bBox?: { x: number; y: number; w: number; h: number };
  bbox?:
    | [number, number, number, number]
    | { x0: number; y0: number; x1: number; y1: number }
    | Array<{ x: number; y: number; w: number; h: number }>;
}

function pickBbox(item: PageItem): [number, number, number, number] {
  if (Array.isArray(item.bbox) && item.bbox.length > 0) {
    if (typeof item.bbox[0] === "number" && item.bbox.length === 4) {
      return item.bbox as [number, number, number, number];
    }
    const first = item.bbox[0] as { x?: number; y?: number; w?: number; h?: number };
    if (first && typeof first === "object" && "x" in first && "y" in first) {
      const x = first.x ?? 0;
      const y = first.y ?? 0;
      const w = first.w ?? 0;
      const h = first.h ?? 0;
      return [x, y, x + w, y + h];
    }
  }
  if (item.bbox && typeof item.bbox === "object" && "x0" in item.bbox) {
    return [item.bbox.x0, item.bbox.y0, item.bbox.x1, item.bbox.y1];
  }
  if (item.bBox) {
    const { x, y, w, h } = item.bBox;
    return [x, y, x + w, y + h];
  }
  return [0, 0, 0, 0];
}
