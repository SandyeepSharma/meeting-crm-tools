// LLM adapter for the Anthropic API (edge functions, used only when ANTHROPIC_API_KEY is set).
// Structured outputs via output_config.format, prompt caching on the system prompt,
// server-side refusal fallbacks for Sonnet and Opus.
import Anthropic from "npm:@anthropic-ai/sdk";
import type { Llm, LlmRequest } from "../pipeline/types.ts";
import { MODEL_IDS, parseJsonText } from "./models.ts";

export function anthropicLlm(apiKey: string): Llm {
  const client = new Anthropic({ apiKey, maxRetries: 3 });
  return async (req: LlmRequest) => {
    const model = MODEL_IDS[req.model];
    const params: Record<string, unknown> = {
      model,
      max_tokens: req.maxTokens ?? 16000,
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: req.prompt }],
      ...(req.schema ? { output_config: { format: { type: "json_schema", schema: req.schema } } } : {}),
    };
    if (req.model !== "haiku") {
      params.betas = ["server-side-fallback-2026-07-01"];
      params.fallbacks = "default";
    }
    // deno-lint-ignore no-explicit-any
    const stream = (client.beta.messages as any).stream(params);
    // deno-lint-ignore no-explicit-any
    const msg: any = await stream.finalMessage();
    if (msg.stop_reason === "refusal") {
      throw new Error(`Model declined (${msg.stop_details?.category ?? "refusal"})`);
    }
    if (msg.stop_reason === "max_tokens") throw new Error("Model output hit max_tokens");
    const u = msg.usage ?? {};
    req.onUsage?.({
      input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      output: u.output_tokens ?? 0,
    });
    const text = (msg.content ?? [])
      // deno-lint-ignore no-explicit-any
      .filter((b: any) => b.type === "text")
      // deno-lint-ignore no-explicit-any
      .map((b: any) => b.text)
      .join("");
    return req.schema ? parseJsonText(text) : { text };
  };
}
