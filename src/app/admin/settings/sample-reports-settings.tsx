"use client";

import { useState } from "react";
import { Button, Card, Field, Input, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/client-api";
import { SAMPLE_DESCRIPTION_MAX, SAMPLE_REPORT_MAX, SAMPLE_SUBTITLE_MAX, SAMPLE_TITLE_MAX, type SampleReport } from "@/lib/sample-report-types";

/** Sample reports: set-ups anyone can open in Make a report, add their own words to and download. */
export function SampleReportsSettings({ initial }: { initial: SampleReport[] }) {
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<SampleReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<{ items: SampleReport[] }>) {
    setBusy(true);
    setError(null);
    try {
      setItems((await fn()).items);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const move = (i: number, by: number) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    return run(() => api("/api/admin/sample-reports", { method: "PATCH", json: { order: ids } }));
  };

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="text-lg font-semibold">Sample reports</h2>
        <p className="text-sm text-muted">
          To add one: make a report on{" "}
          <a href="/reporting" className="font-semibold text-accent hover:underline">
            Make a report
          </a>{" "}
          while signed in, then press &quot;Save as a sample report&quot; under it. Its places, areas, dates and title are saved, not your words. Anyone can
          open it there, add their own words and download it, made from the record as it is then. At most {SAMPLE_REPORT_MAX}.
        </p>
      </div>
      {!items.length && <p className="text-sm text-muted">No sample reports yet.</p>}
      {items.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded border border-slate-200">
          {items.map((r, i) => (
            <li key={r.id} className="space-y-2 p-3">
              {editing?.id === r.id ? (
                <div className="space-y-2">
                  <Field label="Title" htmlFor="sr-edit-title">
                    <Input
                      id="sr-edit-title"
                      value={editing.title}
                      maxLength={SAMPLE_TITLE_MAX}
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    />
                  </Field>
                  <Field label="Subtitle" htmlFor="sr-edit-subtitle">
                    <Input
                      id="sr-edit-subtitle"
                      value={editing.subtitle}
                      maxLength={SAMPLE_SUBTITLE_MAX}
                      onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                    />
                  </Field>
                  <Field label="Description" htmlFor="sr-edit-desc">
                    <Textarea
                      id="sr-edit-desc"
                      rows={2}
                      value={editing.description}
                      maxLength={SAMPLE_DESCRIPTION_MAX}
                      onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button
                      disabled={busy}
                      onClick={async () => {
                        const { id, title, subtitle, description } = editing;
                        if (await run(() => api("/api/admin/sample-reports", { method: "PATCH", json: { item: { id, title, subtitle, description } } })))
                          setEditing(null);
                      }}
                    >
                      Save
                    </Button>
                    <Button variant="secondary" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <p className="font-medium">{r.title}</p>
                    <p className="text-sm">{r.subtitle}</p>
                    <p className="text-sm text-muted">{r.description}</p>
                    <p className="text-xs text-muted">
                      {r.draft.kind === "stays"
                        ? `Stays: ${r.draft.places.map((p) => p.name).join(", ")}`
                        : `Journeys: ${r.draft.days} ${r.draft.days === 1 ? "day" : "days"} from ${r.draft.from}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      className="rounded border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50"
                      href={`/reporting?sample=${encodeURIComponent(r.id)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                    <Button variant="secondary" disabled={busy} onClick={() => setEditing(r)}>
                      Edit
                    </Button>
                    <Button variant="secondary" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${r.title} up`}>
                      Up
                    </Button>
                    <Button variant="secondary" disabled={busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${r.title} down`}>
                      Down
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Remove the sample "${r.title}"?`))
                          void run(() => api(`/api/admin/sample-reports?id=${encodeURIComponent(r.id)}`, { method: "DELETE" }));
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <Notice tone="red">{error}</Notice>}
    </Card>
  );
}
