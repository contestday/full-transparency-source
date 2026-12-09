import { Fragment, type ReactNode } from "react";
import { cellRuns, TONES, type Block, type Run } from "@/lib/report-doc";

/** One run of report text, with its bold, italic and colour. */
function RunView({ r }: { r: Run }) {
  if (typeof r === "string") return <>{r}</>;
  const style = r.tone ? { color: TONES[r.tone].ink } : undefined;
  let el: ReactNode = r.text;
  if (r.bold) el = <strong>{el}</strong>;
  if (r.italic) el = <em>{el}</em>;
  return <span style={style}>{el}</span>;
}

const Runs = ({ runs }: { runs: Run[] }) => (
  <>
    {runs.map((r, i) => (
      <RunView key={i} r={r} />
    ))}
  </>
);

/**
 * The report on the page, built from the same blocks as the PDF and Word
 * files, so what you see is what you download. Images are left out (the page
 * shows the live map instead).
 */
export function ReportDocView({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-2 text-[15px] leading-relaxed">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "title":
            return (
              <h3 key={i} className="text-2xl font-bold text-navy">
                {b.text}
              </h3>
            );
          case "subtitle":
            return (
              <p key={i} className="text-lg text-slate-700">
                {b.text}
              </p>
            );
          case "meta":
            return (
              <p key={i} className="text-xs text-muted">
                {b.text}
              </p>
            );
          case "h":
            return (
              <h4 key={i} className="border-b border-[#C9D6E6] pb-1 pt-4 text-sm font-bold uppercase tracking-wide text-navy">
                {b.text}
              </h4>
            );
          case "h2":
            return (
              <h5 key={i} className="pt-3 text-sm font-bold" style={{ color: TONES[b.tone ?? "navy"].ink }}>
                {b.text}
              </h5>
            );
          case "p":
            return (
              <p key={i} className={`whitespace-pre-line ${b.small ? "text-xs text-muted" : ""} ${b.italic ? "italic" : ""}`}>
                <Runs runs={b.runs} />
              </p>
            );
          case "facts":
            return (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {b.items.map((f, j) => (
                  <div key={j} className="rounded-lg px-3 py-2" style={{ background: TONES[f.tone ?? "navy"].fill }}>
                    <div className="text-2xl font-bold" style={{ color: TONES[f.tone ?? "navy"].ink }}>
                      {f.value}
                    </div>
                    <div className="text-xs text-slate-700">{f.label}</div>
                  </div>
                ))}
              </div>
            );
          case "table":
            return (
              <div key={i} className="overflow-x-auto">
                <table className={`w-full min-w-[640px] border-collapse text-left tabular-nums ${b.small ? "text-xs" : "text-sm"}`}>
                  <thead>
                    <tr className="bg-navy text-white">
                      {b.head.map((h, j) => (
                        <th key={j} className="px-2 py-1.5 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr
                        key={j}
                        className={`border-b border-slate-200 align-top ${r.muted ? "text-slate-400" : ""}`}
                        style={r.tone ? { background: TONES[r.tone].fill, boxShadow: `inset 4px 0 0 ${TONES[r.tone].dot}` } : undefined}
                      >
                        {r.cells.map((c, k) => (
                          <td key={k} className="whitespace-pre-line px-2 py-1">
                            <Runs runs={cellRuns(c)} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "key":
            return (
              <ul key={i} className={`grid gap-x-4 gap-y-1 text-sm ${b.items.some((k) => k.num !== undefined) ? "" : "sm:grid-cols-3"}`}>
                {b.items.map((k, j) => (
                  <li key={j} className="flex items-start gap-2">
                    <span
                      className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white"
                      style={{ background: TONES[k.tone ?? "navy"].dot, ...(k.num === undefined ? { height: 12, minWidth: 12, marginTop: 6 } : {}) }}
                    >
                      {k.num}
                    </span>
                    <span>{k.label}</span>
                  </li>
                ))}
              </ul>
            );
          default:
            return <Fragment key={i} />;
        }
      })}
    </div>
  );
}

/** The blocks before the appendix (which starts on a new page). */
export const beforeAppendix = (blocks: Block[]) => {
  const at = blocks.findIndex((b) => b.t === "break");
  return at < 0 ? blocks : blocks.slice(0, at);
};
