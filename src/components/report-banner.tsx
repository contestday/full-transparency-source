import Link from "next/link";
import { reportLiteEnabled } from "@/lib/report-lite-server";

/** On every public page while Report Lite is on: a clear way to make a report. */
export async function ReportBanner() {
  if (!(await reportLiteEnabled())) return null;
  return (
    <div className="border-b border-[#F3C9C9] bg-[#FDECEC] text-[#7A1C1C]">
      <div className="mx-auto flex w-full max-w-[1264px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-8">
        <p className="font-semibold">Concerned about where I&apos;ve been? You can report it, with the record of my stays.</p>
        <Link href="/reporting" className="inline-flex h-8 items-center rounded-lg bg-[#C62828] px-3 font-semibold text-white hover:bg-[#A61F1F]">
          Make a report →
        </Link>
      </div>
    </div>
  );
}
