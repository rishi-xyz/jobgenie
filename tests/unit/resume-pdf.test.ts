import { inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { parseResumeMarkdown, renderResumePdf, resumeFileName } from "@/lib/resume-pdf";

/**
 * The words in a PDF live in Flate-compressed content streams, so reading them
 * back means inflating every stream. Worth the twelve lines: it asserts
 * against the real output, compression and all, rather than a test-only mode.
 */
function textOf(pdf: string): string {
  const bytes = Buffer.from(pdf, "latin1");
  const out: string[] = [];
  let from = 0;

  for (;;) {
    const start = bytes.indexOf("stream\n", from);
    if (start === -1) break;
    const end = bytes.indexOf("\nendstream", start);
    if (end === -1) break;

    try {
      out.push(inflateSync(bytes.subarray(start + 7, end)).toString("latin1"));
    } catch {
      // Not every stream is deflated; the uncompressed ones read as-is.
      out.push(bytes.subarray(start + 7, end).toString("latin1"));
    }
    from = end + 1;
  }

  return out.join("\n");
}

/**
 * The PDF export.
 *
 * What is worth testing here is the markdown→blocks step and the fact that the
 * output contains real text — because the bug this replaces was precisely that
 * it did not: `html2canvas` + `addImage` produced a picture of a resume, which
 * an applicant tracking system reads as an empty document.
 */

describe("parseResumeMarkdown", () => {
  it("maps heading depth to the three levels a resume has", () => {
    const blocks = parseResumeMarkdown("# Jane\n## Jane again\n### Experience\n#### Acme");

    expect(blocks.map((block) => block.style)).toEqual([
      "name",
      "name",
      "section",
      "subsection",
    ]);
  });

  it("treats a bold-only line as a heading, as every pasted template has", () => {
    const [block] = parseResumeMarkdown("**Senior Engineer at Acme**");
    expect(block).toEqual({ style: "subsection", text: "Senior Engineer at Acme" });
  });

  it("recognises every bullet marker people use", () => {
    const blocks = parseResumeMarkdown("- one\n* two\n• three\n  - indented");
    expect(blocks.every((block) => block.style === "bullet")).toBe(true);
    expect(blocks).toHaveLength(4);
  });

  it("keeps link text and drops the URL, unless the URL is all there is", () => {
    expect(parseResumeMarkdown("See [my portfolio](https://jane.dev)")[0].text).toBe(
      "See my portfolio",
    );
    // A bare profile link is the one place the address itself is the content.
    expect(parseResumeMarkdown("[](https://linkedin.com/in/jane)")[0].text).toBe(
      "https://linkedin.com/in/jane",
    );
  });

  it("strips inline emphasis and code, keeping the words", () => {
    expect(parseResumeMarkdown("Built **fast** `pgqueue` with _care_")[0].text).toBe(
      "Built fast pgqueue with care",
    );
  });

  it("drops images and horizontal rules", () => {
    expect(parseResumeMarkdown("![headshot](me.png)\n\n---\n\nReal text")).toEqual([
      { style: "body", text: "Real text" },
    ]);
  });

  it("renders an unsupported line as body text rather than losing it", () => {
    // Losing a line of somebody's resume to a syntax we did not anticipate is
    // worse than rendering it plainly.
    const blocks = parseResumeMarkdown("> A quote\n| a | table |");

    expect(blocks).toHaveLength(2);
    expect(blocks.every((block) => block.style === "body")).toBe(true);
  });

  it("ignores blank lines", () => {
    expect(parseResumeMarkdown("\n\n  \n")).toEqual([]);
  });
});

describe("renderResumePdf", () => {
  const resume = `## Jane Developer

### Contact Information

- Email: jane@example.com

### Work Experience

**Senior Engineer** at Acme — 2021 - Present

- Led a migration of 40 services, cutting deploy time by 70%
`;

  it("produces a PDF whose words are text, not a picture of text", () => {
    const doc = renderResumePdf(resume);

    // Real glyphs in a content stream. The old export wrote one /Image
    // XObject, which an applicant tracking system reads as an empty document.
    const text = textOf(doc.output());
    expect(text).toContain("Jane Developer");
    expect(text).toContain("jane@example.com");
    expect(text).toContain("Led a migration of 40 services");
    // jsPDF always writes the ImageB/ImageC ProcSets and an /XObject
    // resource dictionary; what matters is that the dictionary is empty, so
    // no bitmap was embedded at all.
    expect(doc.output()).toContain("/XObject <<\n>>");
  });

  it("paginates instead of drawing past the bottom of page one", () => {
    // The bitmap export scaled one image to the canvas height, so everything
    // after 297mm was drawn off the page and never seen again.
    const long = Array.from({ length: 200 }, (_, i) => `- Bullet number ${i} about some work`).join(
      "\n",
    );

    expect(renderResumePdf(long).getNumberOfPages()).toBeGreaterThan(1);
  });

  it("stays on one page for a one-page resume", () => {
    expect(renderResumePdf(resume).getNumberOfPages()).toBe(1);
  });

  it("adds the name when the markdown has no heading of its own", () => {
    const doc = renderResumePdf("- Did things", { fallbackName: "Jane Developer" });
    expect(textOf(doc.output())).toContain("Jane Developer");
  });

  it("renders an empty resume without throwing", () => {
    expect(renderResumePdf("").getNumberOfPages()).toBe(1);
  });

  it("wraps a long line rather than running off the margin", () => {
    const doc = renderResumePdf(`- ${"a very long sentence about work ".repeat(12)}`);

    // Wrapped across lines rather than drawn off the right margin.
    const lines = textOf(doc.output()).match(/\(([^)]*very long sentence[^)]*)\)/g) ?? [];
    expect(lines.length).toBeGreaterThan(1);
    expect(doc.getNumberOfPages()).toBe(1);
  });
});

describe("resumeFileName", () => {
  it("builds something readable in a folder of two hundred", () => {
    expect(resumeFileName("Jane Developer", "Backend resume")).toBe(
      "jane-developer-backend-resume.pdf",
    );
  });

  it("copes with a missing name and with punctuation", () => {
    expect(resumeFileName(null, "My Resume")).toBe("my-resume.pdf");
    expect(resumeFileName("Zoë O'Brien", "C++ / Go")).toBe("zo-obrien-c-go.pdf");
    expect(resumeFileName("  ", "   ")).toBe("resume.pdf");
  });
});
