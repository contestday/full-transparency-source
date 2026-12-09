import type { jsPDF as JsPDF } from "jspdf";
import { cellRuns, TONES, type Block, type Run } from "@/lib/report-doc";

/**
 * The report as a PDF: titles, bold and coloured text, key figures, tables
 * with coloured rows (the header repeats on each page) and the map.
 */
const MARGIN = 16;
const NAVY = "#142B49";
const MUTED = "#5B6777";

type Style = { bold?: boolean; italic?: boolean; color?: string };

export async function pdfFromDoc(blocks: Block[]): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const pdf: JsPDF = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const width = pageW - MARGIN * 2;
  const bottom = pageH - MARGIN - 4;
  let y = MARGIN;

  const font = (size: number, s: Style = {}) => {
    pdf.setFontSize(size);
    pdf.setFont("helvetica", s.bold && s.italic ? "bolditalic" : s.bold ? "bold" : s.italic ? "italic" : "normal");
    pdf.setTextColor(s.color ?? "#1F2937");
  };
  const room = (h: number) => {
    if (y + h > bottom) {
      pdf.addPage();
      y = MARGIN;
      return true;
    }
    return false;
  };
  const lineH = (size: number) => size * 0.42 + 0.6;

  /** Write styled runs, wrapping words across the width; returns the height used. */
  const runsHeight = (runs: Run[], size: number, w: number, base: Style = {}) => writeRuns(runs, size, 0, 0, w, base, false);
  function writeRuns(runs: Run[], size: number, x0: number, y0: number, w: number, base: Style, draw = true): number {
    const lh = lineH(size);
    let x = 0;
    let lines = 1;
    for (const r of runs) {
      const s: Style =
        typeof r === "string" ? base : { bold: r.bold ?? base.bold, italic: r.italic ?? base.italic, color: r.tone ? TONES[r.tone].ink : base.color };
      const text = typeof r === "string" ? r : r.text;
      font(size, s);
      for (const part of text.split(/(\s+)/)) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          if (part.includes("\n")) {
            x = 0;
            lines += 1;
          } else if (x > 0) x += pdf.getTextWidth(" ");
          continue;
        }
        let word = part;
        let ww = pdf.getTextWidth(word);
        if (x > 0 && x + ww > w) {
          x = 0;
          lines += 1;
        }
        // A word longer than the line (a long link): break it.
        while (ww > w) {
          let n = word.length;
          while (n > 1 && pdf.getTextWidth(word.slice(0, n)) > w - x) n -= 1;
          if (draw) pdf.text(word.slice(0, n), x0 + x, y0 + (lines - 1) * lh + size * 0.35);
          word = word.slice(n);
          ww = pdf.getTextWidth(word);
          x = 0;
          lines += 1;
        }
        if (draw) pdf.text(word, x0 + x, y0 + (lines - 1) * lh + size * 0.35);
        x += ww;
      }
    }
    return lines * lh;
  }

  function table(b: Extract<Block, { t: "table" }>) {
    const size = b.small ? 7.6 : 8.6;
    const pad = 1.4;
    const total = b.widths.reduce((a, c) => a + c, 0);
    const cols = b.widths.map((c) => (c / total) * width);
    const header = () => {
      font(size, { bold: true, color: "#FFFFFF" });
      const h = Math.max(...b.head.map((t, i) => runsHeight([t], size, cols[i] - pad * 2, { bold: true }))) + pad * 2;
      pdf.setFillColor(NAVY);
      pdf.rect(MARGIN, y, width, h, "F");
      let x = MARGIN;
      b.head.forEach((t, i) => {
        writeRuns([t], size, x + pad, y + pad, cols[i] - pad * 2, { bold: true, color: "#FFFFFF" });
        x += cols[i];
      });
      y += h;
    };
    room(14);
    header();
    b.rows.forEach((r, ri) => {
      const base: Style = r.muted ? { color: "#8A94A3" } : {};
      const h = Math.max(...r.cells.map((c, i) => runsHeight(cellRuns(c), size, cols[i] - pad * 2, base))) + pad * 2;
      if (room(h)) header();
      const fill = r.tone ? TONES[r.tone].fill : ri % 2 ? "#F7F9FC" : null;
      if (fill) {
        pdf.setFillColor(fill);
        pdf.rect(MARGIN, y, width, h, "F");
      }
      if (r.tone) {
        pdf.setFillColor(TONES[r.tone].dot);
        pdf.rect(MARGIN, y, 1.2, h, "F");
      }
      let x = MARGIN;
      r.cells.forEach((c, i) => {
        writeRuns(cellRuns(c), size, x + pad + (i === 0 && r.tone ? 0.8 : 0), y + pad, cols[i] - pad * 2, base);
        x += cols[i];
      });
      pdf.setDrawColor("#E2E8F0");
      pdf.setLineWidth(0.1);
      pdf.line(MARGIN, y + h, MARGIN + width, y + h);
      y += h;
    });
    y += 3;
  }

  for (const [i, b] of blocks.entries()) {
    switch (b.t) {
      case "title": {
        font(19, { bold: true, color: NAVY });
        const lines = pdf.splitTextToSize(b.text, width) as string[];
        room(lines.length * 8);
        for (const l of lines) {
          pdf.text(l, MARGIN, y + 6);
          y += 8;
        }
        break;
      }
      case "subtitle":
        y += writeRuns([b.text], 12.5, MARGIN, y, width, { color: "#334155" }) + 1;
        break;
      case "meta":
        y += writeRuns([b.text], 8.6, MARGIN, y, width, { color: MUTED });
        break;
      case "h": {
        const next = blocks[i + 1];
        room(next?.t === "table" || next?.t === "facts" ? 30 : 16);
        y += 4;
        font(11.5, { bold: true, color: NAVY });
        pdf.text(b.text, MARGIN, y + 4);
        y += 6;
        pdf.setDrawColor("#C9D6E6");
        pdf.setLineWidth(0.3);
        pdf.line(MARGIN, y, MARGIN + width, y);
        y += 2.5;
        break;
      }
      case "h2": {
        room(22);
        y += 2;
        const tone = TONES[b.tone ?? "navy"];
        y += writeRuns([b.text], 10.2, MARGIN, y, width, { bold: true, color: tone.ink }) + 1;
        break;
      }
      case "p": {
        const size = b.small ? 8.6 : 9.8;
        const h = runsHeight(b.runs, size, width, { italic: b.italic });
        room(Math.min(h, 20));
        if (y + h > bottom) {
          // A long paragraph: write it line by line across pages.
          const text = b.runs.map((r) => (typeof r === "string" ? r : r.text)).join("");
          font(size, { italic: b.italic });
          for (const l of pdf.splitTextToSize(text, width) as string[]) {
            room(lineH(size));
            pdf.text(l, MARGIN, y + size * 0.35);
            y += lineH(size);
          }
        } else y += writeRuns(b.runs, size, MARGIN, y, width, { italic: b.italic });
        y += 1.2;
        break;
      }
      case "facts": {
        const n = b.items.length;
        const gap = 3;
        const w = (width - gap * (n - 1)) / n;
        room(18);
        b.items.forEach((f, k) => {
          const x = MARGIN + k * (w + gap);
          const tone = TONES[f.tone ?? "navy"];
          pdf.setFillColor(tone.fill);
          pdf.roundedRect(x, y, w, 15, 1.5, 1.5, "F");
          font(14, { bold: true, color: tone.ink });
          pdf.text(f.value, x + 3, y + 7);
          font(7.8, { color: "#334155" });
          pdf.text(pdf.splitTextToSize(f.label, w - 6)[0] as string, x + 3, y + 12);
        });
        y += 18;
        break;
      }
      case "table":
        table(b);
        break;
      case "image": {
        const h = Math.min(width / b.aspect, bottom - MARGIN - 10);
        const w = h * b.aspect;
        room(h + 8);
        pdf.addImage(b.src, b.src.startsWith("data:image/png") ? "PNG" : "JPEG", MARGIN, y, w, h);
        pdf.setDrawColor("#C9D6E6");
        pdf.rect(MARGIN, y, w, h);
        y += h + 1.5;
        if (b.caption) y += writeRuns([b.caption], 7.8, MARGIN, y, width, { color: MUTED }) + 1;
        break;
      }
      case "key": {
        // Numbered places: one full-width line each. Colour keys (short): three across.
        // Each row is as tall as its tallest item, so nothing overlaps.
        const cols = b.items.some((k) => k.num !== undefined) ? 1 : 3;
        const colW = width / cols;
        const runs = (label: string): Run[] => {
          const m = /^([^:]{1,120}): ([\s\S]+)$/.exec(label);
          return m ? [{ text: `${m[1]}:`, bold: true }, ` ${m[2]}`] : [label];
        };
        room(8);
        for (let i = 0; i < b.items.length; i += cols) {
          const row = b.items.slice(i, i + cols);
          const h = Math.max(...row.map((k) => runsHeight(runs(k.label), 8.8, colW - 10)), 5);
          room(h + 1.5);
          row.forEach((k, c) => {
            const x = MARGIN + c * colW;
            const tone = TONES[k.tone ?? "navy"];
            pdf.setFillColor(tone.dot);
            pdf.circle(x + 2.6, y + 2.2, k.num !== undefined ? 2.6 : 1.6, "F");
            if (k.num !== undefined) {
              font(k.num > 9 ? 6.2 : 7.2, { bold: true, color: "#FFFFFF" });
              pdf.text(String(k.num), x + 2.6, y + 3.1, { align: "center" });
            }
            writeRuns(runs(k.label), 8.8, x + 7, y, colW - 10, {});
          });
          y += h + 1.5;
        }
        y += 2;
        break;
      }
      case "break":
        if (y > MARGIN) {
          pdf.addPage();
          y = MARGIN;
        }
        break;
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    font(7.8, { color: MUTED });
    pdf.text(`Page ${p} of ${pages}`, MARGIN, pageH - 8);
  }
  return pdf.output("blob");
}
