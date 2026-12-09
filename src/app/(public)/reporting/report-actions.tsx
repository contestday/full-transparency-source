"use client";

import { useState } from "react";
import { Button, Field, Input, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/client-api";
import { titleFileName } from "@/lib/file-name";
import { draftFileText, saveReport, type ReportDraft } from "@/lib/report-draft";
import { SAMPLE_DESCRIPTION_MAX, SAMPLE_SUBTITLE_MAX, SAMPLE_TITLE_MAX, type SampleReport } from "@/lib/sample-report-types";

/**
 * Keep the report to change it later: in this browser, or as a report file
 * to open on any device. Signed in as me, also save its set-up as a sample.
 */
export function ReportActions({
  draft,
  savedId,
  onSaved,
  staff,
  sample: openSample,
}: {
  /** The sample this report was opened from: I can save changes back to it. */
  sample?: SampleReport;
  draft: ReportDraft;
  savedId: string | null;
  onSaved: (id: string) => void;
  staff: boolean;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [sample, setSample] = useState<{ title: string; subtitle: string; description: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save() {
    const id = saveReport(draft, savedId);
    if (!id) return setMessage("This browser won't keep it (private browsing, or storage is off). Download the report file instead.");
    onSaved(id);
    setMessage(
      `Saved in this browser at ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}. Open it again from "Your saved reports" at the top of this page.`,
    );
  }

  function downloadFile() {
    const blob = new Blob([draftFileText(draft)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = titleFileName(`${draft.title.trim() || "Report"} (report file)`, "json");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMessage('Report file downloaded. Open it with "Open a report file" at the top of this page, on any device, to change the report.');
  }

  async function updateSample() {
    if (!openSample) return;
    if (!draft.title.trim() || !draft.subtitle.trim()) return setError("Give the report a title and subtitle first: they become the sample's.");
    if (!confirm(`Replace the sample "${openSample.title}" with this set-up? Everyone who opens it from now on gets the new version.`)) return;
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/sample-reports", {
        method: "PATCH",
        json: { item: { id: openSample.id, title: draft.title.trim(), subtitle: draft.subtitle.trim(), description: openSample.description, draft } },
      });
      setMessage("Changes saved to the sample. Everyone who opens it now gets this version (reload the page to see the card's new title).");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the changes");
    } finally {
      setBusy(false);
    }
  }

  async function saveSample() {
    if (!sample) return;
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/sample-reports", { method: "POST", json: { ...sample, draft } });
      setSample(null);
      setMessage("Saved as a sample report. Reload the page to see it at the top for everyone.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the sample");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-sky/40 p-3">
      <p className="text-sm font-semibold">Keep this report to change it later</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={save}>
          {savedId ? "Save changes in this browser" : "Save in this browser"}
        </Button>
        <Button type="button" variant="secondary" onClick={downloadFile}>
          Download report file
        </Button>
        {staff && openSample && (
          <Button type="button" disabled={busy} onClick={updateSample}>
            {busy ? "Saving…" : `Save changes to the sample "${openSample.title}"`}
          </Button>
        )}
        {staff && !sample && (
          <Button type="button" variant="secondary" onClick={() => setSample({ title: draft.title, subtitle: draft.subtitle, description: "" })}>
            Save as a sample report
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Saved reports keep your places, dates, words and the stays you left out, not the record itself: opening one makes the report again from the record as it
        is then.
      </p>
      {message && <Notice tone="green">{message}</Notice>}
      {error && !sample && <Notice tone="red">{error}</Notice>}
      {staff && sample && (
        <div className="space-y-2 rounded-lg border border-border bg-white p-3">
          <p className="text-sm font-semibold">Save as a sample report (shown to everyone on this page)</p>
          <p className="text-xs text-muted">The places, areas, dates and any stays left out are saved. Your own words are not: people add theirs.</p>
          <Field label="Title" htmlFor="sample-title" hint="Also the downloaded file's name.">
            <Input id="sample-title" value={sample.title} maxLength={SAMPLE_TITLE_MAX} onChange={(e) => setSample({ ...sample, title: e.target.value })} />
          </Field>
          <Field label="Subtitle" htmlFor="sample-subtitle">
            <Input
              id="sample-subtitle"
              value={sample.subtitle}
              maxLength={SAMPLE_SUBTITLE_MAX}
              onChange={(e) => setSample({ ...sample, subtitle: e.target.value })}
            />
          </Field>
          <Field label="Description" htmlFor="sample-description" hint="On the sample's card: what it shows and when to use it.">
            <Textarea
              id="sample-description"
              rows={2}
              value={sample.description}
              maxLength={SAMPLE_DESCRIPTION_MAX}
              onChange={(e) => setSample({ ...sample, description: e.target.value })}
            />
          </Field>
          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={saveSample}>
              {busy ? "Saving…" : "Save the sample"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setSample(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
