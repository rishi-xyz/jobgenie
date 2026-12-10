import { jsPDF } from "jspdf";

/**
 * Resume → PDF, as text.
 *
 * What this replaces: `html2canvas(preview)` then `pdf.addImage(png, 0, 0, 210,
 * scaledHeight)`. Three things were wrong with that, in rising order of how
 * much they cost the user.
 *
 * It produced **one image**. No selectable text, so nothing could be copied,
 * searched, or read by a screen reader — and an applicant tracking system
 * parsing it got a picture, which means an empty application. The entire point
 * of the ATS score on the next page over was undone by the export button.
 *
 * It had **no pagination**. The image was drawn at a height scaled from the
 * canvas, so anything past the first 297mm was simply drawn off the bottom of
 * page one and never seen again.
 *
 * And it rendered **whatever the preview looked like**, dark theme included:
 * light grey text on a dark rectangle, 2MB, unprintable.
 *
 * This draws the markdown as text with jsPDF's own text API: real glyphs, real
 * page breaks, selectable, searchable, parseable, and about 30KB. It renders a
 * deliberately plain document — one column, standard headings, no colour —
 * because that is what parses.
 */

const PAGE = { width: 210, height: 297 };
const MARGIN = { top: 18, bottom: 18, left: 18, right: 18 };
const CONTENT_WIDTH = PAGE.width - MARGIN.left - MARGIN.right;

type Style = {
  size: number;
  weight: "normal" | "bold" | "italic";
  /** Space before the line, in mm. */
  spaceBefore: number;
  spaceAfter: number;
  indent?: number;
  rule?: boolean;
};

const STYLES = {
  name: { size: 20, weight: "bold", spaceBefore: 0, spaceAfter: 1.5 },
  section: { size: 11.5, weight: "bold", spaceBefore: 4.5, spaceAfter: 1.8, rule: true },
  subsection: { size: 10.5, weight: "bold", spaceBefore: 2.6, spaceAfter: 1 },
  body: { size: 10, weight: "normal", spaceBefore: 0, spaceAfter: 1.4 },
  bullet: { size: 10, weight: "normal", spaceBefore: 0, spaceAfter: 1.1, indent: 4 },
} as const satisfies Record<string, Style>;

type Block = { style: keyof typeof STYLES; text: string };

/**
 * Markdown → blocks.
 *
 * Only the constructs a resume actually uses are recognised; anything else
 * becomes body text rather than being dropped, because losing a line of
 * someone's resume to an unsupported syntax is worse than rendering it plainly.
 */
export function parseResumeMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];

  for (const raw of (markdown ?? "").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const depth = heading[1].length;
      blocks.push({
        style: depth <= 2 ? "name" : depth === 3 ? "section" : "subsection",
        text: inline(heading[2]),
      });
      continue;
    }

    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      blocks.push({ style: "bullet", text: inline(bullet[1]) });
      continue;
    }

    // A line that is nothing but bold text is a heading in every resume
    // template anyone has ever pasted in here.
    const bold = /^\*\*(.+?)\*\*:?\s*$/.exec(line.trim());
    if (bold) {
      blocks.push({ style: "subsection", text: inline(bold[1]) });
      continue;
    }

    if (/^\s*([-*_]\s*){3,}$/.test(line)) continue;

    const text = inline(line.trim());
    // A line whose only content was an image is now nothing; an empty block
    // would print as a blank line in the middle of a section.
    if (!text) continue;

    blocks.push({ style: "body", text });
  }

  return blocks;
}

/**
 * Strips the markdown a resume uses inline.
 *
 * Emphasis is removed rather than rendered: mixing weights inside a wrapped
 * line needs per-word positioning, and a bold word in a bullet is worth less
 * than the line breaking correctly. Link text is kept and the URL dropped,
 * except where the URL is the only content — a bare profile link is the one
 * place a resume needs the address itself.
 */
function inline(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\(([^)]+)\)/g, (_match, label: string, href: string) =>
      label.trim() ? label : href,
    )
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\s)\*([^*]+)\*/g, "$1$2")
    .replace(/(^|\s)_([^_]+)_/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

export type ResumePdfOptions = {
  /** Shown at the top when the markdown has no `#` heading of its own. */
  fallbackName?: string;
};

/**
 * Renders the markdown into a jsPDF document.
 *
 * Returned rather than saved so the caller decides what to do with it, and so
 * this is testable without a browser download.
 */
export function renderResumePdf(markdown: string, options: ResumePdfOptions = {}): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  // Helvetica is one of jsPDF's built-in fonts, so nothing is embedded and
  // every parser can read the glyphs.
  doc.setFont("helvetica", "normal");

  const blocks = parseResumeMarkdown(markdown);
  if (blocks.length === 0 || blocks[0].style !== "name") {
    const name = options.fallbackName?.trim();
    if (name) blocks.unshift({ style: "name", text: name });
  }

  let y = MARGIN.top;

  for (const block of blocks) {
    const style = STYLES[block.style];
    const indent = "indent" in style ? (style.indent ?? 0) : 0;
    const lineHeight = style.size * 0.3527 * 1.32;

    doc.setFont("helvetica", style.weight);
    doc.setFontSize(style.size);

    const lines = doc.splitTextToSize(block.text, CONTENT_WIDTH - indent) as string[];

    y += style.spaceBefore;

    for (const [index, line] of lines.entries()) {
      // A page break before the line is drawn, never after: the old export
      // scaled a single image and lost everything past page one.
      if (y + lineHeight > PAGE.height - MARGIN.bottom) {
        doc.addPage();
        y = MARGIN.top;
      }

      if (block.style === "bullet" && index === 0) {
        doc.text("•", MARGIN.left, y + lineHeight * 0.8);
      }

      doc.text(line, MARGIN.left + indent, y + lineHeight * 0.8);
      y += lineHeight;
    }

    if ("rule" in style && style.rule) {
      doc.setDrawColor(170);
      doc.setLineWidth(0.2);
      doc.line(MARGIN.left, y + 0.6, PAGE.width - MARGIN.right, y + 0.6);
      y += 1.2;
    }

    y += style.spaceAfter;
  }

  return doc;
}

/** A filename a recruiter can read in a folder of two hundred. */
export function resumeFileName(name: string | null | undefined, title: string): string {
  const parts = [name, title]
    .filter((part): part is string => Boolean(part?.trim()))
    .map((part) =>
      part
        .trim()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-"),
    );

  return `${parts.join("-") || "resume"}.pdf`.toLowerCase();
}
