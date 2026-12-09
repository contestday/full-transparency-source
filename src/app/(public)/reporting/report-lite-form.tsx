"use client";

import { useMemo, useState } from "react";
import { AddressSearch } from "@/components/address-search";
import { LazyMap, type MapFeature } from "@/components/map-lazy";
import { DateRangePicker } from "@/components/date-range-picker";
import { ReportDownloads } from "@/components/report-downloads";
import { Button, Card, cn, Field, Notice, Textarea } from "@/components/ui";
import { circleRing } from "@/lib/geo";
import type { GeocodeResult } from "@/lib/geocode";
import { RANGE_PRESETS, type DateRange } from "@/lib/report-range";
import {
  areaText,
  hasReason,
  placeNote,
  LITE_DEFAULT_RADIUS_M,
  LITE_MAX_PLACES,
  LITE_RADII,
  LITE_REASON_MAX,
  reportLiteCsv,
  reportLiteHtml,
  reportLiteText,
  summaryLines,
  type LitePlace,
  liteFingerprintInput,
  type ReportSubject,
  type LiteReport,
  type LiteStay,
} from "@/lib/report-lite";
import { durationText } from "@/lib/area-visits";
import { fmtDateTime } from "@/lib/format";
import { JourneysReportForm } from "./journeys-form";
import { TitleFields, titleProblem } from "./title-fields";
import { JOURNEY_MAX_DAYS } from "@/lib/report-journeys";

const COLOURS = ["#245AD6", "#C62828", "#007B60", "#7E22CE", "#B45309", "#0E7490", "#BE185D", "#4D7C0F", "#1E3A8A", "#9A3412"];

function placeShape(p: LitePlace) {
  return p.radius_m === null && p.boundary
    ? p.boundary
    : { type: "Polygon" as const, coordinates: [circleRing({ lat: p.lat, lng: p.lng }, p.radius_m ?? LITE_DEFAULT_RADIUS_M)] };
}

/** Add one place to the bundle: find it, choose the area, choose the dates. */
function AddPlace({ onAdd, onCancel, first }: { onAdd: (p: LitePlace) => void; onCancel?: () => void; first: boolean }) {
  const [found, setFound] = useState<GeocodeResult | null>(null);
  const [radius, setRadius] = useState<number | null>(LITE_DEFAULT_RADIUS_M);
  const [range, setRange] = useState<DateRange>(() => RANGE_PRESETS[1].range());
  const [error, setError] = useState<string | null>(null);

  function pick(r: GeocodeResult) {
    setFound(r);
    setRadius(r.boundary ? null : LITE_DEFAULT_RADIUS_M);
  }

  function add() {
    if (!found) return setError("Find the place first.");
    if (!range.from || !range.to || range.from > range.to) return setError("Choose the dates (From on or before To).");
    onAdd({
      name: found.name || found.label.split(",")[0],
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
      <h3 className="font-semibold">{first ? "The place" : "Another place"}</h3>
      <AddressSearch onSelect={pick} label="Find the place" placeholder="Postcode, address, town or venue" id="lite-place" />
      {found && (
        <>
          <p className="text-sm">
            <span className="font-semibold">{found.name}</span>
            <span className="text-muted"> · {found.label}</span>
          </p>
          <div className="space-y-2">
            <p className="text-sm font-semibold">The area</p>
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
        <Button type="button" onClick={add}>
          Add to the report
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

/** Stays report: places and dates, the reason, then the report with every stay. */
function StaysReportForm() {
  const [places, setPlaces] = useState<LitePlace[]>([]);
  const [adding, setAdding] = useState(true);
  const [reason, setReason] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<LiteReport | null>(null);

  const features = useMemo<MapFeature[]>(
    () =>
      places.map((p, i) => ({
        type: "Feature" as const,
        geometry: placeShape(p),
        properties: { color: COLOURS[i % COLOURS.length], opacity: 0.15, label: `${i + 1}. ${p.name}` },
      })),
    [places],
  );

  async function prepare() {
    setError(null);
    if (!places.length) return setError("Add at least one place.");
    const named = titleProblem(title, subtitle);
    if (named) return setError(named);
    if (!hasReason(reason, places)) return setError("Say why you are reporting: for each place, or for the report as a whole.");
    setBusy(true);
    try {
      const res = await fetch("/api/public/report-lite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ places: places.map((p) => ({ ...p, note: undefined })) }),
      });
      const body = (await res.json().catch(() => ({}))) as { stays?: LiteStay[][]; subject?: ReportSubject | null; error?: string };
      if (!res.ok || !body.stays) throw new Error(body.error ?? "Could not prepare the report. Please try again.");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(liteFingerprintInput({ places, stays: body.stays })));
      const fingerprint = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      setReport({
        title: title.trim(),
        subtitle: subtitle.trim(),
        reason: reason.trim(),
        places,
        stays: body.stays,
        preparedAt: new Date().toISOString(),
        site: location.origin,
        subject: body.subject ?? null,
        fingerprint,
      });
      setTimeout(() => document.getElementById("lite-report")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare the report.");
    } finally {
      setBusy(false);
    }
  }

  const changed = () => setReport(null);
  const day = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="lite-places">
        <h2 id="lite-places" className="flex items-center gap-2 text-xl font-bold">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-navy text-sm text-white">1</span> Places and dates
        </h2>
        <p className="text-sm text-muted">Add one place, or several, each with its own dates. They all go in the same report.</p>
        {places.length > 0 && (
          <ol className="space-y-2">
            {places.map((p, i) => (
              <li
                key={i}
                className="space-y-2 rounded-xl border border-l-4 border-border bg-white p-3"
                style={{ borderLeftColor: COLOURS[i % COLOURS.length] }}
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-sm">
                    <span className="block font-semibold">
                      {i + 1}. {p.name}
                    </span>
                    <span className="text-muted">
                      {areaText(p)} · {p.from.split("-").reverse().join("/")} to {p.to.split("-").reverse().join("/")}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPlaces((l) => l.filter((_, j) => j !== i));
                      changed();
                    }}
                  >
                    Remove
                  </Button>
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
                    onChange={(e) => {
                      const note = e.target.value;
                      setPlaces((l) => l.map((x, j) => (j === i ? { ...x, note } : x)));
                      changed();
                    }}
                  />
                </Field>
              </li>
            ))}
          </ol>
        )}
        {features.length > 0 && <LazyMap features={features} fit className="h-64 w-full rounded-lg" ariaLabel="The places in this report" />}
        {adding ? (
          <AddPlace
            first={!places.length}
            onAdd={(p) => {
              setPlaces((l) => [...l, p]);
              setAdding(false);
              changed();
            }}
            onCancel={places.length ? () => setAdding(false) : undefined}
          />
        ) : (
          places.length < LITE_MAX_PLACES && (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              Add another place
            </Button>
          )
        )}
      </section>

      <section className="space-y-3" aria-labelledby="lite-why">
        <h2 id="lite-why" className="flex items-center gap-2 text-xl font-bold">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-navy text-sm text-white">2</span> The report as a whole
        </h2>
        <TitleFields
          id="lite"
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
          label="Anything about the whole report, in your own words (optional if you've written about each place)"
          htmlFor="lite-reason"
          hint="This goes at the top of the report exactly as you write it. The site never writes it for you."
        >
          <Textarea
            id="lite-reason"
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

      <section className="space-y-3" aria-labelledby="lite-prepare">
        <h2 id="lite-prepare" className="flex items-center gap-2 text-xl font-bold">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-navy text-sm text-white">3</span> Prepare the report
        </h2>
        {error && <Notice tone="red">{error}</Notice>}
        <Button onClick={prepare} disabled={busy}>
          {busy ? "Preparing…" : "Prepare the report"}
        </Button>
      </section>

      {report && (
        <section id="lite-report" className="space-y-4" aria-labelledby="lite-report-title">
          <h2 id="lite-report-title" className="text-xl font-bold">
            Your report
          </h2>
          <Card className="space-y-4">
            <div>
              <p className="text-lg font-bold">{report.title}</p>
              {report.subtitle && <p className="text-muted">{report.subtitle}</p>}
            </div>
            {report.reason && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-muted">Why this report is being made</p>
                <p className="whitespace-pre-line">{report.reason}</p>
              </div>
            )}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-muted">Summary</p>
              <ul className="space-y-1 text-sm">
                {summaryLines(report).map((l, i) => (
                  <li key={i}>
                    {l}
                    {placeNote(report.places[i]) && (
                      <span className="mt-1 block whitespace-pre-line border-l-2 border-border pl-2 italic">{placeNote(report.places[i])}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </Card>
          <div className="space-y-2">
            <ReportDownloads
              title={report.title || "Report"}
              fileTitle={report.title}
              base="report"
              text={() => reportLiteText(report)}
              html={() => reportLiteHtml(report)}
              csv={{
                label: "Every stay (.csv)",
                base: `report-${day}-stays`,
                text: () => reportLiteCsv(report),
                title: report.title && `${report.title} - every stay`,
              }}
            />
            <p className="text-xs text-muted">Nothing is sent anywhere by the site. You send the report yourself to whoever you choose.</p>
          </div>
          <details className="rounded-lg border border-border bg-white p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">Appendix: every stay ({report.stays.reduce((n, l) => n + l.length, 0)})</summary>
            <div className="mt-3 space-y-5">
              {report.places.map((p, i) => (
                <div key={i} className="space-y-2">
                  <p className="text-sm font-semibold">
                    {i + 1}. {p.name} <span className="font-normal text-muted">({areaText(p)})</span>
                  </p>
                  {!report.stays[i]?.length ? (
                    <p className="text-sm text-muted">No stays recorded.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-border text-muted">
                            <th className="py-1 pr-2">#</th>
                            <th className="py-1 pr-2">From</th>
                            <th className="py-1 pr-2">To</th>
                            <th className="py-1 pr-2">Length</th>
                            <th className="py-1 pr-2">Place</th>
                            <th className="py-1">Position</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.stays[i].map((s, j) => (
                            <tr key={j} className="border-b border-border/60 align-top">
                              <td className="py-1 pr-2">{j + 1}</td>
                              <td className="py-1 pr-2">{fmtDateTime(s.from)}</td>
                              <td className="py-1 pr-2">{s.until ? fmtDateTime(s.until) : "-"}</td>
                              <td className="py-1 pr-2">{durationText(s.from, s.until, Date.now()) || "-"}</td>
                              <td className="py-1 pr-2">{s.place}</td>
                              <td className="py-1">
                                {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
                                {s.cell_m ? ` (±${s.cell_m / 2} m)` : ""}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
    </div>
  );
}

const KINDS = [
  { id: "stays", title: "Stays in chosen places", text: "Every stay in one or more places, each with its own dates. Any length of time." },
  {
    id: "journeys",
    title: "Every journey and stay",
    text: `Everywhere on chosen dates: every stay and every recorded position while travelling. Up to ${JOURNEY_MAX_DAYS} days at a time.`,
  },
] as const;

/** Report Lite: choose the kind of report, then fill it in. */
export function ReportLiteForm() {
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("stays");
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="lite-kind">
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
              onClick={() => setKind(k.id)}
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
      {kind === "stays" ? <StaysReportForm /> : <JourneysReportForm />}
    </div>
  );
}
