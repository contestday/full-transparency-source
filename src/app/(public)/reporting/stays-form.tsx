"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AddressSearch } from "@/components/address-search";
import { LazyMap, type MapFeature } from "@/components/map-lazy";
import { DateRangePicker } from "@/components/date-range-picker";
import { ReportDownloads } from "@/components/report-downloads";
import { beforeAppendix, ReportDocView } from "@/components/report-doc-view";
import { Button, Card, cn, Field, Input, Notice, Textarea } from "@/components/ui";
import type { GeocodeResult } from "@/lib/geocode";
import { RANGE_PRESETS, type DateRange } from "@/lib/report-range";
import {
  areaText,
  closenessCounts,
  hasReason,
  includedStays,
  isLeftOut,
  LITE_DEFAULT_RADIUS_M,
  LITE_MAX_PLACES,
  LITE_RADII,
  LITE_REASON_MAX,
  liteFingerprintInput,
  placeRings,
  positionText,
  reportLiteCsv,
  reportLiteDoc,
  reportLiteMapSpec,
  reportLiteText,
  stayDistance,
  type LitePlace,
  type LiteReport,
  type LiteStay,
  type ReportSubject,
} from "@/lib/report-lite";
import { closeness, metresText, TONES } from "@/lib/report-doc";
import { renderReportMap } from "@/lib/report-map";
import type { StaysDraft } from "@/lib/report-draft";
import { durationText } from "@/lib/area-visits";
import { fmtDateTime } from "@/lib/format";
import { ReportActions } from "./report-actions";
import type { SampleReport } from "@/lib/sample-report-types";
import { Step } from "./step";
import { TitleFields, titleProblem } from "./title-fields";

/** What decides which stays are found: a change here needs the report updating. */
const setupKey = (places: LitePlace[]) => JSON.stringify(places.map((p) => [p.lat, p.lng, p.radius_m, p.radius_m === null ? p.boundary : null, p.from, p.to]));

const dmy = (d: string) => d.split("-").reverse().join("/");

/** Find a place, choose its area and dates, and name it. Also edits a place already in the report. */
function PlaceEditor({ initial, onDone, onCancel, first }: { initial?: LitePlace; onDone: (p: LitePlace) => void; onCancel?: () => void; first: boolean }) {
  const [found, setFound] = useState<GeocodeResult | null>(() =>
    initial
      ? ({
          name: initial.name,
          label: initial.name,
          lat: initial.lat,
          lng: initial.lng,
          kind: "place",
          enclosingRadiusM: null,
          boundary: initial.boundary ?? null,
        } as GeocodeResult)
      : null,
  );
  const [name, setName] = useState(initial?.name ?? "");
  const [radius, setRadius] = useState<number | null>(initial ? initial.radius_m : LITE_DEFAULT_RADIUS_M);
  const [range, setRange] = useState<DateRange>(() => (initial ? { from: initial.from, to: initial.to } : RANGE_PRESETS[1].range()));
  const [error, setError] = useState<string | null>(null);

  function pick(r: GeocodeResult) {
    setFound(r);
    setName(r.name || r.label.split(",")[0]);
    setRadius(r.boundary ? null : LITE_DEFAULT_RADIUS_M);
  }

  function done() {
    if (!found) return setError("Find the place first.");
    if (!name.trim()) return setError("Give the place a name for the report.");
    if (!range.from || !range.to || range.from > range.to) return setError("Choose the dates (From on or before To).");
    onDone({
      ...(initial ?? {}),
      name: name.trim(),
      lat: found.lat,
      lng: found.lng,
      radius_m: radius,
      boundary: radius === null ? (found.boundary as LitePlace["boundary"]) : null,
      from: range.from,
      to: range.to,
    });
  }

  return (
    <Card className="space-y-4">
      <h3 className="font-semibold">{initial ? `Change ${initial.name}` : first ? "The place" : "Another place"}</h3>
      <AddressSearch
        onSelect={pick}
        label={initial ? "Find a different place (optional)" : "Find the place"}
        placeholder="Postcode, address, town or venue"
        id="lite-place"
      />
      {found && (
        <>
          <Field label="Name in the report" htmlFor="lite-place-name" hint="How the place is named in the report, the map key and the file.">
            <Input id="lite-place-name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-semibold">The area (distance from the pin)</p>
            <div className="flex flex-wrap gap-2">
              {found.boundary && (
                <button
                  type="button"
                  aria-pressed={radius === null}
                  onClick={() => setRadius(null)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-sm font-semibold",
                    radius === null ? "border-accent bg-accent text-white" : "border-border bg-white hover:bg-sky",
                  )}
                >
                  The whole of {found.name}
                </button>
              )}
              {LITE_RADII.map((r) => (
                <button
                  key={r.m}
                  type="button"
                  aria-pressed={radius === r.m}
                  onClick={() => setRadius(r.m)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-sm font-semibold",
                    radius === r.m ? "border-accent bg-accent text-white" : "border-border bg-white hover:bg-sky",
                  )}
                >
                  Within {r.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="space-y-2">
        <p className="text-sm font-semibold">The dates</p>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={done}>
          {initial ? "Save the change" : "Add to the report"}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </Card>
  );
}

interface Found {
  key: string;
  places: LitePlace[];
  stays: LiteStay[][];
  subject: ReportSubject | null;
  preparedAt: string;
}

/**
 * Stays report. Everything stays editable after it is prepared: places,
 * areas, dates, names, words and which stays are in it. Words and leaving
 * stays out change the report at once; places, areas and dates need it
 * updating from the record.
 */
export function StaysReportForm({
  initial,
  savedId,
  onSaved,
  staff,
  autoPrepare,
  sample,
}: {
  /** The sample this was opened from (only for me, to save changes to it). */
  sample?: SampleReport;
  initial?: StaysDraft;
  savedId: string | null;
  onSaved: (id: string) => void;
  staff: boolean;
  autoPrepare?: boolean;
}) {
  const [places, setPlaces] = useState<LitePlace[]>(initial?.places ?? []);
  const [editing, setEditing] = useState<number | "new" | null>(initial?.places.length ? null : "new");
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [subtitle, setSubtitle] = useState(initial?.subtitle ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [fingerprint, setFingerprint] = useState<string | undefined>();
  const mapCache = useRef<{ key: string; src: string | null } | null>(null);

  const key = setupKey(places);
  const stale = !!found && found.key !== key;

  async function prepare() {
    setError(null);
    if (!places.length) return setError("Add at least one place.");
    setBusy(true);
    try {
      const res = await fetch("/api/public/report-lite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ places: places.map((p) => ({ ...p, note: undefined, excluded: undefined })) }),
      });
      const body = (await res.json().catch(() => ({}))) as { stays?: LiteStay[][]; subject?: ReportSubject | null; error?: string };
      if (!res.ok || !body.stays) throw new Error(body.error ?? "Could not prepare the report. Please try again.");
      setFound({ key, places, stays: body.stays, subject: body.subject ?? null, preparedAt: new Date().toISOString() });
      setTimeout(() => document.getElementById("lite-report")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the report.");
    } finally {
      setBusy(false);
    }
  }

  // A sample or saved report opens prepared.
  const started = useRef(false);
  useEffect(() => {
    if (autoPrepare && !started.current && places.length) {
      started.current = true;
      void prepare();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrepare]);

  // The report: the record as found, with the current names, words and left-out stays.
  const report = useMemo<LiteReport | null>(() => {
    if (!found) return null;
    const shownPlaces = stale ? found.places.map((p, i) => ({ ...p, ...(places[i] && setupKey([places[i]]) === setupKey([p]) ? places[i] : {}) })) : places;
    return {
      title: title.trim(),
      subtitle: subtitle.trim(),
      reason: reason.trim(),
      places: shownPlaces,
      stays: found.stays,
      preparedAt: found.preparedAt,
      site: typeof location === "undefined" ? "" : location.origin,
      subject: found.subject,
      fingerprint,
    };
  }, [found, stale, places, title, subtitle, reason, fingerprint]);

  // The fingerprint follows the places, the record found and any stays left out.
  const fpInput = report ? liteFingerprintInput(report) : null;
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

  const draft: StaysDraft = { kind: "stays", title, subtitle, reason, places };

  const blocked = !report
    ? null
    : stale
      ? "You've changed a place, area or dates. Update the report before downloading it."
      : (titleProblem(title, subtitle) ??
        (!hasReason(reason, places) ? "Say why you are reporting (for the whole report, or for a place) before downloading it." : null));

  async function mapImage(r: LiteReport) {
    const spec = reportLiteMapSpec(r);
    const k = JSON.stringify(spec);
    if (mapCache.current?.key !== k) mapCache.current = { key: k, src: await renderReportMap(spec) };
    return mapCache.current.src;
  }

  function setPlace(i: number, change: Partial<LitePlace>) {
    setPlaces((l) => l.map((x, j) => (j === i ? { ...x, ...change } : x)));
  }
  function toggleStay(i: number, s: LiteStay) {
    const p = places[i];
    const ex = new Set(p.excluded ?? []);
    if (ex.has(s.from)) ex.delete(s.from);
    else ex.add(s.from);
    setPlace(i, { excluded: [...ex] });
  }

  const features = useMemo<MapFeature[]>(() => {
    const shown = report && !stale ? report : null;
    return [
      ...places.flatMap((p) =>
        placeRings(p).map((ring) => ({
          type: "Feature" as const,
          geometry: { type: "Polygon" as const, coordinates: [ring] },
          properties: { color: "#142B49", opacity: 0.08, label: p.name },
        })),
      ),
      ...(shown
        ? shown.places.flatMap((p, i) =>
            includedStays(shown, i).map((s) => ({
              type: "Feature" as const,
              geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
              properties: {
                color: TONES[closeness(stayDistance(p, s))].dot,
                size: 5,
                label: `${fmtDateTime(s.from)}: ${s.place}, ${metresText(stayDistance(p, s))} from pin ${i + 1}`,
              },
            })),
          )
        : []),
      ...places.map((p, i) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        properties: { color: "#142B49", size: 11, num: i + 1, label: `${i + 1}. ${p.name}` },
      })),
    ];
  }, [places, report, stale]);

  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="lite-places">
        <Step n={1} id="lite-places">
          Places and dates
        </Step>
        <p className="text-sm text-muted">Add one place, or several, each with its own area and dates. Change or remove any of them at any time.</p>
        {places.length > 0 && (
          <ol className="space-y-2">
            {places.map((p, i) =>
              editing === i ? (
                <li key={i}>
                  <PlaceEditor
                    initial={p}
                    first={false}
                    onDone={(np) => {
                      setPlaces((l) => l.map((x, j) => (j === i ? np : x)));
                      setEditing(null);
                    }}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li key={i} className="space-y-2 rounded-xl border border-l-4 border-border border-l-navy bg-white p-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-start gap-2 text-sm">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-white">
                        {i + 1}
                      </span>
                      <span>
                        <span className="block font-semibold">{p.name}</span>
                        <span className="text-muted">
                          {areaText(p)} · {dmy(p.from)} to {dmy(p.to)}
                        </span>
                      </span>
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(i)} disabled={editing !== null}>
                        Change
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setPlaces((l) => l.filter((_, j) => j !== i))}>
                        Remove
                      </Button>
                    </span>
                  </div>
                  <Field
                    label="Why this place, in your own words"
                    htmlFor={`lite-note-${i}`}
                    hint="Goes in the report under this place, exactly as you write it."
                  >
                    <Textarea
                      id={`lite-note-${i}`}
                      rows={3}
                      maxLength={LITE_REASON_MAX}
                      value={p.note ?? ""}
                      onChange={(e) => setPlace(i, { note: e.target.value })}
                    />
                  </Field>
                </li>
              ),
            )}
          </ol>
        )}
        {features.length > 0 && (
          <LazyMap features={features} fit className="h-72 w-full rounded-lg" ariaLabel="The places in this report, with each stay found" />
        )}
        {editing === "new" ? (
          <PlaceEditor
            first={!places.length}
            onDone={(p) => {
              setPlaces((l) => [...l, p]);
              setEditing(null);
            }}
            onCancel={places.length ? () => setEditing(null) : undefined}
          />
        ) : (
          places.length < LITE_MAX_PLACES &&
          editing === null && (
            <Button variant="secondary" onClick={() => setEditing("new")}>
              Add another place
            </Button>
          )
        )}
      </section>

      <section className="space-y-3" aria-labelledby="lite-why">
        <Step n={2} id="lite-why">
          The report as a whole
        </Step>
        <TitleFields id="lite" title={title} subtitle={subtitle} onTitle={setTitle} onSubtitle={setSubtitle} />
        <Field
          label="Anything about the whole report, in your own words (optional if you've written about each place)"
          htmlFor="lite-reason"
          hint="This goes near the top of the report exactly as you write it. The site never writes it for you."
        >
          <Textarea id="lite-reason" rows={6} maxLength={LITE_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </section>

      <section className="space-y-3" aria-labelledby="lite-prepare">
        <Step n={3} id="lite-prepare">
          {found ? "Update the report" : "Prepare the report"}
        </Step>
        {stale && <Notice tone="amber">You&apos;ve changed a place, area or dates. Update the report to find the stays again.</Notice>}
        {found && !stale && <p className="text-sm text-muted">Your words, titles and the stays you leave out change the report straight away.</p>}
        {error && <Notice tone="red">{error}</Notice>}
        <Button onClick={prepare} disabled={busy || (!!found && !stale)}>
          {busy ? "Preparing…" : found ? "Update the report" : "Prepare the report"}
        </Button>
      </section>

      {report && (
        <section id="lite-report" className={cn("space-y-4", stale && "opacity-60")} aria-labelledby="lite-report-title">
          <h2 id="lite-report-title" className="text-xl font-bold">
            Your report
          </h2>
          <Card>
            <ReportDocView blocks={beforeAppendix(reportLiteDoc(report))} />
          </Card>
          <div className="space-y-2">
            <ReportDownloads
              title={report.title || "Report"}
              fileTitle={report.title}
              base="report"
              blocked={blocked}
              text={() => reportLiteText(report)}
              doc={async () => reportLiteDoc(report, await mapImage(report))}
              csv={{
                label: "Every stay (.csv)",
                base: "report-stays",
                text: () => reportLiteCsv(report),
                title: report.title && `${report.title} - every stay`,
              }}
            />
            <p className="text-xs text-muted">The PDF and Word files include the map. Nothing is sent anywhere by the site: you send the report yourself.</p>
          </div>
          <ReportActions draft={draft} savedId={savedId} onSaved={onSaved} staff={staff} sample={sample} />

          <details className="rounded-lg border border-border bg-white p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">
              Appendix: every stay ({report.places.reduce((n, _, i) => n + (report.stays[i]?.length ?? 0), 0)} found). Untick a stay to leave it out.
            </summary>
            <p className="mt-2 text-xs text-muted">
              Distance is from the place&apos;s pin to the stay&apos;s published position: <span style={{ color: TONES.red.ink }}>red under 50 m</span>,{" "}
              <span style={{ color: TONES.amber.ink }}>amber 50 to 100 m</span>, <span style={{ color: TONES.blue.ink }}>blue over 100 m</span>. Stays you leave
              out are still listed at the end of the report, marked as left out by you.
            </p>
            <div className="mt-3 space-y-5">
              {report.places.map((p, i) => {
                const list = report.stays[i] ?? [];
                const c = closenessCounts(p, includedStays(report, i));
                return (
                  <div key={i} className="space-y-2">
                    <p className="text-sm font-semibold">
                      {i + 1}. {p.name} <span className="font-normal text-muted">({areaText(p)})</span>{" "}
                      <span className="font-normal">
                        · <span style={{ color: TONES.red.ink }}>{c.red} red</span>, <span style={{ color: TONES.amber.ink }}>{c.amber} amber</span>,{" "}
                        <span style={{ color: TONES.blue.ink }}>{c.blue} blue</span>
                      </span>
                    </p>
                    {!list.length ? (
                      <p className="text-sm text-muted">No stays recorded.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[680px] text-left text-xs tabular-nums">
                          <thead>
                            <tr className="bg-navy text-white">
                              <th className="px-2 py-1">In</th>
                              <th className="px-2 py-1">From</th>
                              <th className="px-2 py-1">To</th>
                              <th className="px-2 py-1">Length</th>
                              <th className="px-2 py-1">From the pin</th>
                              <th className="px-2 py-1">Place</th>
                              <th className="px-2 py-1">Position</th>
                            </tr>
                          </thead>
                          <tbody>
                            {list.map((s) => {
                              const out = isLeftOut(p, s);
                              const d = stayDistance(p, s);
                              const tone = TONES[closeness(d)];
                              return (
                                <tr
                                  key={s.from}
                                  className={cn("border-b border-slate-200 align-top", out && "text-slate-400 line-through")}
                                  style={out ? undefined : { background: tone.fill, boxShadow: `inset 4px 0 0 ${tone.dot}` }}
                                >
                                  <td className="px-2 py-1">
                                    <input
                                      type="checkbox"
                                      checked={!out}
                                      disabled={stale}
                                      onChange={() => toggleStay(i, s)}
                                      aria-label={`${out ? "Put back" : "Leave out"} the stay from ${fmtDateTime(s.from)}`}
                                    />
                                  </td>
                                  <td className="px-2 py-1">{fmtDateTime(s.from)}</td>
                                  <td className="px-2 py-1">{s.until ? fmtDateTime(s.until) : "-"}</td>
                                  <td className="px-2 py-1">{durationText(s.from, s.until, Date.now()) || "-"}</td>
                                  <td className="px-2 py-1 font-bold" style={out ? undefined : { color: tone.ink }}>
                                    {metresText(d)}
                                  </td>
                                  <td className="px-2 py-1">{s.place}</td>
                                  <td className="px-2 py-1">{positionText(s)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
