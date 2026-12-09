"use client";

import { useState } from "react";
import { ReportDownloads } from "@/components/report-downloads";
import { TitleFields, titleProblem } from "./title-fields";
import { Button, Card, cn, Field, Input, Notice, Textarea } from "@/components/ui";
import { LITE_REASON_MAX, LITE_REASON_MIN, type ReportSubject } from "@/lib/report-lite";
import {
  JOURNEY_MAX_DAYS,
  journeyDayLines,
  journeyFingerprintInput,
  journeyPeriodText,
  journeyReportCsv,
  journeyReportHtml,
  journeyReportText,
  journeySummary,
  positionsDuringStays,
  recordWhat,
  type JourneyRecord,
  type JourneyReport,
} from "@/lib/report-journeys";
import { fmtDate, fmtTime } from "@/lib/format";

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => isoDay(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000);
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

const Step = ({ n, id, children }: { n: number; id: string; children: React.ReactNode }) => (
  <h2 id={id} className="flex items-center gap-2 text-xl font-bold">
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-navy text-sm text-white">{n}</span> {children}
  </h2>
);

/** Journeys report: every stay and travel position on up to 7 chosen days. */
export function JourneysReportForm() {
  const [from, setFrom] = useState(() => addDays(todayKey(), -(JOURNEY_MAX_DAYS - 1)));
  const [days, setDays] = useState(JOURNEY_MAX_DAYS);
  const [reason, setReason] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<JourneyReport | null>(null);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(from) ? addDays(from, days - 1) : "";
  const changed = () => setReport(null);

  async function prepare() {
    setError(null);
    if (!to) return setError("Choose the first day.");
    const named = titleProblem(title, subtitle);
    if (named) return setError(named);
    if (reason.trim().length < LITE_REASON_MIN) return setError("Say why you are reporting, in your own words.");
    setBusy(true);
    try {
      const res = await fetch("/api/public/report-lite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "journeys", from, to }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        records?: JourneyRecord[];
        intervalMinutes?: number | null;
        subject?: ReportSubject | null;
        error?: string;
      };
      if (!res.ok || !body.records) throw new Error(body.error ?? "Could not prepare the report. Please try again.");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(journeyFingerprintInput({ from, to, records: body.records })));
      setReport({
        title: title.trim(),
        subtitle: subtitle.trim(),
        reason: reason.trim(),
        from,
        to,
        records: body.records,
        intervalMinutes: body.intervalMinutes ?? undefined,
        preparedAt: new Date().toISOString(),
        site: location.origin,
        subject: body.subject ?? null,
        fingerprint: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(""),
      });
      setTimeout(() => document.getElementById("journey-report")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the report.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="j-dates">
        <Step n={1} id="j-dates">
          The dates
        </Step>
        <Notice tone="blue">
          Up to {JOURNEY_MAX_DAYS} days at a time. This lists every stay and every recorded position while travelling, anywhere, so a longer period would be too
          intrusive to print. For longer periods, use a stays report for chosen places.
        </Notice>
        <div className="flex flex-wrap items-end gap-4">
          <Field label="First day" htmlFor="j-from">
            <Input
              id="j-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                changed();
              }}
            />
          </Field>
          <div className="space-y-1">
            <p className="text-sm font-medium">How many days</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="How many days">
              {[...Array(JOURNEY_MAX_DAYS).keys()]
                .map((i) => i + 1)
                .map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={days === n}
                    onClick={() => {
                      setDays(n);
                      changed();
                    }}
                    className={cn(
                      "h-10 min-w-10 rounded-full border px-3 text-sm font-semibold tabular-nums",
                      days === n ? "border-accent bg-accent text-white" : "border-border bg-white hover:bg-sky",
                    )}
                  >
                    {n}
                  </button>
                ))}
            </div>
          </div>
        </div>
        {to && <p className="text-sm font-semibold">{journeyPeriodText({ from, to })}</p>}
      </section>

      <section className="space-y-3" aria-labelledby="j-why">
        <Step n={2} id="j-why">
          Title and why
        </Step>
        <TitleFields
          id="j"
          title={title}
          subtitle={subtitle}
          onTitle={(v) => {
            setTitle(v);
            changed();
          }}
          onSubtitle={(v) => {
            setSubtitle(v);
            changed();
          }}
        />
        <Field
          label="Why you are making this report, in your own words"
          htmlFor="j-reason"
          hint="This goes at the top of the report exactly as you write it. The site never writes it for you."
        >
          <Textarea
            id="j-reason"
            rows={6}
            maxLength={LITE_REASON_MAX}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              changed();
            }}
          />
        </Field>
      </section>

      <section className="space-y-3" aria-labelledby="j-prepare">
        <Step n={3} id="j-prepare">
          Prepare the report
        </Step>
        {error && <Notice tone="red">{error}</Notice>}
        <Button onClick={prepare} disabled={busy}>
          {busy ? "Preparing…" : "Prepare the report"}
        </Button>
      </section>

      {report && (
        <section id="journey-report" className="space-y-4" aria-labelledby="j-report-title">
          <h2 id="j-report-title" className="text-xl font-bold">
            Your report
          </h2>
          <Card className="space-y-4">
            <div>
              <p className="text-lg font-bold">{report.title}</p>
              {report.subtitle && <p className="text-muted">{report.subtitle}</p>}
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-muted">Why this report is being made</p>
              <p className="whitespace-pre-line">{report.reason}</p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-muted">Summary</p>
              <ul className="space-y-1 text-sm">
                {journeySummary(report).map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          </Card>
          <div className="space-y-2">
            <ReportDownloads
              title={report.title || "Report"}
              fileTitle={report.title}
              base="journeys-report"
              text={() => journeyReportText(report)}
              html={() => journeyReportHtml(report)}
              csv={{
                label: "Every position (.csv)",
                base: `journeys-${report.from}-to-${report.to}`,
                text: () => journeyReportCsv(report),
                title: report.title && `${report.title} - every position`,
              }}
            />
            <p className="text-xs text-muted">Nothing is sent anywhere by the site. You send the report yourself to whoever you choose.</p>
          </div>
          <details className="rounded-lg border border-border bg-white p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">Day by day</summary>
            <div className="mt-3 space-y-4">
              {journeyDayLines(report).map((d) => (
                <div key={d.day}>
                  <p className="text-sm font-bold">{fmtDate(`${d.day}T12:00:00Z`, { dateStyle: "full" })}</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {d.lines.map((l, i) => (
                      <li key={i} className={l.includes("  Stay: ") ? "" : "text-muted"}>
                        {l}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {!report.records.length && <p className="text-sm text-muted">Nothing recorded on these dates.</p>}
            </div>
          </details>
          <details className="rounded-lg border border-border bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold">Appendix: every recorded position ({report.records.length})</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="py-1 pr-2">When</th>
                    <th className="py-1 pr-2">What</th>
                    <th className="py-1 pr-2">Place</th>
                    <th className="py-1">Position</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const during = positionsDuringStays(report.records);
                    return report.records.map((x, i) => (
                      <tr key={i} className="border-b border-border/60 align-top">
                        <td className="py-1 pr-2">
                          {fmtDate(x.at)} {fmtTime(x.at)}
                          {x.until ? `–${fmtTime(x.until)}` : ""}
                        </td>
                        <td className="py-1 pr-2">{recordWhat(x, during)}</td>
                        <td className="py-1 pr-2">{x.place || "Position only"}</td>
                        <td className="py-1">
                          {x.lat.toFixed(5)}, {x.lng.toFixed(5)}
                          {x.cell_m ? ` (±${x.cell_m / 2} m)` : ""}
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
