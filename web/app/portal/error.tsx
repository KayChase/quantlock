"use client";

import { ErrorPanel } from "@/components/states/error-panel";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div>
      <ErrorPanel error={error} retry={retry} />
    </div>
  );
}
