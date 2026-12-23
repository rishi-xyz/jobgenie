/**
 * Turns positioned PDF text into the light Markdown the resume checks and the
 * model read: `###` for headings, `-` for bullets, one line per line.
 *
 * Pure, so it can be tested without a PDF.
 */

export type PdfItem = {
  text: string;
  /** Rendered height, in points. */
  size: number;
  x: number;
  y: number;
  width: number;
  endOfLine: boolean;
};

export type PdfPage = {
  box: { left: number; bottom: number; right: number; top: number };
  items: PdfItem[];
};

/** Smaller than any print a person could read. */
const MIN_READABLE_SIZE = 3;

/** Section names, for the many resumes whose headings are only bold. */
const SECTION_NAME =
  /^(?:(?:professional|work|career|technical|key|personal|relevant|academic|core)\s+)*(?:experience|employment(?:\s+history)?|work\s+history|education|qualifications|skills|competencies|technologies|expertise|summary|profile|objective|about(?:\s+me)?|projects|certifications|awards|achievements|publications|languages|interests|volunteering|references)(?:\s*(?:&|and)\s*\w+)?\s*:?$/i;

const BULLET = /^\s*[•●▪■□◦‣∙·⁃➢➤✓*–—-]\s+|^\s*[\uE000-\uF8FF]\s*/;
const BULLET_ALONE = /^\s*[•●▪■□◦‣∙·⁃➢➤✓*–—\uE000-\uF8FF-]\s*$/;

/**
 * Text as the reader of the page would see it.
 *
 * Compatibility forms are folded (ligatures, full-width letters) and
 * characters nobody can see are removed. Zero-width and direction marks and
 * the Unicode "tag" block can carry a sentence that a model reads and a person
 * does not, or split a word so that a filter misses it.
 */
export function cleanText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "")
    .replace(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g, "")
    .replace(/[\u{E0000}-\u{E0FFF}]/gu, "")
    .replace(/[ \t\u00A0]+/g, " ");
}

type Line = { text: string; size: number; x: number };

export function layoutToMarkdown(pages: PdfPage[]): {
  text: string;
  /** Characters left out because nobody could have read them on the page. */
  hiddenChars: number;
} {
  let hiddenChars = 0;
  const lines: Line[] = [];

  for (const { box, items } of pages) {
    let line: (Line & { y: number }) | null = null;
    const flush = () => {
      if (line && line.text.trim()) lines.push({ ...line, text: cleanText(line.text).trim() });
      line = null;
    };

    for (const item of items) {
      if (item.text.trim()) {
        const outside =
          item.x > box.right ||
          item.x + item.width < box.left ||
          item.y > box.top ||
          item.y + item.size < box.bottom;
        if (outside || item.size < MIN_READABLE_SIZE) {
          hiddenChars += item.text.trim().length;
          continue;
        }
        const current: (Line & { y: number }) | null = line;
        if (current && Math.abs(current.y - item.y) > item.size * 0.6) flush();
      }

      if (item.text) {
        const current: (Line & { y: number }) | null = line;
        if (!current) line = { text: item.text, size: item.size, x: item.x, y: item.y };
        else {
          current.text += item.text;
          if (item.text.trim()) current.size = Math.max(current.size, item.size);
        }
      }
      if (item.endOfLine) flush();
    }
    flush();
  }

  const body = bodySize(lines);
  const margin = lines.length ? Math.min(...lines.map((line) => line.x)) : 0;
  /**
   * Browsers draw a list's bullets as shapes, so a resume printed from a web
   * page has none in its text. When there are none at all, a line set in from
   * the margin by about a list's indent stands in for one.
   */
  const drawnBullets = !lines.some(({ text }) => BULLET.test(text) || BULLET_ALONE.test(text));
  const isDrawnBullet = ({ x }: Line) => drawnBullets && x >= margin + 8 && x <= margin + 45;
  const out: string[] = [];
  /** Where the bullet being read starts, so its wrapped lines can join it. */
  let bulletX: number | null = null;
  let pendingBullet: number | null = null;

  for (const line of lines) {
    if (BULLET_ALONE.test(line.text)) {
      pendingBullet = line.x;
      continue;
    }

    if (pendingBullet !== null || BULLET.test(line.text)) {
      out.push(`- ${tidy(line.text.replace(BULLET, ""))}`);
      bulletX = pendingBullet ?? line.x;
      pendingBullet = null;
      continue;
    }

    const text = tidy(line.text);
    if (!text) continue;
    if (isHeading(text, line.size, body)) {
      out.push("", `### ${text}`, "");
      bulletX = null;
    } else if (bulletX !== null && line.x > bulletX + 2) {
      out[out.length - 1] += ` ${text}`;
    } else if (isDrawnBullet(line)) {
      // A wrapped line starts where its bullet does, but not with a capital.
      if (bulletX !== null && /^\p{Ll}/u.test(text)) out[out.length - 1] += ` ${text}`;
      else out.push(`- ${text}`);
      bulletX = line.x;
    } else {
      out.push(text);
      bulletX = null;
    }
  }

  return {
    text: out
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    hiddenChars,
  };
}

/** Icon fonts land in the private use area and mean nothing as text. */
function tidy(text: string): string {
  return text
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

function isHeading(text: string, size: number, body: number): boolean {
  if (text.length > 60 || /[.,;]$/.test(text)) return false;
  if (SECTION_NAME.test(text)) return true;
  if (size >= body * 1.15) return true;
  return text.length >= 4 && /\p{Lu}{4}/u.test(text) && text === text.toUpperCase();
}

/** The size most of the text is set in. */
function bodySize(lines: Line[]): number {
  const chars = new Map<number, number>();
  for (const { size, text } of lines) {
    const rounded = Math.round(size * 2) / 2;
    chars.set(rounded, (chars.get(rounded) ?? 0) + text.length);
  }
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}
