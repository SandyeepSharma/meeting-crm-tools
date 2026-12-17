// Chunks for Ask (PRD 10.3 step 9): speaker turns grouped into token windows with 15% overlap.
// Default 300 tokens (PRD says ~600): gte-small reads at most 512 tokens and the edge worker runs out of
// memory on longer inputs, so smaller windows keep every chunk fully embedded.
import type { Segment } from "./types.ts";
import { formatClock } from "./transcript.ts";

export type Chunk = {
  chunk_index: number;
  start_sec: number;
  end_sec: number;
  speaker: string;
  text: string;
};

/** Rough token count: Latin about 4 chars a token, Devanagari about 2. */
export function estimateTokens(text: string): number {
  const deva = (text.match(/[ऀ-ॿ]/g) ?? []).length;
  return Math.ceil(deva / 2 + (text.length - deva) / 4);
}

export function chunkSegments(
  segments: Segment[],
  opts: { targetTokens?: number; overlap?: number; nameFor?: (label: string) => string } = {},
): Chunk[] {
  const target = opts.targetTokens ?? 300;
  const overlap = opts.overlap ?? 0.15;
  const nameFor = opts.nameFor ?? ((l: string) => l);
  const lines = segments.map((s) => ({
    seg: s,
    // each line keeps its clock time so Ask can cite the exact moment
    line: `[${formatClock(s.start_sec)}] ${nameFor(s.speaker)}: ${s.text}`,
    tokens: estimateTokens(s.text) + 3,
  }));
  const chunks: Chunk[] = [];
  let i = 0;
  while (i < lines.length) {
    let tokens = 0;
    let j = i;
    while (j < lines.length && (tokens < target || j === i)) {
      tokens += lines[j].tokens;
      j++;
    }
    const window = lines.slice(i, j);
    const speakers = [...new Set(window.map((w) => nameFor(w.seg.speaker)))];
    chunks.push({
      chunk_index: chunks.length,
      start_sec: window[0].seg.start_sec,
      end_sec: window[window.length - 1].seg.end_sec,
      speaker: speakers.join(", "),
      text: window.map((w) => w.line).join("\n"),
    });
    if (j >= lines.length) break;
    // step back so the next window repeats about 15% of this one
    let back = 0;
    let k = j;
    while (k > i + 1 && back < tokens * overlap) {
      k--;
      back += lines[k].tokens;
    }
    i = k > i ? k : j;
  }
  return chunks;
}
