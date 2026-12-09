import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container, PageHead } from "@/components/design";
import { reportLiteEnabled } from "@/lib/report-lite-server";
import { listSampleReports } from "@/lib/sample-reports";
import { ReportLiteForm } from "./report-lite-form";

export const metadata: Metadata = { title: "Make a report" };
export const dynamic = "force-dynamic";

/** Report Lite: anyone can make a report of the stays in chosen places and dates, or start from a sample. */
export default async function ReportingPage({ searchParams }: PageProps<"/reporting">) {
  if (!(await reportLiteEnabled())) notFound();
  const samples = await listSampleReports();
  const sample = (await searchParams).sample;
  return (
    <>
      <PageHead
        title="Make a report"
        art="history"
        lead="Choose places and dates, say why, and get a report of every recorded stay there, with a map, ready to download and send. Start from a sample if you like. No sign-in or account needed."
      />
      <Container className="space-y-5 pb-20 pt-6">
        <ReportLiteForm samples={samples} openSample={typeof sample === "string" ? sample : undefined} />
      </Container>
    </>
  );
}
