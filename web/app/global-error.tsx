"use client";

// Replaces the root layout when it crashes, so it can't rely on globals.css.
// Kept deliberately plain with inline styles.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "3rem 1rem", color: "#eef2ff", background: "#0b1220" }}>
        <title>Something went wrong</title>
        <main role="alert" style={{ maxWidth: "36rem", margin: "0 auto" }}>
          <h1 style={{ fontSize: "1.5rem" }}>Something went wrong</h1>
          <p>The site hit an unexpected error. Please try again in a moment.</p>
          <button type="button" onClick={() => retry()} style={{ padding: "0.5rem 1rem", fontSize: "1rem", cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
