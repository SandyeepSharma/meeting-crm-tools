import { describe, expect, it } from "vitest";
import { transcriptFile } from "../../src/components/atomic-crm/wispr/private/privateUtils";

describe("private transcript download", () => {
  const s = { title: "Counselling session 1", started_at: "2026-12-03T10:00:00Z", duration_min: 52, participants: ["Rahul", "Therapist"], transcript_text: "[00:00:05] Rahul: hello\r\n[00:00:09] Therapist: how are you" };
  it("keeps the full transcript in txt", () => {
    const f = transcriptFile(s, "txt");
    expect(f.name).toBe("2026-12-03-counselling-session-1.txt");
    expect(f.content).toContain("[00:00:05] Rahul: hello\n[00:00:09] Therapist: how are you");
    expect(f.content).toContain("With Rahul, Therapist");
  });
  it("writes markdown with a title and one paragraph per turn", () => {
    const f = transcriptFile(s, "md");
    expect(f.content.startsWith("# Counselling session 1")).toBe(true);
    expect(f.content).toContain("hello\n\n[00:00:09]");
    expect(f.mime).toBe("text/markdown");
  });
});
