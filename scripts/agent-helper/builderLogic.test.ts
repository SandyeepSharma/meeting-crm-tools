import { describe, expect, it } from "vitest";
import {
  ALLOWED_TOOLS,
  DISALLOWED_TOOLS,
  buildClaudeArgs,
  isJobId,
  newJobId,
  normalizeModel,
  parseNumstat,
  parseStreamLine,
  protectedTouched,
  safeEnv,
  summarizeDiff,
} from "./builderLogic.ts";

describe("builder logic", () => {
  it("never allows network or push tools", () => {
    expect(ALLOWED_TOOLS.join(" ")).not.toMatch(/WebFetch|curl|push|mcp/);
    expect(DISALLOWED_TOOLS).toContain("WebFetch");
    expect(DISALLOWED_TOOLS).toContain("mcp__*");
    expect(DISALLOWED_TOOLS).toContain("Bash(git push:*)");
  });
  it("builds restricted claude args", () => {
    const a = buildClaudeArgs("opus");
    expect(a[a.indexOf("--model") + 1]).toBe("opus");
    expect(a).toContain("--strict-mcp-config");
    expect(a[a.indexOf("--setting-sources") + 1]).toBe("");
    expect(normalizeModel("gpt")).toBe("sonnet");
  });
  it("strips secrets from the env", () => {
    const e = safeEnv({ PATH: "/bin", HOME: "/h", SUPABASE_SECRET_KEY: "x", AGENT_HELPER_TOKEN: "y", ANTHROPIC_API_KEY: "z", FOO: "1" });
    expect(Object.keys(e).sort()).toEqual(["CLAUDE_CODE_ENTRYPOINT", "HOME", "PATH"]);
  });
  it("makes valid job ids", () => {
    expect(isJobId(newJobId())).toBe(true);
    expect(isJobId("../etc")).toBe(false);
  });
  it("parses stream events", () => {
    const tool = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/a/b/c/d.tsx" } }] } });
    expect(parseStreamLine(tool).events[0].text).toBe("Editing b/c/d.tsx");
    const text = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Done " + String.fromCharCode(0x2014) + " ok" }] } });
    expect(parseStreamLine(text).events[0].text).toBe("Done, ok");
    const res = JSON.stringify({ type: "result", subtype: "success", result: "All good", total_cost_usd: 0.1 });
    expect(parseStreamLine(res)).toMatchObject({ final: "All good", costUsd: 0.1 });
    const bad = JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, result: "boom" });
    expect(parseStreamLine(bad).events[0].kind).toBe("error");
    expect(parseStreamLine("not json").events).toEqual([]);
  });
  it("parses numstat and protects secrets", () => {
    const files = parseNumstat("3\t1\tsrc/a.ts\n-\t-\tlogo.png\n1\t0\t.env.development\n");
    expect(summarizeDiff(files)).toEqual({ files: 3, added: 4, removed: 1 });
    expect(files[1].binary).toBe(true);
    expect(protectedTouched(files)).toEqual([".env.development"]);
  });
});
