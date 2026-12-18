import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";

// Standard PDF fonts only cover WinAnsi; drop anything else rather than crash.
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF£€]/g, " ");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of safe(paragraph).split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export async function buildQuotePdf(args: {
  company: string;
  customer: string[];
  title: string;
  description: string;
  priceLine: string;
  validUntil: string | null;
}): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595.28, 841.89]);
  let y = 790;
  const write = (text: string, size = 10, f = font) => {
    for (const line of wrap(text, f, size, 515)) {
      if (y < 50) {
        page = pdf.addPage([595.28, 841.89]);
        y = 790;
      }
      page.drawText(line, { x: 40, y, size, font: f });
      y -= size * 1.5;
    }
  };
  write(args.company, 16, bold);
  write("QUOTATION", 12, bold);
  write(`Date: ${new Date().toLocaleDateString("en-GB")}`);
  y -= 10;
  args.customer.forEach((line) => write(line));
  y -= 14;
  write(args.title, 12, bold);
  write(args.description);
  y -= 14;
  write(args.priceLine, 12, bold);
  if (args.validUntil) write(`Valid until ${args.validUntil}`);
  return Buffer.from(await pdf.save());
}
