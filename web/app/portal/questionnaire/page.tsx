import type { Metadata } from "next";
import { PageLoading } from "@/components/states/page-loading";
import { Suspense } from "react";
import type { VendorEntry } from "@/config/questionnaire";
import { IDK } from "@/config/questionnaire";
import { QuestionnaireForm } from "@/components/portal/questionnaire-form";
import { currentOrg } from "@/lib/portal";
import { createClient } from "@/lib/supabase/server";
import { ok } from "@/lib/supabase/ok";

export const metadata: Metadata = { title: "Questionnaire" };

export default function QuestionnairePage({ searchParams }: PageProps<"/portal/questionnaire">) {
  return (
    <Suspense fallback={<PageLoading label="Loading…" />}>
      {searchParams.then((sp) => <Content orgParam={typeof sp.org === "string" ? sp.org : undefined} />)}
    </Suspense>
  );
}

async function Content({ orgParam }: { orgParam?: string }) {
  const { current } = await currentOrg(orgParam);
  if (!current) return <p className="text-muted-foreground">Your account isn&apos;t linked to an organization yet.</p>;
  const data = ok(await (await createClient())
    .from("questionnaire_answers").select("question_key, answer, is_unknown").eq("org_id", current.orgId));
  const initial = Object.fromEntries((data ?? []).map((a) => [a.question_key, a.is_unknown ? IDK : (a.answer as string | string[] | VendorEntry[])]));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">A few questions about {current.orgName}</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Scanning can only see what&apos;s on the public internet. These questions cover the rest. It takes about 10 minutes,
          and &quot;I don&apos;t know&quot; is a perfectly good answer: we&apos;ll turn it into a question for your IT provider.
        </p>
      </header>
      <QuestionnaireForm orgId={current.orgId} initial={initial} />
    </div>
  );
}
