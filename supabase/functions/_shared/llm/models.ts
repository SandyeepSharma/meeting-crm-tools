// Model ids for each tier (PRD 10.3). Claude Code accepts the short aliases.
import type { ModelTier } from "../pipeline/types.ts";

export const MODEL_IDS: Record<ModelTier, string> = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
};

/** Pull the first JSON object out of a model's text answer. */
export function parseJsonText(text: string): unknown {
  const t = (text ?? "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return JSON.parse(fenced[1]);
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error("Model did not return JSON");
  }
}
