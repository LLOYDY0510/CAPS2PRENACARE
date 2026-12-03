-- Nurse-assigned links between high-risk advice cells and reference pool entries.
-- A linked citation cannot be deleted from the pool; deleting advice drops its links.
create table if not exists public.high_advice_reference_links (
  id uuid primary key default gen_random_uuid(),
  advice_id uuid not null references public.indicator_monthly_advice(id) on delete cascade,
  reference_id uuid not null references public.tip_references(id) on delete restrict,
  constraint high_advice_reference_links_unique unique (advice_id, reference_id)
);
alter table public.high_advice_reference_links enable row level security;
revoke all on public.high_advice_reference_links from public,anon,authenticated;
grant select,insert,update,delete on public.high_advice_reference_links to service_role;
create index if not exists high_advice_reference_links_advice_idx on public.high_advice_reference_links(advice_id);
create index if not exists high_advice_reference_links_ref_idx on public.high_advice_reference_links(reference_id);
