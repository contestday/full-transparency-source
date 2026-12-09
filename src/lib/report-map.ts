import type { ErrorEvent } from "maplibre-gl";

/**
 * The report's map as an image (made in the browser, never sent anywhere):
 * the chosen areas, numbered pins and coloured dots, drawn over the same map
 * the site uses. Returns null if the map can't be drawn (no WebGL, offline).
 */
export interface ReportMapSpec {
  /** Area outlines (each ring as [lng, lat] pairs). */
  areas: [number, number][][];
  /** Numbered pins. */
  pins: { lat: number; lng: number; num: number; color?: string }[];
  /** Small dots. */
  dots: { lat: number; lng: number; color: string }[];
}

import { MAP_ASPECT } from "@/lib/report-map-aspect";
export { MAP_ASPECT };
const W = 1100;
const H = Math.round(W / MAP_ASPECT);
const SCALE = 2;
const STYLE = process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";
const ATTRIBUTION = "© OpenFreeMap © OpenMapTiles © OpenStreetMap contributors";

export async function renderReportMap(spec: ReportMapSpec): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const coords: [number, number][] = [
    ...spec.areas.flat(),
    ...spec.pins.map((p) => [p.lng, p.lat] as [number, number]),
    ...spec.dots.map((d) => [d.lng, d.lat] as [number, number]),
  ];
  if (!coords.length) return null;

  const maplibregl = await import("maplibre-gl");
  const holder = document.createElement("div");
  holder.style.cssText = `position:fixed;left:-${W * 3}px;top:0;width:${W}px;height:${H}px;pointer-events:none;`;
  holder.setAttribute("aria-hidden", "true");
  document.body.appendChild(holder);
  let map: InstanceType<typeof maplibregl.Map> | null = null;
  try {
    const bounds = new maplibregl.LngLatBounds(coords[0], coords[0]);
    for (const c of coords) bounds.extend(c);
    map = new maplibregl.Map({
      container: holder,
      style: STYLE,
      bounds,
      fitBoundsOptions: { padding: 70, maxZoom: 16.5 },
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      pixelRatio: SCALE,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    const m = map;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Map timed out")), 20_000);
      m.once("idle", () => {
        clearTimeout(timer);
        resolve();
      });
      m.on("error", (e: ErrorEvent) => {
        // A missing tile is not fatal; a missing style is.
        if (!m.isStyleLoaded()) {
          clearTimeout(timer);
          reject(e.error ?? new Error("Map failed"));
        }
      });
    });

    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(m.getCanvas(), 0, 0, canvas.width, canvas.height);
    ctx.scale(SCALE, SCALE);
    const at = (lng: number, lat: number) => m.project([lng, lat]);

    // Areas: a navy outline with a light fill.
    for (const ring of spec.areas) {
      ctx.beginPath();
      ring.forEach(([lng, lat], i) => {
        const p = at(lng, lat);
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = "rgba(20,43,73,0.08)";
      ctx.fill();
      ctx.setLineDash([7, 5]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#142B49";
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Numbered pins.
    for (const pin of spec.pins) {
      const p = at(pin.lng, pin.lat);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y - 22, 14, Math.PI * 0.72, Math.PI * 0.28);
      ctx.closePath();
      ctx.fillStyle = pin.color ?? "#142B49";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#FFFFFF";
      ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `bold ${pin.num > 9 ? 13 : 15}px Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(pin.num), p.x, p.y - 22);
    }
    // Dots on top of the pins (a red dot sits at a pin's tip), blue first so red and amber sit on top.
    const order = (c: string) => (c === "#2563EB" ? 0 : c === "#F59E0B" ? 1 : 2);
    for (const d of [...spec.dots].sort((a, b) => order(a.color) - order(b.color))) {
      const p = at(d.lng, d.lat);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = d.color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#FFFFFF";
      ctx.stroke();
    }
    // Attribution (required by the map's licence).
    ctx.font = "11px Arial, sans-serif";
    const tw = ctx.measureText(ATTRIBUTION).width;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillRect(W - tw - 12, H - 18, tw + 12, 18);
    ctx.fillStyle = "#333";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(ATTRIBUTION, W - 6, H - 9);
    return canvas.toDataURL("image/jpeg", 0.88);
  } catch {
    return null;
  } finally {
    map?.remove();
    holder.remove();
  }
}
