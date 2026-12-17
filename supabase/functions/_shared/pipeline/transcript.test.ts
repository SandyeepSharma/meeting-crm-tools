import { describe, expect, it } from "vitest";
import { parseTranscript } from "./transcript.ts";

describe("parseTranscript", () => {
  it("keeps speaker labels with name abbreviations like Dr.", () => {
    const segs = parseTranscript("Rahul Deshmukh: hello there\nDr. Meera Kulkarni: hi Rahul\nRahul Deshmukh: shall we start", 60);
    expect(segs.map((s) => s.speaker)).toEqual(["Rahul Deshmukh", "Dr. Meera Kulkarni", "Rahul Deshmukh"]);
  });
  it("still treats a sentence before a colon as text", () => {
    const segs = parseTranscript("Rahul Deshmukh: hello\nWe said this. Then: more", 60);
    expect(segs.length).toBe(1);
  });
});
