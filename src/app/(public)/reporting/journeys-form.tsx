"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LazyMap, type MapFeature } from "@/components/map-lazy";
import { ReportDownloads } from "@/components/report-downloads";
import { beforeAppendix, ReportDocView } from "@/components/report-doc-view";
import { Button, Card, cn, Field, Input, Notice, Textarea } from "@/components/ui";
import { LITE_REASON_MAX, LITE_REASON_MIN, type ReportSubject } from "@/lib/report-lite";
import {
  JOURNEY_MAX_DAYS,
  journeyFingerprintInput,
  journeyMapSpec,
  journeyPeriodText,
  journeyReportCsv,
  journeyReportDoc,
  journeyReportText,
  journeyStayPins,
  positionsDuringStays,
  recordKey,
  recordWhat,
  type JourneyRecord,
  type JourneyReport,
} from "@/lib/report-journeys";
import { renderReportMap } from "@/lib/report-map";
import type { JourneysDraft } from "@/lib/report-draft";
import { fmtDate, fmtTime } from "@/lib/format";
import { ReportActions } from "./report-actions";
import type { SampleReport } from "@/lib/sample-report-types";
import { Step } from "./step";
import { TitleFields, titleProblem } from "./title-fields";

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => isoDay(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000);
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

interface Found {
  key: string;
  from: string;
  to: string;
  records: JourneyRecord[];
  intervalMinutes?: number;
  subject: ReportSubject | null;
  preparedAt: string;
}

/**
 * Journeys report: every stay and travel position on up to 7 chosen days.
 * The dates, title, words and which records are in it stay editable after
 * it is prepared.
 */
export function JourneysReportForm({
  initial,
  savedId,
  onSaved,
  staff,
  autoPrepare,
  sample,
}: {
  /** The sample this was opened from (only for me, to save changes to it). */
  sample?: SampleReport;
  initial?: JourneysDraft;
  savedId: string | null;
  onSaved: (id: string) => void;
  staff: boolean;
  autoPrepare?: boolean;
}) {
  const [from, setFrom] = useState(() => initial?.from ?? addDays(todayKey(), -(JOURNEY_MAX_DAYS - 1)));
  const [days, setDays] = useState(initial?.days ?? JOURNEY_MAX_DAYS);
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [subtitle, setSubtitle] = useState(initial?.subtitle ?? "");
  const [excluded, setExcluded] = useState<string[]>(initial?.excluded ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [fingerprint, setFingerprint] = useState<string | undefined>();
  const mapCache = useRef<{ key: string; src: string | null } | null>(null);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(from) ? addDays(from, days - 1) : "";
  const key = `${from}|${to}`;
  const stale = !!found && found.key !== key;

  async function prepare() {
    setError(null);
    if (!to) return setError("Choose the first day.");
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
      setFound({
        key,
        from,
        to,
        records: body.records,
        intervalMinutes: body.intervalMinutes ?? undefined,
        subject: body.subject ?? null,
        preparedAt: new Date().toISOString(),
      });
      setTimeout(() => document.getElementById("journey-report")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the report.");
    } finally {
      setBusy(false);
    }
  }

  const started = useRef(false);
  useEffect(() => {
    if (autoPrepare && !started.current && to) {
      started.current = true;
      void prepare();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrepare]);

  const report = useMemo<JourneyReport | null>(
    () =>
      found && {
        title: title.trim(),
        subtitle: subtitle.trim(),
        reason: reason.trim(),
        from: found.from,
        to: found.to,
        records: found.records,
        excluded,
        intervalMinutes: found.intervalMinutes,
        preparedAt: found.preparedAt,
        site: typeof location === "undefined" ? "" : location.origin,
        subject: found.subject,
        fingerprint,
      },
    [found, title, subtitle, reason, excluded, fingerprint],
  );

  const fpInput = report ? journeyFingerprintInput(report) : null;
  useEffect(() => {
    if (!fpInput) return;
    let live = true;
    void crypto.subtle.digest("SHA-256", new TextEncoder().encode(fpInput)).then((d) => {
      if (live) setFingerprint([...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""));
    });
    return () => {
      live = false;
    };
  }, [fpInput]);

  const draft: JourneysDraft = { kind: "journeys", title, subtitle, reason, from, days, excluded };
  const blocked = !report
    ? null
    : stale
      ? "You've changed the dates. Update the report before downloading it."
      : (titleProblem(title, subtitle) ??
        (reason.trim().length < LITE_REASON_MIN ? "Say why you are reporting, in your own words, before downloading it." : null));

  async function mapImage(r: JourneyReport) {
    const spec = journeyMapSpec(r);
    const k = JSON.stringify(spec);
    if (mapCache.current?.key !== k) mapCache.current = { key: k, src: await renderReportMap(spec) };
    return mapCache.current.src;
  }

  const features = useMemo<MapFeature[]>(() => {
    if (!report || stale) return [];
    const spec = journeyMapSpec(report);
    return [
      ...spec.dots.map((d) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [d.lng, d.lat] },
        properties: { color: d.color, size: 4 },
      })),
      ...journeyStayPins(report).map((p) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [p.record.lng, p.record.lat] },
        properties: { color: "#142B49", size: 11, num: p.num, label: `${p.num}. ${fmtTime(p.record.at)} ${p.record.place}` },
      })),
    ];
  }, [report, stale]);

  const during = useMemo(() => positionsDuringStays(found?.records ?? []), [found]);
  const ex = new Set(excluded);
  const toggle = (x: JourneyRecord) => setExcluded((l) => (l.includes(recordKey(x)) ? l.filter((k) => k !== recordKey(x)) : [...l, recordKey(x)]));
  const byDay = useMemo(() => {
    const m = new Map<string, JourneyRecord[]>();
    for (const x of found?.records ?? []) {
      const k = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(x.at));
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return [...m];
  }, [found]);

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
            <Input id="j-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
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
                    onClick={() => setDays(n)}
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
        <TitleFields id="j" title={title} subtitle={subtitle} onTitle={setTitle} onSubtitle={setSubtitle} />
        <Field
          label="Why you are making this report, in your own words"
          htmlFor="j-reason"
          hint="This goes near the top of the report exactly as you write it. The site never writes it for you."
        >
          <Textarea id="j-reason" rows={6} maxLength={LITE_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </section>

      <section className="space-y-3" aria-labelledby="j-prepare">
        <Step n={3} id="j-prepare">
          {found ? "Update the report" : "Prepare the report"}
        </Step>
        {stale && <Notice tone="amber">You&apos;ve changed the dates. Update the report to find the records again.</Notice>}
        {found && !stale && <p className="text-sm text-muted">Your words, titles and the records you leave out change the report straight away.</p>}
        {error && <Notice tone="red">{error}</Notice>}
        <Button onClick={prepare} disabled={busy || (!!found && !stale)}>
          {busy ? "Preparing…" : found ? "Update the report" : "Prepare the report"}
        </Button>
      </section>

      {report && (
        <section id="journey-report" className={cn("space-y-4", stale && "opacity-60")} aria-labelledby="j-report-title">
          <h2 id="j-report-title" className="text-xl font-bold">
            Your report
          </h2>
          {features.length > 0 && (
            <LazyMap features={features} fit className="h-72 w-full rounded-lg" ariaLabel="Stays (numbered) and positions while travelling" />
          )}
          <Card>
            <ReportDocView blocks={beforeAppendix(journeyReportDoc(report))} />
          </Card>
          <div className="space-y-2">
            <ReportDownloads
              title={report.title || "Report"}
              fileTitle={report.title}
              base="journeys-report"
              blocked={blocked}
              text={() => journeyReportText(report)}
              doc={async () => journeyReportDoc(report, await mapImage(report))}
              csv={{
                label: "Every position (.csv)",
                base: `journeys-${report.from}-to-${report.to}`,
                text: () => journeyReportCsv(report),
                title: report.title && `${report.title} - every position`,
              }}
            />
            <p className="text-xs text-muted">The PDF and Word files include the map. Nothing is sent anywhere by the site: you send the report yourself.</p>
          </div>
          <ReportActions draft={draft} savedId={savedId} onSaved={onSaved} staff={staff} sample={sample} />

          <details className="rounded-lg border border-border bg-white p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              Appendix: every record ({report.records.length}). Untick a record to leave it out.
            </summary>
            <p className="mt-2 text-xs text-muted">Records you leave out are still listed at the end of the report, marked as left out by you.</p>
            <div className="mt-3 space-y-4">
              {byDay.map(([k, list]) => (
                <div key={k} className="space-y-1">
                  <p className="text-sm font-semibold">{fmtDate(`${k}T12:00:00Z`, { dateStyle: "full" })}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                      <thead>
                        <tr className="bg-navy text-white">
                          <th className="px-2 py-1">In</th>
                          <th className="px-2 py-1">Time</th>
                          <th className="px-2 py-1">What</th>
                          <th className="px-2 py-1">Place</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((x) => {
                          const out = ex.has(recordKey(x));
                          return (
                            <tr
                              key={recordKey(x)}
                              className={cn(
                                "border-b border-slate-200",
                                out && "text-slate-400 line-through",
                                !out && x.kind === "visit" && "bg-[#E8EEF6] font-semibold",
                              )}
                            >
                              <td className="px-2 py-1">
                                <input
                                  type="checkbox"
                                  checked={!out}
                                  disabled={stale}
                                  onChange={() => toggle(x)}
                                  aria-label={`${out ? "Put back" : "Leave out"} the record at ${fmtTime(x.at)}`}
                                />
                              </td>
                              <td className="px-2 py-1">
                                {fmtTime(x.at)}
                                {x.until ? ` to ${fmtTime(x.until)}` : ""}
                              </td>
                              <td className="px-2 py-1">{recordWhat(x, during)}</td>
                              <td className="px-2 py-1">{x.place || `${x.lat.toFixed(4)}, ${x.lng.toFixed(4)}`}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
