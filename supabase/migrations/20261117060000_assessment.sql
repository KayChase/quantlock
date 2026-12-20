-- Phase 4: questionnaire, scoring snapshots, roadmap, vendors.

-- Scores: one row per distinct set of inputs, so history builds itself and
-- re-viewing a page never inserts duplicates.
alter table public.scores add column inputs_hash text not null default '';
create unique index scores_org_inputs_uniq on public.scores (org_id, inputs_hash);
alter table public.scores alter column score drop not null;  -- null = not enough data

-- Roadmap: items persist so client status survives regeneration.
alter table public.roadmap_items
  add column active boolean not null default true,      -- false once a scan shows it fixed
  add column resolved_at timestamptz,
  add column affected jsonb not null default '[]'::jsonb,
  add column updated_at timestamptz not null default now();
create trigger set_updated_at before update on public.roadmap_items
  for each row execute function public.set_updated_at();

-- Vendors come from questionnaire answers; one row per name + category.
alter table public.vendors
  add column source_question text,
  add column updated_at timestamptz not null default now();
create unique index vendors_org_name_cat_uniq
  on public.vendors (org_id, lower(name), coalesce(category, ''));

-- ---------------------------------------------------------------- client write access
-- Any member may answer the questionnaire and maintain the vendor list for their own org.
create policy "answers: members write own org" on public.questionnaire_answers for insert to authenticated
  with check (public.is_org_member(org_id) and updated_by = (select auth.uid()));
create policy "answers: members update own org" on public.questionnaire_answers for update to authenticated
  using (public.is_org_member(org_id))
  with check (public.is_org_member(org_id) and updated_by = (select auth.uid()));
create policy "answers: members delete own org" on public.questionnaire_answers for delete to authenticated
  using (public.is_org_member(org_id));

create policy "vendors: members insert own org" on public.vendors for insert to authenticated
  with check (public.is_org_member(org_id));
create policy "vendors: members update own org" on public.vendors for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
create policy "vendors: members delete own org" on public.vendors for delete to authenticated
  using (public.is_org_member(org_id));

-- Roadmap: members may update rows of their own org, but a trigger limits them to
-- the status fields. (Column grants can't be used: admins share the same DB role.)
create policy "roadmap: members update status" on public.roadmap_items for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));

create or replace function public.roadmap_client_update_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_platform_admin() or auth.uid() is null then
    return new;  -- admin, or system/service role (auth.uid() is null)
  end if;
  if (new.org_id, new.rule_key, new.title, new.why, new.owner, new.effort, new.technical_detail,
      new.priority, new.sort_order, new.active, new.resolved_at, new.affected)
     is distinct from
     (old.org_id, old.rule_key, old.title, old.why, old.owner, old.effort, old.technical_detail,
      old.priority, old.sort_order, old.active, old.resolved_at, old.affected) then
    raise exception 'clients may only change the status of a roadmap item'
      using errcode = '42501';
  end if;
  new.status_updated_by := auth.uid();
  new.status_updated_at := now();
  return new;
end $$;
create trigger roadmap_client_update_guard before update on public.roadmap_items
  for each row execute function public.roadmap_client_update_guard();
