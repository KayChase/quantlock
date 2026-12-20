import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-muted-foreground">
        That link doesn&apos;t go anywhere. It may be mistyped, or the page may have moved.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/" className={buttonVariants()}>Check a website</Link>
        <Link href="/login" className={buttonVariants({ variant: "outline" })}>Client login</Link>
      </div>
    </main>
  );
}
