import { describe, expect, it } from "vitest";

import { reciprocalRankFusion } from "@/server/rag/retrieve";

/**
 * Reciprocal Rank Fusion.
 *
 * Fusing *ranks* is the whole design decision: cosine similarity (0..1,
 * bunched near 0.8) and `ts_rank_cd` (unbounded, typically 0.0x) are not
 * comparable quantities, so any weighted sum of the two scores encodes an
 * assumption about their distributions that nobody checked. Ranks have no
 * units. These tests pin the arithmetic that replaces that assumption.
 */

const K = 60;
const rrf = (rank: number) => 1 / (K + rank);

type Row = { id: string };
const rows = (...ids: string[]): Row[] => ids.map((id) => ({ id }));
const key = (row: Row) => row.id;

describe("reciprocalRankFusion", () => {
  it("scores a single leg by 1/(60 + rank)", () => {
    const fused = reciprocalRankFusion([{ name: "vector", rows: rows("a", "b") }], key);

    expect(fused.get("a")?.score).toBeCloseTo(rrf(1), 12);
    expect(fused.get("b")?.score).toBeCloseTo(rrf(2), 12);
  });

  it("adds the contributions of both legs", () => {
    const fused = reciprocalRankFusion(
      [
        { name: "vector", rows: rows("a", "b", "c") },
        { name: "text", rows: rows("c", "a") },
      ],
      key,
    );

    expect(fused.get("a")?.score).toBeCloseTo(rrf(1) + rrf(2), 12);
    expect(fused.get("c")?.score).toBeCloseTo(rrf(3) + rrf(1), 12);
    expect(fused.get("b")?.score).toBeCloseTo(rrf(2), 12);
  });

  it("ranks a chunk both legs agree on above one either leg ranked first", () => {
    // The property that makes hybrid search worth the second query: agreement
    // beats a single confident hit.
    const fused = reciprocalRankFusion(
      [
        { name: "vector", rows: rows("only-vector", "agreed") },
        { name: "text", rows: rows("only-text", "agreed") },
      ],
      key,
    );

    const agreed = fused.get("agreed")!.score;
    expect(agreed).toBeGreaterThan(fused.get("only-vector")!.score);
    expect(agreed).toBeGreaterThan(fused.get("only-text")!.score);
  });

  it("records the 1-based rank from each leg it appeared in", () => {
    const fused = reciprocalRankFusion(
      [
        { name: "vector", rows: rows("a", "b") },
        { name: "text", rows: rows("b") },
      ],
      key,
    );

    expect(fused.get("a")?.ranks).toEqual({ vector: 1 });
    expect(fused.get("b")?.ranks).toEqual({ vector: 2, text: 1 });
  });

  it("smooths rank 1 against rank 2, so one leg cannot run away with it", () => {
    // K = 60 means rank 1 is only ~1.6% better than rank 2. With K = 0 it
    // would be twice as good, and the other leg's opinion would barely count.
    const fused = reciprocalRankFusion([{ name: "vector", rows: rows("first", "second") }], key);

    const ratio = fused.get("first")!.score / fused.get("second")!.score;
    expect(ratio).toBeLessThan(1.05);
  });

  it("handles empty legs", () => {
    const fused = reciprocalRankFusion(
      [
        { name: "vector", rows: [] as Row[] },
        { name: "text", rows: rows("a") },
      ],
      key,
    );

    expect([...fused.keys()]).toEqual(["a"]);
  });
});
