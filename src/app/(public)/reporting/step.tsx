import type { ReactNode } from "react";

/** A numbered step heading on the Make a report page. */
export const Step = ({ n, id, children }: { n: number; id: string; children: ReactNode }) => (
  <h2 id={id} className="flex items-center gap-2 text-xl font-bold">
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-navy text-sm text-white">{n}</span> {children}
  </h2>
);
