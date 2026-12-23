/**
 * Reads the text out of one PDF, in a process of its own.
 *
 * Run by extract.ts, never imported: parsing a stranger's PDF is the most
 * dangerous thing this app does, so it happens somewhere that can be killed
 * and that has nothing worth stealing. This process gets no environment
 * variables, no network, no writable disk and no database, and extract.ts ends
 * it if it takes too long or too much memory.
 *
 * Plain JavaScript on purpose. It is started by path with Node, outside the
 * bundle, so nothing would compile it.
 *
 * In: the file on stdin, the limits as JSON in argv[2].
 * Out: one JSON object on stdout.
 */
import { buffer } from "node:stream/consumers";

import { getDocument, VerbosityLevel } from "unpdf/pdfjs";

const limits = JSON.parse(process.argv[2]);

function finish(result) {
  process.stdout.write(JSON.stringify(result), () => process.exit(0));
}

try {
  const data = new Uint8Array(await buffer(process.stdin));
  const pdf = await getDocument({
    data,
    verbosity: VerbosityLevel.ERRORS,
    // Text only: no scripts, forms, fonts from the system, or remote files.
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    maxImageSize: 0,
  }).promise;

  if (pdf.numPages > limits.maxPages) finish({ error: "too-many-pages", pages: pdf.numPages });
  else {
    const pages = [];
    let chars = 0;

    for (let number = 1; number <= pdf.numPages && chars < limits.maxChars; number++) {
      const page = await pdf.getPage(number);
      const [left, bottom, right, top] = page.view;
      const items = [];
      // Streamed, so a page that never stops producing text is stopped here
      // rather than collected in full first.
      const reader = page.streamTextContent().getReader();
      while (chars < limits.maxChars) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const item of value.items) {
          if (typeof item.str !== "string") continue;
          const [, , c, d, x, y] = item.transform;
          chars += item.str.length + 1;
          items.push({
            text: item.str,
            size: Math.hypot(c, d),
            x,
            y,
            width: item.width,
            endOfLine: item.hasEOL === true,
          });
          if (chars >= limits.maxChars) break;
        }
      }
      pages.push({ box: { left, bottom, right, top }, items });
    }
    finish({ pages, truncated: chars >= limits.maxChars });
  }
} catch (error) {
  finish({ error: error?.name === "PasswordException" ? "encrypted" : "unreadable" });
}
