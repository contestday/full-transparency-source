/**
 * A report as a list of blocks (titles, paragraphs, key figures, tables, a
 * map), so the PDF and Word files can use bold, colour and tables. The plain
 * text file is still written from the report's text lines.
 */

/** Closeness colours: red under 50 m, amber 50 to 100 m, blue over 100 m. Grey: left out or not measured. */
export type Tone = "red" | "amber" | "blue" | "grey" | "navy";

export const TONES: Record<Tone, { fill: string; ink: string; dot: string }> = {
  red: { fill: "#FDE2E2", ink: "#B91C1C", dot: "#DC2626" },
  amber: { fill: "#FEF0C7", ink: "#92400E", dot: "#F59E0B" },
  blue: { fill: "#DCE8FE", ink: "#1D4ED8", dot: "#2563EB" },
  grey: { fill: "#F1F3F6", ink: "#5B6777", dot: "#94A3B8" },
  navy: { fill: "#E8EEF6", ink: "#142B49", dot: "#142B49" },
};

/** Closeness to the chosen place's pin. */
export function closeness(metres: number): Exclude<Tone, "grey" | "navy"> {
  return metres < 50 ? "red" : metres <= 100 ? "amber" : "blue";
}
export const CLOSENESS_LABEL = { red: "Under 50 m", amber: "50 to 100 m", blue: "Over 100 m" } as const;

export const metresText = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${Math.round(m)} m`);

/** A piece of text with its own style. */
export type Run = string | { text: string; bold?: boolean; italic?: boolean; tone?: Tone };

export type Block =
  | { t: "title"; text: string }
  | { t: "subtitle"; text: string }
  | { t: "meta"; text: string }
  | { t: "h"; text: string }
  | { t: "h2"; text: string; tone?: Tone }
  | { t: "p"; runs: Run[]; italic?: boolean; small?: boolean }
  | { t: "facts"; items: { label: string; value: string; tone?: Tone }[] }
  | { t: "table"; head: string[]; widths: number[]; rows: { cells: Cell[]; tone?: Tone; muted?: boolean }[]; small?: boolean }
  | { t: "image"; src: string; aspect: number; caption?: string }
  | { t: "key"; items: { label: string; tone?: Tone; num?: number }[] }
  | { t: "break" };

/** A table cell: one piece of text, or several with their own styles. */
export type Cell = Run | Run[];
export const cellRuns = (c: Cell): Run[] => (Array.isArray(c) ? c : [c]);

export const runText = (r: Run) => (typeof r === "string" ? r : r.text);

/**
 * Report text lines (headings in capitals, "- " points, "Label: value") as
 * blocks: headings become headings, a short label before ": " is bold.
 */
export function linesToBlocks(lines: string[]): Block[] {
  const out: Block[] = [];
  for (const l of lines) {
    if (!l.trim() || l === "\f") continue;
    const head = l.split("(")[0];
    if (/[A-Z]{2}/.test(head) && head === head.toUpperCase() && !head.includes(":")) {
      out.push({ t: "h", text: l });
      continue;
    }
    const m = /^(- )?([^:]{2,32}): (.+)$/.exec(l);
    out.push(m ? { t: "p", runs: [m[1] ?? "", { text: `${m[2]}:`, bold: true }, ` ${m[3]}`] } : { t: "p", runs: [l] });
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function runHtml(r: Run): string {
  if (typeof r === "string") return esc(r);
  let s = esc(r.text);
  if (r.bold) s = `<b>${s}</b>`;
  if (r.italic) s = `<i>${s}</i>`;
  if (r.tone) s = `<span style="color:${TONES[r.tone].ink}">${s}</span>`;
  return s;
}

/** The report as a Word body (Word opens HTML saved as .doc). */
export function docToHtml(blocks: Block[]): string {
  let html = "";
  let breakNext = false;
  const pb = () => {
    const s = breakNext ? "page-break-before:always;" : "";
    breakNext = false;
    return s;
  };
  for (const b of blocks) {
    switch (b.t) {
      case "title":
        html += `<p style="${pb()}font-size:20pt;color:#142B49;margin:0"><b>${esc(b.text)}</b></p>`;
        break;
      case "subtitle":
        html += `<p style="${pb()}font-size:13pt;margin:2pt 0">${esc(b.text)}</p>`;
        break;
      case "meta":
        html += `<p style="${pb()}font-size:9pt;color:#5B6777">${esc(b.text)}</p>`;
        break;
      case "h":
        html += `<p style="${pb()}font-size:12pt;color:#142B49;margin:14pt 0 4pt;border-bottom:1px solid #C9D6E6"><b>${esc(b.text)}</b></p>`;
        break;
      case "h2":
        html += `<p style="${pb()}font-size:11pt;margin:10pt 0 4pt;color:${TONES[b.tone ?? "navy"].ink}"><b>${esc(b.text)}</b></p>`;
        break;
      case "p":
        html += `<p style="${pb()}${b.small ? "font-size:9pt;" : ""}${b.italic ? "font-style:italic;" : ""}">${b.runs.map(runHtml).join("").replace(/\n/g, "<br>")}</p>`;
        break;
      case "facts":
        html += `<table style="${pb()}border-collapse:separate;border-spacing:4pt"><tr>${b.items
          .map(
            (f) =>
              `<td style="background:${TONES[f.tone ?? "navy"].fill};border:none;padding:6pt 10pt"><span style="font-size:16pt;color:${TONES[f.tone ?? "navy"].ink}"><b>${esc(f.value)}</b></span><br><span style="font-size:9pt">${esc(f.label)}</span></td>`,
          )
          .join("")}</tr></table>`;
        break;
      case "table":
        html += `<table style="${pb()}width:100%;${b.small ? "font-size:8.5pt;" : ""}"><tr>${b.head
          .map((h) => `<th style="background:#142B49;color:#fff">${esc(h)}</th>`)
          .join("")}</tr>${b.rows
          .map(
            (r) =>
              `<tr>${r.cells
                .map(
                  (c) =>
                    `<td style="${r.tone ? `background:${TONES[r.tone].fill};` : ""}${r.muted ? "color:#8A94A3;" : ""}">${cellRuns(c).map(runHtml).join("").replace(/\n/g, "<br>")}</td>`,
                )
                .join("")}</tr>`,
          )
          .join("")}</table>`;
        break;
      case "image":
        html += `<p style="${pb()}"><img src="${b.src}" width="620" alt="${esc(b.caption ?? "Map")}"></p>${b.caption ? `<p style="font-size:9pt;color:#5B6777">${esc(b.caption)}</p>` : ""}`;
        break;
      case "key":
        html += `<p style="${pb()}font-size:9.5pt">${b.items
          .map((k) => `<span style="color:${TONES[k.tone ?? "navy"].dot}">${k.num !== undefined ? `<b>(${k.num})</b>` : "&#9679;"}</span>&nbsp;${esc(k.label)}`)
          .join("&nbsp;&nbsp;&nbsp; ")}</p>`;
        break;
      case "break":
        breakNext = true;
        break;
    }
  }
  return html;
}
