import { constants, deflateRawSync, deflateSync } from "node:zlib";

/**
 * PDFs written by hand, honest and hostile, so no binary fixtures are needed
 * and what makes each one dangerous can be read here.
 */

type Options = { pages?: number; filter?: string; trailer?: string; catalog?: string };

export function rawPdf(content: Buffer, options: Options = {}): Buffer {
  const { pages = 1, filter = "/FlateDecode", trailer = "", catalog = "" } = options;
  const pageIds = Array.from({ length: pages }, (_, index) => 5 + index);
  const page =
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents 4 0 R>>";
  const objects = [
    `<</Type/Catalog/Pages 2 0 R${catalog}>>`,
    `<</Type/Pages/Count ${pages}/Kids[${pageIds.map((id) => `${id} 0 R`).join(" ")}]>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    Buffer.concat([
      Buffer.from(`<</Length ${content.length}/Filter ${filter}>>\nstream\n`),
      content,
      Buffer.from("\nendstream"),
    ]),
    ...pageIds.map(() => page),
  ];

  const parts = [Buffer.from("%PDF-1.7\n")];
  let position = parts[0].length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, index) => {
    const part = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      Buffer.from(object),
      Buffer.from("\nendobj\n"),
    ]);
    xref += `${String(position).padStart(10, "0")} 00000 n \n`;
    parts.push(part);
    position += part.length;
  });
  parts.push(
    Buffer.from(
      `${xref}trailer\n<</Size ${objects.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${position}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

type Line = string | { text: string; size?: number; x?: number; y?: number };

/** A page of text, one line under another unless a line says where it goes. */
export function textPdf(lines: Line[], options: Options = {}): Buffer {
  let nextY = 750;
  const drawn = lines.map((line) => {
    const { text, size = 11, x = 50, y } = typeof line === "string" ? { text: line } : line;
    const at = y ?? nextY;
    if (y === undefined) nextY -= size + 5;
    const escaped = text.replace(/[\\()]/g, "\\$&");
    return `BT /F1 ${size} Tf ${x} ${at} Td (${escaped}) Tj ET`;
  });
  return rawPdf(deflateSync(Buffer.from(drawn.join("\n"), "latin1")), options);
}

/** A few hundred kilobytes that unpack to a gigabyte of spaces. */
export function gigabyteBomb(): Buffer {
  // One megabyte, flushed so that the block can be repeated as it is.
  const block = deflateRawSync(Buffer.alloc(1 << 20, 32), {
    level: 9,
    finishFlush: constants.Z_SYNC_FLUSH,
  });
  return Buffer.concat([
    Buffer.from([0x78, 0x9c]),
    ...Array.from({ length: 1024 }, () => block),
    Buffer.from([0x03, 0x00, 0, 0, 0, 0]),
  ]);
}

export function encryptedPdf(): Buffer {
  const key = "ab".repeat(32);
  return textPdf(RESUME_LINES, {
    trailer: `/ID[<${"cd".repeat(16)}><${"cd".repeat(16)}>]/Encrypt<</Filter/Standard/V 1/R 2/O<${key}>/U<${key}>/P -4>>`,
  });
}

/** A made-up resume that passes for one. */
export const RESUME_LINES = [
  "Jane Developer",
  "jane@example.com, +49 151 2345 6789, https://github.com/janedev",
  "Summary",
  "Backend engineer with seven years on payment systems.",
  "Skills",
  "TypeScript, Go, Postgres, Kubernetes, gRPC",
  "Work Experience",
  "Senior Engineer at Acme, 2021 - Present",
  "- Led a migration of 40 services, cutting deploy time by 70%",
  "- Reduced p99 latency from 1.2s to 180ms",
  "- Mentored 4 engineers",
  "Education",
  "BSc Computer Science, 2014 - 2017",
];
