-- Editable month labels for the low-risk tips table. Blank by default; the nurse fills them in.
alter table public.monthly_tips add column if not exists month_label text;
update public.monthly_tips set month_label = '' where risk_level = 'low' and month_label is null;
