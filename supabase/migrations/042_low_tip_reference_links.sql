-- Nurse-assigned links between low-risk monthly tips and reference pool entries.
-- A linked citation cannot be deleted from the pool; deleting a tip drops its links.
create table if not exists public.low_tip_reference_links (
  id uuid primary key default gen_random_uuid(),
  monthly_tip_id uuid not null references public.monthly_tips(id) on delete cascade,
  reference_id uuid not null references public.tip_references(id) on delete restrict,
  constraint low_tip_reference_links_unique unique (monthly_tip_id, reference_id)
);
alter table public.low_tip_reference_links enable row level security;
revoke all on public.low_tip_reference_links from public,anon,authenticated;
grant select,insert,update,delete on public.low_tip_reference_links to service_role;
create index if not exists low_tip_reference_links_tip_idx on public.low_tip_reference_links(monthly_tip_id);
create index if not exists low_tip_reference_links_ref_idx on public.low_tip_reference_links(reference_id);
