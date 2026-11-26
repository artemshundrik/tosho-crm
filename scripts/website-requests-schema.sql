-- Website requests: channel for instagram_requests
-- Safe to run multiple times.
--
-- Purpose: requests from the tosho.agency contact form land in the same "Заявки" section
-- as Instagram conversations. `channel` tells them apart; existing rows stay 'instagram'.
-- Spec: docs/superpowers/specs/2026-11-26-website-requests-design.md

alter table tosho.instagram_requests
  add column if not exists channel text not null default 'instagram';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'instagram_requests_channel_check'
      and conrelid = 'tosho.instagram_requests'::regclass
  ) then
    alter table tosho.instagram_requests
      add constraint instagram_requests_channel_check
      check (channel in ('instagram', 'website'));
  end if;
end $$;

alter table tosho.instagram_requests
  add column if not exists email text;

alter table tosho.instagram_settings
  add column if not exists website_alerted_at timestamptz;
