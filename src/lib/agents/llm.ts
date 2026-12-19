import { GoogleGenAI } from "@google/genai";
import { toJSONSchema, type z, type ZodType } from "zod";

import { requireEnv } from "@/lib/env";

let _client: GoogleGenAI | null = null;
function client(): GoogleGenAI {
  _client ??= new GoogleGenAI({ apiKey: requireEnv("GEMINI_API_KEY") });
  return _client;
}

export const HAIKU_MODEL = "gemini-3.5-flash-lite";
export const SONNET_MODEL = "gemini-3.5-flash-lite";

export async function structuredCall<S extends ZodType>(opts: {
  model: string;
  system: string;
  user: string;
  schema: S;
  toolName: string;
  toolDescription: string;
  maxTokens?: number;
}): Promise<z.infer<S>> {
  const inputSchema = toJSONSchema(opts.schema, { target: "draft-7" });
  const response = await client().models.generateContent({
    model: opts.model,
    contents: opts.user,
    config: {
      systemInstruction: opts.system,
      responseMimeType: "application/json",
      responseJsonSchema: inputSchema,
      maxOutputTokens: opts.maxTokens ?? 1024,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error("Gemini did not return any text");
  }
  return opts.schema.parse(JSON.parse(text));
}
