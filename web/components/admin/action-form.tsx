"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/admin/actions";

type Action = (prev: ActionState, form: FormData) => Promise<ActionState>;

/** Form wrapper that shows the action's error/success message under the fields. */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: Action;
  children: (pending: boolean) => React.ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  return (
    <form action={formAction} className={className}>
      {children(pending)}
      {state.error && <p role="alert" className="mt-2 text-sm font-medium text-destructive">{state.error}</p>}
      {state.message && <p role="status" className="mt-2 text-sm text-muted-foreground">{state.message}</p>}
    </form>
  );
}
