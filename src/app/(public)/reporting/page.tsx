import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container, PageHead } from "@/components/design";
import { reportLiteEnabled } from "@/lib/report-lite-server";
import { ReportLiteForm } from "./report-lite-form";
import { SampleReports } from "./sample-reports";
import { listSampleReports } from "@/lib/sample-reports";

export const metadata: Metadata = { title: "Make a report" };
export const dynamic = "force-dynamic";

/** Report Lite: anyone can make a report of the stays in chosen places and dates. */
export default async function ReportingPage() {
  if (!(await reportLiteEnabled())) notFound();
  const samples = await listSampleReports();
  return (
    <>
      <PageHead
        title="Make a report"
        art="history"
        lead="Choose places and dates, say why, and get a report of every recorded stay there, ready to download and send. No sign-in or account needed."
      />
      <Container className="space-y-5 pb-20 pt-6">
        <ReportLiteForm />
        <SampleReports items={samples} />
      </Container>
    </>
  );
}
