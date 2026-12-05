import "server-only";

import { countTokens, decode, encode } from "gpt-tokenizer";

/**
 * Token-aware, markdown-aware chunking.
 *
 * Retrieval quality is decided here, before a single embedding is computed. A
 * naive `text.match(/.{1,1000}/g)` splitter — the usual first attempt — breaks
 * mid-sentence and mid-code-fence, so the embedding of a chunk describes a
 * fragment that no query will ever look like. Three rules avoid that:
 *
 *  1. **Split on structure, not on offsets.** Headings, paragraphs and fenced
 *     code blocks are atoms. A chunk is a run of whole blocks.
 *  2. **Carry the heading path.** A chunk from the "Experience" section of a
 *     resume is prefixed with `Experience`, so the embedding knows what the
 *     passage is *about* and not merely what it says. Without this, a bullet
 *     reading "Rust, Tokio, 3 years" is unattributable.
 *  3. **Overlap.** ~15% of the window is repeated from the previous chunk, so
 *     a fact stated across a block boundary survives in at least one chunk
 *     whole.
 *
 * Sizes are in tokens, measured with `gpt-tokenizer`. That is OpenAI's BPE,
 * not bge-m3's, so counts are an approximation — but a consistent one, and the
 * target window (400) sits far enough below bge-m3's 8192-token limit that the
 * discrepancy cannot truncate anything.
 */

export type TextChunk = {
  /** Zero-based, matching `Chunk.position`'s `@@unique([documentId, position])`. */
  position: number;
  /** The text that gets embedded: heading breadcrumb + body. */
  text: string;
  tokenCount: number;
  /** Heading breadcrumb this chunk came from, outermost first. */
  headingPath: string[];
};

export type ChunkOptions = {
  /** Target window. Chunks may exceed it only when a single atom is bigger. */
  maxTokens?: number;
  /** Share of the window repeated from the previous chunk, 0..0.5. */
  overlapRatio?: number;
  /**
   * A trailing chunk below this is folded into its predecessor. A 12-token
   * chunk is noise in an ANN index: it matches everything weakly and nothing
   * strongly.
   */
  minTokens?: number;
};

export const CHUNK_DEFAULTS = {
  maxTokens: 400,
  overlapRatio: 0.15,
  minTokens: 48,
} as const satisfies Required<ChunkOptions>;

/** Tolerance for folding a short tail chunk into the one before it. */
const MERGE_SLACK = 1.3;

type BlockKind = "heading" | "code" | "text";

type Block = {
  kind: BlockKind;
  text: string;
  tokens: number;
  /** Heading depth, 1..6. Only set for `kind: "heading"`. */
  level?: number;
};

/** Token count with a cheap fallback — the tokenizer rejects some exotic input. */
export function tokenLength(text: string): number {
  try {
    return countTokens(text);
  } catch {
    return Math.ceil(text.length / 4);
  }
}

/**
 * Splits markdown (or plain text, which is just markdown with no headings)
 * into embeddable chunks.
 */
export function chunkText(source: string, options: ChunkOptions = {}): TextChunk[] {
  const maxTokens = options.maxTokens ?? CHUNK_DEFAULTS.maxTokens;
  const overlapRatio = Math.min(
    0.5,
    Math.max(0, options.overlapRatio ?? CHUNK_DEFAULTS.overlapRatio),
  );
  const minTokens = options.minTokens ?? CHUNK_DEFAULTS.minTokens;
  const overlapTokens = Math.floor(maxTokens * overlapRatio);

  const normalised = source.replace(/\r\n?/g, "\n").trim();
  if (!normalised) return [];

  const blocks = parseBlocks(normalised);

  /** Blocks accumulated for the chunk being built, and their heading context. */
  let pending: Block[] = [];
  let pendingTokens = 0;
  let headingStack: string[] = [];
  const assembled: { headingPath: string[]; blocks: Block[] }[] = [];

  const flush = (carryOverlap: boolean): void => {
    const body = pending.filter((block) => block.text.trim());
    if (body.length === 0) {
      pending = [];
      pendingTokens = 0;
      return;
    }

    assembled.push({ headingPath: [...headingStack], blocks: body });

    if (!carryOverlap || overlapTokens === 0) {
      pending = [];
      pendingTokens = 0;
      return;
    }

    /**
     * Overlap carries whole trailing blocks, newest-last, up to the budget.
     * Headings are not carried — the breadcrumb prefix already supplies them —
     * and code is not carried, because half a function is worse than none.
     */
    const carried: Block[] = [];
    let carriedTokens = 0;
    for (let i = body.length - 1; i >= 0; i--) {
      const block = body[i];
      if (block.kind !== "text") break;
      if (carriedTokens + block.tokens > overlapTokens) break;
      carried.unshift(block);
      carriedTokens += block.tokens;
    }

    pending = carried;
    pendingTokens = carriedTokens;
  };

  for (const block of blocks) {
    if (block.kind === "heading") {
      /**
       * A heading always breaks the chunk, so no chunk ever spans two
       * sections. That is what keeps `headingPath` truthful: a chunk labelled
       * "Experience > Globex" contains only Globex's text. Letting a small
       * chunk run on past a heading would relabel the earlier section's
       * content with the later section's breadcrumb — precisely the kind of
       * quiet mis-attribution that makes retrieval results inexplicable.
       *
       * The small-section cost is paid back below, where consecutive groups
       * are merged when one is an ancestor of the next.
       */
      flush(false);

      const level = block.level ?? 1;
      headingStack = headingStack.slice(0, level - 1);
      headingStack[level - 1] = stripHeadingMarkup(block.text);
      // Keep the heading in the body too: it is the section's own best summary.
      pending.push(block);
      pendingTokens += block.tokens;
      continue;
    }

    // An atom larger than the window cannot be packed; it is split on its own.
    if (block.tokens > maxTokens) {
      flush(false);
      for (const piece of splitOversized(block, maxTokens)) {
        assembled.push({ headingPath: [...headingStack], blocks: [piece] });
      }
      continue;
    }

    if (pendingTokens + block.tokens > maxTokens) flush(true);

    pending.push(block);
    pendingTokens += block.tokens;
  }

  flush(false);

  return finalise(mergeNestedSections(assembled, maxTokens), { maxTokens, minTokens });
}

/** True when `outer` is `inner` itself or an ancestor of it. */
function isAncestorPath(outer: string[], inner: string[]): boolean {
  return outer.length <= inner.length && outer.every((part, index) => part === inner[index]);
}

/**
 * Merges a section into the one before it when that one is its ancestor and
 * the two fit in a single window.
 *
 * This is what stops a resume of fifteen two-line subsections becoming fifteen
 * stub chunks. The surviving breadcrumb is the ancestor's, which stays
 * truthful: the descendant's own heading text is inside the body, so nothing
 * is lost — "Experience" plus the "Globex" heading beneath it reads correctly,
 * whereas merging "Skills" into "Experience" (siblings, neither an ancestor)
 * would not, and is refused.
 */
function mergeNestedSections(
  groups: { headingPath: string[]; blocks: Block[] }[],
  maxTokens: number,
): { headingPath: string[]; blocks: Block[] }[] {
  const merged: { headingPath: string[]; blocks: Block[] }[] = [];

  for (const group of groups) {
    const previous = merged.at(-1);
    const combined = previous
      ? sumTokens(previous.blocks) + sumTokens(group.blocks)
      : Number.POSITIVE_INFINITY;

    if (
      previous &&
      combined <= maxTokens &&
      isAncestorPath(previous.headingPath, group.headingPath)
    ) {
      previous.blocks.push(...group.blocks);
      continue;
    }

    merged.push({ headingPath: group.headingPath, blocks: [...group.blocks] });
  }

  return merged;
}

function sumTokens(blocks: Block[]): number {
  return blocks.reduce((total, block) => total + block.tokens, 0);
}

/**
 * Line-by-line block parser.
 *
 * Fenced code is consumed verbatim before anything else is considered, so a
 * `#` inside a shell snippet is never mistaken for a heading — the bug every
 * regex-only markdown splitter has.
 */
function parseBlocks(source: string): Block[] {
  const lines = source.split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join("\n").trim();
    paragraph = [];
    if (text) blocks.push({ kind: "text", text, tokens: tokenLength(text) });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)/);

    if (fence) {
      flushParagraph();
      const marker = fence[1][0].repeat(3);
      const fenced = [line];
      i++;
      while (i < lines.length) {
        fenced.push(lines[i]);
        if (lines[i].trimStart().startsWith(marker)) break;
        i++;
      }
      const text = fenced.join("\n");
      blocks.push({ kind: "code", text, tokens: tokenLength(text) });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(\S.*)$/);
    if (heading) {
      flushParagraph();
      blocks.push({
        kind: "heading",
        text: line.trim(),
        tokens: tokenLength(line),
        level: heading[1].length,
      });
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    paragraph.push(line);
  }

  flushParagraph();
  return blocks;
}

/**
 * Splits one over-long atom.
 *
 * Prose goes by sentence, code by line — both of which keep the pieces
 * readable. Only when a single sentence or line is itself over the window does
 * it fall back to a token window, which is the one case where a cut can land
 * mid-word.
 */
function splitOversized(block: Block, maxTokens: number): Block[] {
  if (block.kind === "code") return splitCode(block, maxTokens);

  const units = block.text.split(/(?<=[.!?])\s+/).map((sentence) => `${sentence} `);

  const pieces: Block[] = [];
  let buffer = "";
  let bufferTokens = 0;

  const push = (text: string) => {
    const trimmed = text.trim();
    if (trimmed) pieces.push({ kind: block.kind, text: trimmed, tokens: tokenLength(trimmed) });
  };

  for (const unit of units) {
    const unitTokens = tokenLength(unit);

    if (unitTokens > maxTokens) {
      push(buffer);
      buffer = "";
      bufferTokens = 0;
      for (const window of splitByTokenWindow(unit, maxTokens)) push(window);
      continue;
    }

    if (bufferTokens + unitTokens > maxTokens) {
      push(buffer);
      buffer = "";
      bufferTokens = 0;
    }

    buffer += unit;
    bufferTokens += unitTokens;
  }

  push(buffer);
  return pieces.length > 0 ? pieces : [block];
}

/**
 * Splits an over-long fenced code block into several *fenced* blocks.
 *
 * The fence is reopened on each piece, including its info string, so every
 * chunk still holds syntactically complete markdown. A piece carrying a bare
 * half-fence would render as prose in the UI and embed as noise, and the
 * language tag is worth repeating: "```sql" is a strong retrieval signal for
 * a query about SQL.
 */
function splitCode(block: Block, maxTokens: number): Block[] {
  const lines = block.text.split("\n");
  const opener = lines[0];
  const marker = opener.trimStart().slice(0, 3);
  const closed = lines.length > 1 && lines.at(-1)?.trimStart().startsWith(marker);
  const body = lines.slice(1, closed ? -1 : undefined);

  const fenceTokens = tokenLength(`${opener}\n${marker}`);
  const budget = Math.max(1, maxTokens - fenceTokens);

  const pieces: Block[] = [];
  let buffer: string[] = [];
  let bufferTokens = 0;

  const push = () => {
    if (buffer.length === 0) return;
    const text = [opener, ...buffer, marker].join("\n");
    pieces.push({ kind: "code", text, tokens: tokenLength(text) });
    buffer = [];
    bufferTokens = 0;
  };

  for (const line of body) {
    const lineTokens = tokenLength(`${line}\n`);

    if (lineTokens > budget) {
      // One pathological line (a minified bundle, a base64 blob): windowed,
      // and each window still gets its own fence.
      push();
      for (const window of splitByTokenWindow(line, budget)) {
        const text = [opener, window, marker].join("\n");
        pieces.push({ kind: "code", text, tokens: tokenLength(text) });
      }
      continue;
    }

    if (bufferTokens + lineTokens > budget) push();
    buffer.push(line);
    bufferTokens += lineTokens;
  }

  push();
  return pieces.length > 0 ? pieces : [block];
}

/** Last resort: hard token windows, decoded back to text. */
function splitByTokenWindow(text: string, maxTokens: number): string[] {
  let tokens: number[];
  try {
    tokens = encode(text);
  } catch {
    // Tokenizer refused the input; fall back to a character window sized by
    // the usual ~4 chars/token.
    const size = maxTokens * 4;
    return Array.from({ length: Math.ceil(text.length / size) }, (_, i) =>
      text.slice(i * size, (i + 1) * size),
    );
  }

  const windows: string[] = [];
  for (let i = 0; i < tokens.length; i += maxTokens) {
    windows.push(decode(tokens.slice(i, i + maxTokens)));
  }
  return windows;
}

/** `## Work experience` -> `Work experience`, trailing closing hashes removed. */
function stripHeadingMarkup(text: string): string {
  return text
    .replace(/^#{1,6}\s+/, "")
    .replace(/\s+#+\s*$/, "")
    .trim();
}

/**
 * Renders each accumulated group into its final text: breadcrumb prefix plus
 * body, then folds away a too-short tail and numbers the result.
 */
function finalise(
  groups: { headingPath: string[]; blocks: Block[] }[],
  limits: { maxTokens: number; minTokens: number },
): TextChunk[] {
  const chunks: TextChunk[] = [];

  for (const group of groups) {
    const headingPath = group.headingPath.filter(Boolean);
    const body = group.blocks
      .map((block) => block.text)
      .join("\n\n")
      .trim();
    if (!body) continue;

    // The breadcrumb is omitted when the chunk already opens with its own
    // heading, which is the common case for the first chunk of a section.
    const opensWithHeading = group.blocks[0]?.kind === "heading";
    const prefix =
      headingPath.length > 0 && !opensWithHeading ? `${headingPath.join(" > ")}\n\n` : "";
    const text = `${prefix}${body}`;

    chunks.push({ position: 0, text, tokenCount: tokenLength(text), headingPath });
  }

  // Fold a stub tail into its predecessor rather than indexing it alone.
  if (chunks.length > 1) {
    const tail = chunks[chunks.length - 1];
    const previous = chunks[chunks.length - 2];
    if (
      tail.tokenCount < limits.minTokens &&
      previous.tokenCount + tail.tokenCount <= limits.maxTokens * MERGE_SLACK &&
      // Same guard as the section merge: never relabel one section's text
      // with another's breadcrumb just to avoid a short chunk.
      isAncestorPath(previous.headingPath, tail.headingPath)
    ) {
      chunks.pop();
      previous.text = `${previous.text}\n\n${tail.text}`;
      previous.tokenCount = tokenLength(previous.text);
    }
  }

  return chunks.map((chunk, index) => ({ ...chunk, position: index }));
}
