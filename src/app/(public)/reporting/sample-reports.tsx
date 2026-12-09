import { Card } from "@/components/ui";
import { SAMPLE_REPORT_TYPES, sampleSizeText, type SampleReport } from "@/lib/sample-report-types";

/** Finished reports made with this page, uploaded by me, for anyone to look at before making their own. */
export function SampleReports({ items }: { items: SampleReport[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="sample-reports" className="space-y-3">
      <div>
        <h2 id="sample-reports" className="text-xl font-bold">
          Sample reports
        </h2>
        <p className="text-sm text-muted">Real reports made with this page from the published record, so you can see what you will get.</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((r) => {
          const href = `/api/public/sample-reports/${r.id}`;
          return (
            <li key={r.id}>
              <Card className="flex h-full flex-col gap-2">
                <div>
                  <h3 className="font-semibold">{r.title}</h3>
                  {r.subtitle && <p className="text-sm">{r.subtitle}</p>}
                </div>
                {r.description && <p className="text-sm text-muted">{r.description}</p>}
                <p className="text-xs text-muted">
                  {SAMPLE_REPORT_TYPES[r.ext].label}, {sampleSizeText(r.size_bytes)}
                </p>
                <div className="mt-auto flex flex-wrap gap-3 pt-1 text-sm font-semibold">
                  {r.ext === "pdf" && (
                    <a href={href} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                      View
                    </a>
                  )}
                  <a href={r.ext === "pdf" ? `${href}?download=1` : href} download={r.file_name} className="text-accent hover:underline">
                    Download
                  </a>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
