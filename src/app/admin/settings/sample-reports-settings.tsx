"use client";

import { useRef, useState } from "react";
import { Button, Card, Field, Input, Notice, Textarea } from "@/components/ui";
import { api } from "@/lib/client-api";
import { SAMPLE_REPORT_MAX, SAMPLE_REPORT_TYPES, sampleSizeText, type SampleReport } from "@/lib/sample-report-types";

/** Sample reports: files made with Make a report, uploaded here for anyone to download from that page. */
export function SampleReportsSettings({ initial }: { initial: SampleReport[] }) {
  const [items, setItems] = useState(initial);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<SampleReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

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

  async function upload() {
    if (!file) return setError("Choose a file");
    if (!title.trim()) return setError("Give it a title");
    if (!subtitle.trim()) return setError("Give it a subtitle");
    if (!description.trim()) return setError("Give it a description");
    const form = new FormData();
    form.set("file", file);
    form.set("title", title);
    form.set("subtitle", subtitle);
    form.set("description", description);
    const ok = await run(() => api("/api/admin/sample-reports", { method: "POST", body: form }));
    if (ok) {
      setTitle("");
      setSubtitle("");
      setDescription("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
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
          Make a report on the Make a report page, download it, then upload it here. Anyone can view or download these from that page. Search engines are not
          sent to them. PDF, Word (.doc), text or CSV, up to 4 MB each, at most {SAMPLE_REPORT_MAX}.
        </p>
      </div>

      {items.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded border border-slate-200">
          {items.map((r, i) => (
            <li key={r.id} className="space-y-2 p-3">
              {editing?.id === r.id ? (
                <div className="space-y-2">
                  <Field label="Title" htmlFor="sr-edit-title">
                    <Input id="sr-edit-title" value={editing.title} maxLength={120} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
                  </Field>
                  <Field label="Subtitle" htmlFor="sr-edit-subtitle">
                    <Input
                      id="sr-edit-subtitle"
                      value={editing.subtitle ?? ""}
                      maxLength={200}
                      onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                    />
                  </Field>
                  <Field label="Description" htmlFor="sr-edit-desc">
                    <Textarea
                      id="sr-edit-desc"
                      rows={2}
                      value={editing.description}
                      maxLength={400}
                      onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button
                      disabled={busy}
                      onClick={async () => {
                        const { id, title, subtitle = "", description } = editing;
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
                    {r.subtitle && <p className="text-sm">{r.subtitle}</p>}
                    {r.description && <p className="text-sm text-muted">{r.description}</p>}
                    <p className="text-xs text-muted">
                      {SAMPLE_REPORT_TYPES[r.ext].label}, {sampleSizeText(r.size_bytes)}, {r.file_name}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      className="rounded border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-50"
                      href={`/api/public/sample-reports/${r.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View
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
                        if (confirm(`Remove "${r.title}"? The file is deleted and can't be got back.`))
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

      {items.length < SAMPLE_REPORT_MAX && (
        <div className="space-y-3 rounded border border-dashed border-slate-300 p-3">
          <h3 className="font-medium">Upload a sample report</h3>
          <Field label="File" htmlFor="sr-file">
            <input
              id="sr-file"
              ref={fileInput}
              type="file"
              accept=".pdf,.doc,.txt,.csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block text-sm"
            />
          </Field>
          <Field label="Title" htmlFor="sr-title" hint="The downloaded file is named after it.">
            <Input
              id="sr-title"
              value={title}
              maxLength={120}
              placeholder="For example: Stays at one place for a month"
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="Subtitle" htmlFor="sr-subtitle">
            <Input
              id="sr-subtitle"
              value={subtitle}
              maxLength={200}
              placeholder="For example: The Rising Sun, 9 November to 8 December"
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </Field>
          <Field label="Description" htmlFor="sr-desc">
            <Textarea
              id="sr-desc"
              rows={2}
              value={description}
              maxLength={400}
              placeholder="What it shows: the places, dates or days"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Button disabled={busy} onClick={upload}>
            {busy ? "Uploading…" : "Upload"}
          </Button>
        </div>
      )}
      {error && <Notice tone="red">{error}</Notice>}
    </Card>
  );
}
