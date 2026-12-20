"use client";

import { ErrorPanel } from "@/components/states/error-panel";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4">
      <ErrorPanel error={error} retry={retry} />
    </main>
  );
}
