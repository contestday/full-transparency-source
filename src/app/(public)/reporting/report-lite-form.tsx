"use client";

import { useEffect, useState } from "react";
import { Button, Card, cn, Notice } from "@/components/ui";
import { JOURNEY_MAX_DAYS } from "@/lib/report-journeys";
import { deleteSavedReport, listSavedReports, parseDraftFile, type ReportDraft, type SavedReport } from "@/lib/report-draft";
import type { SampleReport } from "@/lib/sample-report-types";
import { fmtDateTime } from "@/lib/format";
import { JourneysReportForm } from "./journeys-form";
import { StaysReportForm } from "./stays-form";

const KINDS = [
  { id: "stays", title: "Stays in chosen places", text: "Every stay in one or more places, each with its own area and dates. Any length of time." },
  {
    id: "journeys",
    title: "Every journey and stay",
    text: `Everywhere on chosen dates: every stay and every recorded position while travelling. Up to ${JOURNEY_MAX_DAYS} days at a time.`,
  },
] as const;
type Kind = (typeof KINDS)[number]["id"];

const kindLabel = (k: Kind) => (k === "stays" ? "Stays in chosen places" : "Every journey and stay");

/** Report Lite: start from a sample, a saved report or a report file, or from scratch; then fill it in. */
export function ReportLiteForm({ samples, openSample }: { samples: SampleReport[]; openSample?: string }) {
  // A link from admin (?sample=id) opens that sample.
  const linked = openSample ? samples.find((x) => x.id === openSample) : undefined;
  const [kind, setKind] = useState<Kind>(linked?.draft.kind ?? "stays");
  const [loaded, setLoaded] = useState<{ n: number; draft?: ReportDraft; savedId: string | null; auto: boolean; sample?: SampleReport }>({
    n: 0,
    draft: linked?.draft,
    savedId: null,
    auto: !!linked,
    sample: linked,
  });
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [staff, setStaff] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  // Saved reports live in this browser only, so they are read after the page loads.
  useEffect(() => {
    void Promise.resolve().then(() => setSaved(listSavedReports()));
    fetch("/api/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { staff?: boolean }) => setStaff(!!b.staff))
      .catch(() => {});
  }, []);

  function open(draft: ReportDraft, savedId: string | null = null, sample?: SampleReport) {
    setKind(draft.kind);
    setLoaded((l) => ({ n: l.n + 1, draft, savedId, auto: true, sample }));
    setTimeout(() => document.getElementById("report-form")?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  async function openFile(file: File | undefined) {
    setFileError(null);
    if (!file) return;
    try {
      open(parseDraftFile(await file.text()));
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "Could not open that file.");
    }
  }

  const onSaved = (id: string) => {
    setSaved(listSavedReports());
    setLoaded((l) => ({ ...l, savedId: id }));
  };

  return (
    <div className="space-y-8">
      {samples.length > 0 && (
        <section className="space-y-3" aria-labelledby="samples">
          <div className="space-y-2">
            <h2 id="samples" className="text-xl font-bold">
              Start from a sample report
            </h2>
            <p className="text-sm text-muted">
              Open one to see it made from the record, then add your own words, change anything, and download it as your report.
            </p>
            <Notice tone="blue">
              You can review, change, save and download any sample as your own report. Your changes don&apos;t alter the sample: to come back to your version
              later, save it in your browser or download the report file.
            </Notice>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {samples.map((s) => (
              <li key={s.id}>
                <Card className="flex h-full flex-col gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">{kindLabel(s.draft.kind)}</p>
                  <div>
                    <h3 className="font-semibold">{s.title}</h3>
                    <p className="text-sm">{s.subtitle}</p>
                  </div>
                  <p className="text-sm text-muted">{s.description}</p>
                  <div className="mt-auto pt-1">
                    <Button size="sm" onClick={() => open(s.draft, null, s)}>
                      Use this sample
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="saved">
        <h2 id="saved" className="text-xl font-bold">
          Your saved reports
        </h2>
        {saved.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border bg-white">
            {saved.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="min-w-0 text-sm">
                  <span className="block font-semibold">{s.draft.title.trim() || "Untitled report"}</span>
                  <span className="text-muted">
                    {kindLabel(s.draft.kind)} · saved {fmtDateTime(s.savedAt)}
                  </span>
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => open(s.draft, s.id)}>
                    Open
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (confirm(`Delete "${s.draft.title.trim() || "Untitled report"}" from this browser?`)) {
                        deleteSavedReport(s.id);
                        setSaved(listSavedReports());
                      }
                    }}
                  >
                    Delete
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Reports you save in this browser appear here, to change and download again.</p>
        )}
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-accent">
          <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => void openFile(e.target.files?.[0])} />
          Open a report file
        </label>
        {fileError && <Notice tone="red">{fileError}</Notice>}
      </section>

      <section id="report-form" className="space-y-3" aria-labelledby="lite-kind">
        <h2 id="lite-kind" className="text-xl font-bold">
          What kind of report?
        </h2>
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-labelledby="lite-kind">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={kind === k.id}
              onClick={() => {
                if (k.id === kind) return;
                setKind(k.id);
                setLoaded((l) => ({ n: l.n + 1, savedId: null, auto: false }));
              }}
              className={cn(
                "space-y-1 rounded-xl border-2 bg-white p-4 text-left",
                kind === k.id ? "border-accent shadow-[0_0_0_3px_rgb(36_90_214/15%)]" : "border-border hover:bg-sky",
              )}
            >
              <span className="block font-semibold">{k.title}</span>
              <span className="block text-sm text-muted">{k.text}</span>
            </button>
          ))}
        </div>
      </section>
      {kind === "stays" ? (
        <StaysReportForm
          key={loaded.n}
          initial={loaded.draft?.kind === "stays" ? loaded.draft : undefined}
          savedId={loaded.savedId}
          onSaved={onSaved}
          staff={staff}
          sample={staff ? loaded.sample : undefined}
          autoPrepare={loaded.auto}
        />
      ) : (
        <JourneysReportForm
          key={loaded.n}
          initial={loaded.draft?.kind === "journeys" ? loaded.draft : undefined}
          savedId={loaded.savedId}
          onSaved={onSaved}
          staff={staff}
          sample={staff ? loaded.sample : undefined}
          autoPrepare={loaded.auto}
        />
      )}
    </div>
  );
}
