"use client";

import { Field, Input } from "@/components/ui";
import { LITE_SUBTITLE_MAX, LITE_TITLE_MAX } from "@/lib/report-lite";

/** The report's title and subtitle, in the reporter's own words. The title also names the downloaded file. */
export function TitleFields({
  id,
  title,
  subtitle,
  onTitle,
  onSubtitle,
}: {
  id: string;
  title: string;
  subtitle: string;
  onTitle: (v: string) => void;
  onSubtitle: (v: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Title" htmlFor={`${id}-title`} hint="At the top of the report. The downloaded file is named after it.">
        <Input
          id={`${id}-title`}
          value={title}
          maxLength={LITE_TITLE_MAX}
          placeholder="For example: Stays near the school"
          onChange={(e) => onTitle(e.target.value)}
        />
      </Field>
      <Field label="Subtitle" htmlFor={`${id}-subtitle`} hint="Under the title: what the report covers, or who it is for.">
        <Input
          id={`${id}-subtitle`}
          value={subtitle}
          maxLength={LITE_SUBTITLE_MAX}
          placeholder="For example: September to November, for the head teacher"
          onChange={(e) => onSubtitle(e.target.value)}
        />
      </Field>
    </div>
  );
}

/** The problem with the title and subtitle, if any. */
export const titleProblem = (title: string, subtitle: string) =>
  !title.trim() ? "Give the report a title." : !subtitle.trim() ? "Give the report a subtitle." : null;
