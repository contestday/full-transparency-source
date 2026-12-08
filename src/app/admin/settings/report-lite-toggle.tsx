"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, Card, Notice } from "@/components/ui";
import { api } from "@/lib/client-api";

/** Report Lite on or off: anyone can make a report of stays in chosen places and dates. */
export function ReportLiteToggle({ initial }: { initial: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ enabled: boolean }>("/api/admin/report-lite", { method: "POST", json: { enabled: next } });
      setEnabled(r.enabled);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change it");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Report Lite</h2>
        <Badge tone={enabled ? "green" : "neutral"}>{enabled ? "On" : "Off"}</Badge>
      </div>
      <p className="text-sm text-muted">
        {enabled
          ? "On: anyone, signed in or not, can make a report from the Make a report page: places and dates, their reason, and every published stay there. A banner links to it on every page."
          : "Off: the Make a report page and its banner are gone."}{" "}
        Separate from the full report below, so you can offer either, both or neither.
      </p>
      {error && <Notice tone="red">{error}</Notice>}
      <Button variant={enabled ? "secondary" : "primary"} disabled={busy} onClick={() => set(!enabled)}>
        {enabled ? "Turn Report Lite off" : "Turn Report Lite on"}
      </Button>
    </Card>
  );
}
