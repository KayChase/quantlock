"use client";

import type { ComponentProps } from "react";
import { type AnalyticsEvent, type EventSource, track } from "@/lib/analytics";

type Props = ComponentProps<"a"> & { event: AnalyticsEvent; source?: EventSource };

/** A plain link that records one analytics event on click. */
export function TrackedLink({ event, source, onClick, ...rest }: Props) {
  return (
    <a
      {...rest}
      onClick={(e) => {
        track(event, source ? { source } : undefined);
        onClick?.(e);
      }}
    />
  );
}
