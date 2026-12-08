-- Complete tournament lifecycle: phases/cups, scheduling, scoring, awards,
-- digital coach portal (token-hash), age/payment verification, audit RPCs, and public views.

alter table public.tournaments
  add column if not exists birth_year_min integer,
  add column if not exists birth_year_max integer,
  add column if not exists age_cutoff_date date,
  add column if not exists registration_opens_at timestamptz,
  add column if not exists registration_closes_at timestamptz,
  add column if not exists max_teams integer,
  add column if not exists registration_fee numeric(10,2),
  add column if not exists payment_instructions text,
  add column if not exists allow_online_registration boolean not null default true,
  add column if not exists theme jsonb not null default '{}'::jsonb,
  add column if not exists locale text not null default 'es';

alter table public.registrations
  add column if not exists coach_email text,
  add column if not exists payment_status text not null default 'unpaid';

alter table public.registrations
  drop constraint if exists registrations_payment_status_check;
alter table public.registrations
  add constraint registrations_payment_status_check
  check (payment_status in ('unpaid', 'pending', 'approved', 'rejected'));

alter table public.registration_players
  add column if not exists document_id text;

alter table public.phases
  add column if not exists parent_phase_id uuid references public.phases(id) on delete cascade;

alter table public.courts
  add column if not exists venue_name text;

alter table public.matches
  add column if not exists duration_min integer,
  add column if not exists confirmed_by uuid references auth.users(id) on delete set null,
  add column if not exists confirmed_at timestamptz;

create table if not exists public.advancement_rules (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  from_phase_id uuid not null references public.phases(id) on delete cascade,
  from_group_id uuid references public.tournament_groups(id) on delete cascade,
  from_position integer not null check (from_position > 0),
  to_phase_id uuid not null references public.phases(id) on delete cascade,
  best_n integer check (best_n is null or best_n > 0),
  to_seed integer check (to_seed is null or to_seed > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  court_id uuid references public.courts(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default 'Bloqueo de cancha',
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.match_awards (
  match_id uuid not null references public.matches(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  position text not null check (position in ('setter', 'outside', 'opposite', 'middle', 'libero', 'mvp')),
  player_id uuid not null references public.registration_players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (match_id, position)
);

create table if not exists public.tournament_awards (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  award text not null,
  player_id uuid not null references public.registration_players(id) on delete cascade,
  note text,
  is_manual_override boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tournament_id, award, player_id)
);

create table if not exists public.scoresheet_files (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  storage_path text not null,
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_at timestamptz not null default now()
);

create table if not exists public.registration_payments (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  amount numeric(10,2) not null check (amount >= 0),
  method text not null default 'transferencia',
  reference text,
  receipt_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists registration_payments_ref_unique
  on public.registration_payments (tournament_id, reference)
  where reference is not null and length(trim(reference)) > 0;

create table if not exists public.registration_documents (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  player_id uuid references public.registration_players(id) on delete cascade,
  kind text not null check (kind in ('id_card', 'birth_cert', 'roster_sheet', 'other')),
  storage_path text not null,
  file_name text,
  verified boolean not null default false,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.age_exceptions (
  registration_id uuid not null references public.registrations(id) on delete cascade,
  player_id uuid not null references public.registration_players(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  approved_by uuid references auth.users(id) on delete set null,
  reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default now(),
  primary key (registration_id, player_id)
);

create table if not exists public.coach_access_links (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  registration_id uuid references public.registrations(id) on delete set null,
  token_hash text not null unique,
  label text,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Audit triggers for new critical tables
drop trigger if exists audit_advancement_rules on public.advancement_rules;
create trigger audit_advancement_rules after insert or update or delete on public.advancement_rules for each row execute function public.write_audit_log();
drop trigger if exists audit_schedule_blocks on public.schedule_blocks;
create trigger audit_schedule_blocks after insert or update or delete on public.schedule_blocks for each row execute function public.write_audit_log();
drop trigger if exists audit_match_awards on public.match_awards;
create trigger audit_match_awards after insert or update or delete on public.match_awards for each row execute function public.write_audit_log();
drop trigger if exists audit_tournament_awards on public.tournament_awards;
create trigger audit_tournament_awards after insert or update or delete on public.tournament_awards for each row execute function public.write_audit_log();
drop trigger if exists audit_registration_payments on public.registration_payments;
create trigger audit_registration_payments after insert or update or delete on public.registration_payments for each row execute function public.write_audit_log();
drop trigger if exists audit_age_exceptions on public.age_exceptions;
create trigger audit_age_exceptions after insert or update or delete on public.age_exceptions for each row execute function public.write_audit_log();

alter table public.advancement_rules enable row level security;
alter table public.schedule_blocks enable row level security;
alter table public.match_awards enable row level security;
alter table public.tournament_awards enable row level security;
alter table public.scoresheet_files enable row level security;
alter table public.registration_payments enable row level security;
alter table public.registration_documents enable row level security;
alter table public.age_exceptions enable row level security;
alter table public.coach_access_links enable row level security;

create or replace function public.can_score_tournament(target_tournament uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.tournaments t
    join public.memberships m on m.org_id = t.org_id
    where t.id = target_tournament and m.user_id = auth.uid()
      and m.role in ('owner', 'organizer', 'scorer')
  );
$$;

revoke all on function public.can_score_tournament(uuid) from public;
grant execute on function public.can_score_tournament(uuid) to authenticated;

-- RLS policies for new tables
create policy "Members can read advancement rules" on public.advancement_rules
  for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage advancement rules" on public.advancement_rules
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Members can read schedule blocks" on public.schedule_blocks
  for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage schedule blocks" on public.schedule_blocks
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Members can read match awards" on public.match_awards
  for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Scorers can manage match awards" on public.match_awards
  for all to authenticated using (public.can_score_tournament(tournament_id))
  with check (public.can_score_tournament(tournament_id));

create policy "Members can read tournament awards" on public.tournament_awards
  for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage tournament awards" on public.tournament_awards
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Members can read scoresheet files" on public.scoresheet_files
  for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Scorers can insert scoresheet files" on public.scoresheet_files
  for insert to authenticated with check (public.can_score_tournament(tournament_id));
create policy "Organizers can manage scoresheet files" on public.scoresheet_files
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Organizers can manage payments" on public.registration_payments
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Organizers can manage registration documents" on public.registration_documents
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Organizers can manage age exceptions" on public.age_exceptions
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

create policy "Organizers can manage coach links" on public.coach_access_links
  for all to authenticated using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

-- Private Storage buckets for scoresheets and registration attachments
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('scoresheets', 'scoresheets', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('registration-files', 'registration-files', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- Storage policies for scoresheets (path: <tournament_id>/<match_id>/filename)
drop policy if exists "Scorers upload scoresheets" on storage.objects;
create policy "Scorers upload scoresheets" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'scoresheets'
    and public.can_score_tournament((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Members read scoresheets" on storage.objects;
create policy "Members read scoresheets" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'scoresheets'
    and public.can_access_tournament((storage.foldername(name))[1]::uuid)
  );

-- Storage policies for registration-files
-- Organizers manage path <tournament_id>/...; coach portal uploads under coach-uploads/<token_hash>/...
drop policy if exists "Organizers manage registration files" on storage.objects;
create policy "Organizers manage registration files" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'registration-files'
    and (storage.foldername(name))[1] <> 'coach-uploads'
    and public.can_manage_tournament((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'registration-files'
    and (storage.foldername(name))[1] <> 'coach-uploads'
    and public.can_manage_tournament((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Organizers read coach uploaded files" on storage.objects;
create policy "Organizers read coach uploaded files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'registration-files'
    and (storage.foldername(name))[1] = 'coach-uploads'
    and exists (
      select 1 from public.coach_access_links l
      where l.token_hash = (storage.foldername(name))[2]
        and public.can_manage_tournament(l.tournament_id)
    )
  );

drop policy if exists "Coach links upload registration files" on storage.objects;
create policy "Coach links upload registration files" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'registration-files'
    and (storage.foldername(name))[1] = 'coach-uploads'
    and exists (
      select 1 from public.coach_access_links l
      join public.tournaments t on t.id = l.tournament_id
      where l.token_hash = (storage.foldername(name))[2]
        and l.revoked_at is null
        and (l.expires_at is null or l.expires_at > now())
        and t.allow_online_registration = true
    )
  );

-- ==================== ORGANIZER & SCORER RPCs ====================

create or replace function public.sync_tournament_courts(
  p_tournament_id uuid,
  p_courts jsonb
)
returns setof public.courts
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  item jsonb;
  idx integer := 1;
begin
  if not public.can_manage_tournament(p_tournament_id) then
    raise exception 'Organizer permission required';
  end if;

  for item in select * from jsonb_array_elements(p_courts) loop
    insert into public.courts(tournament_id, name, venue_name, position, active)
    values (
      p_tournament_id,
      trim(item->>'name'),
      nullif(trim(item->>'venue_name'), ''),
      coalesce((item->>'position')::integer, idx),
      coalesce((item->>'active')::boolean, true)
    )
    on conflict (tournament_id, name) do update
      set venue_name = excluded.venue_name,
          position = excluded.position,
          active = excluded.active;
    idx := idx + 1;
  end loop;

  return query
    select * from public.courts c
    where c.tournament_id = p_tournament_id
    order by c.position, c.name;
end;
$$;

create or replace function public.list_match_roster(p_match_id uuid)
returns table (
  id uuid,
  registration_id uuid,
  full_name text,
  jersey_number integer,
  "position" text,
  is_captain boolean,
  is_libero boolean
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  m_record public.matches;
begin
  select * into m_record from public.matches where matches.id = p_match_id;
  if m_record.id is null or not public.can_score_tournament(m_record.tournament_id) then
    raise exception 'Scorer permission required';
  end if;

  return query
    select rp.id, rp.registration_id, rp.full_name, rp.jersey_number, rp.position, rp.is_captain, rp.is_libero
    from public.registration_players rp
    where rp.tournament_id = m_record.tournament_id
      and rp.registration_id in (m_record.home_registration_id, m_record.away_registration_id)
    order by rp.registration_id, rp.jersey_number nulls last, rp.full_name;
end;
$$;

create or replace function public.generate_phase_matches(
  p_phase_id uuid,
  p_matches jsonb
)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  phase_row public.phases;
  next_number integer;
  item jsonb;
  inserted_count integer := 0;
begin
  select * into phase_row from public.phases where id = p_phase_id;
  if phase_row.id is null or not public.can_manage_tournament(phase_row.tournament_id) then
    raise exception 'Organizer permission required';
  end if;

  if exists (select 1 from public.matches m where m.phase_id = p_phase_id and m.status <> 'scheduled') then
    raise exception 'No se pueden regenerar partidos cuando ya existen resultados registrados en esta fase.';
  end if;

  delete from public.matches where phase_id = p_phase_id;
  select coalesce(max(match_number), 0) + 1 into next_number
  from public.matches where tournament_id = phase_row.tournament_id;

  for item in select * from jsonb_array_elements(p_matches) loop
    insert into public.matches(
      id, tournament_id, phase_id, group_id, match_number, round_label,
      home_slot, away_slot, home_registration_id, away_registration_id,
      ruleset_id, status, duration_min
    )
    values (
      coalesce(nullif(item->>'id', '')::uuid, gen_random_uuid()),
      phase_row.tournament_id,
      p_phase_id,
      nullif(item->>'group_id', '')::uuid,
      coalesce((item->>'match_number')::integer, next_number),
      nullif(trim(item->>'round_label'), ''),
      coalesce(item->'home_slot', '{}'::jsonb),
      coalesce(item->'away_slot', '{}'::jsonb),
      nullif(item->>'home_registration_id', '')::uuid,
      nullif(item->>'away_registration_id', '')::uuid,
      coalesce(nullif(item->>'ruleset_id', '')::uuid, phase_row.ruleset_id),
      coalesce(nullif(item->>'status', ''), 'scheduled'),
      nullif(item->>'duration_min', '')::integer
    );
    next_number := next_number + 1;
    inserted_count := inserted_count + 1;
  end loop;

  update public.phases set status = 'active' where id = p_phase_id and status = 'pending';
  return inserted_count;
end;
$$;

create or replace function public.save_match_schedule(
  p_tournament_id uuid,
  p_schedule jsonb
)
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  item jsonb;
  updated_count integer := 0;
begin
  if not public.can_manage_tournament(p_tournament_id) then
    raise exception 'Organizer permission required';
  end if;

  for item in select * from jsonb_array_elements(p_schedule) loop
    update public.matches
    set court_id = nullif(item->>'court_id', '')::uuid,
        scheduled_at = nullif(item->>'scheduled_at', '')::timestamptz,
        duration_min = coalesce(nullif(item->>'duration_min', '')::integer, duration_min)
    where id = (item->>'match_id')::uuid
      and tournament_id = p_tournament_id
      and locked = false;
    updated_count := updated_count + 1;
  end loop;

  return updated_count;
end;
$$;

create or replace function public.record_match_result(
  p_match_id uuid,
  p_status text,
  p_result_type text,
  p_winner_registration_id uuid,
  p_sets jsonb,
  p_reason text default null
)
returns public.matches
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_match public.matches;
  saved_match public.matches;
  set_item jsonb;
  loser_reg_id uuid;
  downstream public.matches;
begin
  select * into target_match from public.matches where id = p_match_id;
  if target_match.id is null or not public.can_score_tournament(target_match.tournament_id) then
    raise exception 'Scorer permission required';
  end if;

  if target_match.locked then
    raise exception 'El partido está bloqueado. Un organizador debe reabrirlo con motivo antes de editarlo.';
  end if;

  if p_status not in ('live', 'finished', 'walkover', 'cancelled') then
    raise exception 'Estado de partido inválido';
  end if;

  if p_result_type not in ('normal', 'walkover', 'retired', 'disqualified') then
    raise exception 'Tipo de resultado inválido';
  end if;

  delete from public.match_sets where match_id = p_match_id;
  if jsonb_typeof(p_sets) = 'array' then
    for set_item in select * from jsonb_array_elements(p_sets) loop
      insert into public.match_sets(match_id, tournament_id, set_number, home_points, away_points)
      values (
        p_match_id,
        target_match.tournament_id,
        (set_item->>'set_number')::smallint,
        (set_item->>'home_points')::integer,
        (set_item->>'away_points')::integer
      );
    end loop;
  end if;

  update public.matches
  set status = p_status,
      result_type = p_result_type,
      winner_registration_id = p_winner_registration_id,
      started_at = coalesce(started_at, now()),
      finished_at = case when p_status in ('finished', 'walkover') then coalesce(finished_at, now()) else finished_at end
  where id = p_match_id
  returning * into saved_match;

  if p_reason is not null and length(trim(p_reason)) > 0 then
    insert into public.audit_log(org_id, tournament_id, entity, entity_id, action, before_data, after_data, reason, user_id)
    select t.org_id, target_match.tournament_id, 'matches', p_match_id, 'UPDATE', to_jsonb(target_match), to_jsonb(saved_match), trim(p_reason), auth.uid()
    from public.tournaments t where t.id = target_match.tournament_id;
  end if;

  -- Resolve downstream symbolic bracket references when match has a winner
  if p_winner_registration_id is not null and p_status in ('finished', 'walkover') then
    loser_reg_id := case
      when p_winner_registration_id = saved_match.home_registration_id then saved_match.away_registration_id
      else saved_match.home_registration_id
    end;

    for downstream in
      select * from public.matches
      where tournament_id = saved_match.tournament_id
        and (
          home_slot->>'source_match_id' = p_match_id::text
          or away_slot->>'source_match_id' = p_match_id::text
        )
    loop
      if downstream.home_slot->>'source_match_id' = p_match_id::text then
        update public.matches
        set home_registration_id = case
          when downstream.home_slot->>'type' = 'winner_of' then p_winner_registration_id
          when downstream.home_slot->>'type' = 'loser_of' then loser_reg_id
          else home_registration_id
        end
        where id = downstream.id and locked = false;
      end if;
      if downstream.away_slot->>'source_match_id' = p_match_id::text then
        update public.matches
        set away_registration_id = case
          when downstream.away_slot->>'type' = 'winner_of' then p_winner_registration_id
          when downstream.away_slot->>'type' = 'loser_of' then loser_reg_id
          else away_registration_id
        end
        where id = downstream.id and locked = false;
      end if;
    end loop;
  end if;

  return saved_match;
end;
$$;

create or replace function public.confirm_and_lock_match(p_match_id uuid)
returns public.matches
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_match public.matches;
  updated_match public.matches;
begin
  select * into target_match from public.matches where id = p_match_id;
  if target_match.id is null or not public.can_score_tournament(target_match.tournament_id) then
    raise exception 'Scorer permission required';
  end if;
  if target_match.status not in ('finished', 'walkover') or target_match.winner_registration_id is null then
    raise exception 'El partido debe tener un resultado finalizado antes de confirmarse y bloquearse.';
  end if;

  update public.matches
  set locked = true,
      confirmed_by = auth.uid(),
      confirmed_at = now()
  where id = p_match_id
  returning * into updated_match;

  return updated_match;
end;
$$;

create or replace function public.reopen_match(p_match_id uuid, p_reason text)
returns public.matches
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_match public.matches;
  updated_match public.matches;
begin
  select * into target_match from public.matches where id = p_match_id;
  if target_match.id is null or not public.can_manage_tournament(target_match.tournament_id) then
    raise exception 'Organizer permission required';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Debes indicar el motivo de reapertura (mínimo 3 caracteres).';
  end if;

  update public.matches
  set locked = false,
      confirmed_by = null,
      confirmed_at = null
  where id = p_match_id
  returning * into updated_match;

  insert into public.audit_log(org_id, tournament_id, entity, entity_id, action, before_data, after_data, reason, user_id)
  select t.org_id, target_match.tournament_id, 'matches', p_match_id, 'UPDATE', to_jsonb(target_match), to_jsonb(updated_match), trim(p_reason), auth.uid()
  from public.tournaments t where t.id = target_match.tournament_id;

  return updated_match;
end;
$$;

create or replace function public.create_coach_access_link(
  p_tournament_id uuid,
  p_registration_id uuid default null,
  p_token_hash text default null,
  p_label text default null,
  p_expires_at timestamptz default null
)
returns public.coach_access_links
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  created_link public.coach_access_links;
begin
  if not public.can_manage_tournament(p_tournament_id) then
    raise exception 'Organizer permission required';
  end if;
  if length(trim(coalesce(p_token_hash, ''))) < 32 then
    raise exception 'Token hash is required';
  end if;

  insert into public.coach_access_links(tournament_id, registration_id, token_hash, label, expires_at, created_by)
  values (p_tournament_id, p_registration_id, trim(p_token_hash), nullif(trim(p_label), ''), p_expires_at, auth.uid())
  returning * into created_link;

  return created_link;
end;
$$;

create or replace function public.review_registration_status(
  p_registration_id uuid,
  p_status text,
  p_review_note text default null
)
returns public.registrations
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  reg_row public.registrations;
  t_row public.tournaments;
  out_of_range_count integer;
  updated_row public.registrations;
begin
  select * into reg_row from public.registrations where id = p_registration_id;
  if reg_row.id is null or not public.can_manage_tournament(reg_row.tournament_id) then
    raise exception 'Organizer permission required';
  end if;
  if p_status not in ('draft', 'submitted', 'under_review', 'confirmed', 'rejected', 'waitlist', 'withdrawn') then
    raise exception 'Estado inválido';
  end if;

  select * into t_row from public.tournaments where id = reg_row.tournament_id;
  if p_status = 'confirmed' and (t_row.birth_year_min is not null or t_row.birth_year_max is not null) then
    select count(*) into out_of_range_count
    from public.registration_players rp
    left join public.age_exceptions ae
      on ae.registration_id = rp.registration_id and ae.player_id = rp.id
    where rp.registration_id = p_registration_id
      and ae.player_id is null
      and (
        rp.birth_date is null
        or (t_row.birth_year_min is not null and extract(year from rp.birth_date) < t_row.birth_year_min)
        or (t_row.birth_year_max is not null and extract(year from rp.birth_date) > t_row.birth_year_max)
      );
    if out_of_range_count > 0 then
      raise exception 'Hay % jugadora(s) fuera del rango de edad o sin fecha de nacimiento sin excepción aprobada.', out_of_range_count;
    end if;
  end if;

  update public.registrations
  set status = p_status,
      review_note = coalesce(nullif(trim(p_review_note), ''), review_note),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_registration_id
  returning * into updated_row;

  return updated_row;
end;
$$;

create or replace function public.review_registration_payment(
  p_payment_id uuid,
  p_status text,
  p_note text default null
)
returns public.registration_payments
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  pay_row public.registration_payments;
  updated_pay public.registration_payments;
begin
  select * into pay_row from public.registration_payments where id = p_payment_id;
  if pay_row.id is null or not public.can_manage_tournament(pay_row.tournament_id) then
    raise exception 'Organizer permission required';
  end if;
  if p_status not in ('approved', 'rejected', 'pending') then
    raise exception 'Estado de pago inválido';
  end if;

  update public.registration_payments
  set status = p_status,
      note = nullif(trim(p_note), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_payment_id
  returning * into updated_pay;

  update public.registrations
  set payment_status = p_status
  where id = pay_row.registration_id;

  return updated_pay;
end;
$$;

-- ==================== PUBLIC & COACH PORTAL RPCs ====================

create or replace function public.get_public_tournament(p_slug text)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  t_row public.tournaments;
  result jsonb;
begin
  select * into t_row from public.tournaments
  where slug = trim(p_slug) and status <> 'draft'
  limit 1;

  if t_row.id is null then
    return null;
  end if;

  select jsonb_build_object(
    'tournament', jsonb_build_object(
      'id', t_row.id,
      'name', t_row.name,
      'slug', t_row.slug,
      'category', t_row.category,
      'gender', t_row.gender,
      'venue', t_row.venue,
      'city', t_row.city,
      'start_date', t_row.start_date,
      'end_date', t_row.end_date,
      'status', t_row.status,
      'theme', t_row.theme,
      'settings', jsonb_build_object(
        'venues', coalesce(t_row.settings->'venues', '[]'::jsonb),
        'publicHideMinorNames', coalesce((t_row.settings->>'publicHideMinorNames')::boolean, false)
      )
    ),
    'courts', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'venue_name', c.venue_name, 'position', c.position) order by c.position)
      from public.courts c where c.tournament_id = t_row.id and c.active = true
    ), '[]'::jsonb),
    'phases', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.kind, 'position', p.position, 'parent_phase_id', p.parent_phase_id, 'status', p.status, 'ruleset_id', p.ruleset_id) order by p.position)
      from public.phases p where p.tournament_id = t_row.id
    ), '[]'::jsonb),
    'rulesets', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'config', r.config))
      from public.rulesets r where r.org_id = t_row.org_id
    ), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'phase_id', g.phase_id, 'name', g.name, 'position', g.position) order by g.position)
      from public.tournament_groups g where g.tournament_id = t_row.id
    ), '[]'::jsonb),
    'group_teams', coalesce((
      select jsonb_agg(jsonb_build_object('group_id', gt.group_id, 'registration_id', gt.registration_id, 'slot', gt.slot) order by gt.slot)
      from public.group_teams gt where gt.tournament_id = t_row.id
    ), '[]'::jsonb),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'registration_id', reg.id,
        'team_id', tm.id,
        'name', tm.name,
        'club', tm.club,
        'city', tm.city,
        'seed', reg.seed,
        'status', reg.status
      ) order by tm.name)
      from public.registrations reg
      join public.teams tm on tm.id = reg.team_id
      where reg.tournament_id = t_row.id and reg.status = 'confirmed'
    ), '[]'::jsonb),
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'phase_id', m.phase_id,
        'group_id', m.group_id,
        'match_number', m.match_number,
        'round_label', m.round_label,
        'home_slot', m.home_slot,
        'away_slot', m.away_slot,
        'home_registration_id', m.home_registration_id,
        'away_registration_id', m.away_registration_id,
        'court_id', m.court_id,
        'scheduled_at', m.scheduled_at,
        'ruleset_id', m.ruleset_id,
        'status', m.status,
        'result_type', m.result_type,
        'winner_registration_id', m.winner_registration_id,
        'sets', coalesce((
          select jsonb_agg(jsonb_build_object('set_number', s.set_number, 'home_points', s.home_points, 'away_points', s.away_points) order by s.set_number)
          from public.match_sets s where s.match_id = m.id
        ), '[]'::jsonb)
      ) order by m.match_number)
      from public.matches m where m.tournament_id = t_row.id
    ), '[]'::jsonb),
    'awards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'award', ta.award,
        'note', ta.note,
        'player_name', rp.full_name,
        'jersey_number', rp.jersey_number,
        'team_name', tm.name
      ))
      from public.tournament_awards ta
      join public.registration_players rp on rp.id = ta.player_id
      join public.registrations reg on reg.id = rp.registration_id
      join public.teams tm on tm.id = reg.team_id
      where ta.tournament_id = t_row.id
    ), '[]'::jsonb),
    'match_awards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'match_id', ma.match_id,
        'position', ma.position,
        'player_name', rp.full_name,
        'jersey_number', rp.jersey_number,
        'team_name', tm.name
      ))
      from public.match_awards ma
      join public.registration_players rp on rp.id = ma.player_id
      join public.registrations reg on reg.id = rp.registration_id
      join public.teams tm on tm.id = reg.team_id
      where ma.tournament_id = t_row.id
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$$;

create or replace function public.get_coach_portal(p_token_hash text)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  link_row public.coach_access_links;
  t_row public.tournaments;
  reg_row public.registrations;
  team_row public.teams;
begin
  select * into link_row from public.coach_access_links
  where token_hash = trim(p_token_hash)
    and revoked_at is null
    and (expires_at is null or expires_at > now())
  limit 1;

  if link_row.id is null then
    raise exception 'Enlace de inscripción inválido, revocado o vencido.';
  end if;

  select * into t_row from public.tournaments where id = link_row.tournament_id;
  if t_row.id is null or not t_row.allow_online_registration then
    raise exception 'La inscripción en línea no está habilitada para este torneo.';
  end if;

  if link_row.registration_id is not null then
    select * into reg_row from public.registrations where id = link_row.registration_id;
    select * into team_row from public.teams where id = reg_row.team_id;
  end if;

  return jsonb_build_object(
    'link', jsonb_build_object('id', link_row.id, 'expires_at', link_row.expires_at, 'label', link_row.label),
    'tournament', jsonb_build_object(
      'id', t_row.id,
      'name', t_row.name,
      'slug', t_row.slug,
      'category', t_row.category,
      'gender', t_row.gender,
      'start_date', t_row.start_date,
      'birth_year_min', t_row.birth_year_min,
      'birth_year_max', t_row.birth_year_max,
      'registration_opens_at', t_row.registration_opens_at,
      'registration_closes_at', t_row.registration_closes_at,
      'max_teams', t_row.max_teams,
      'registration_fee', coalesce(t_row.registration_fee, (t_row.settings->'registration'->>'fee')::numeric, 0),
      'payment_instructions', coalesce(t_row.payment_instructions, t_row.settings->'registration'->>'paymentInstructions'),
      'max_players', coalesce((t_row.settings->'registration'->>'maxPlayersPerTeam')::integer, 12),
      'roster_edit_deadline', t_row.settings->'registration'->>'rosterEditDeadline',
      'theme', t_row.theme
    ),
    'registration', case when reg_row.id is null then null else jsonb_build_object(
      'id', reg_row.id,
      'status', reg_row.status,
      'payment_status', reg_row.payment_status,
      'coach_email', reg_row.coach_email,
      'submitted_at', reg_row.submitted_at
    ) end,
    'team', case when team_row.id is null then null else jsonb_build_object(
      'id', team_row.id,
      'name', team_row.name,
      'club', team_row.club,
      'city', team_row.city,
      'country', team_row.country,
      'coach_name', team_row.coach_name,
      'contact', team_row.contact
    ) end,
    'players', case when reg_row.id is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id,
        'full_name', rp.full_name,
        'jersey_number', rp.jersey_number,
        'position', rp.position,
        'is_captain', rp.is_captain,
        'is_libero', rp.is_libero,
        'birth_date', rp.birth_date,
        'document_id', rp.document_id
      ) order by rp.jersey_number nulls last, rp.full_name)
      from public.registration_players rp where rp.registration_id = reg_row.id
    ), '[]'::jsonb) end,
    'payments', case when reg_row.id is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount', p.amount, 'method', p.method, 'reference', p.reference,
        'receipt_path', p.receipt_path, 'status', p.status, 'note', p.note, 'created_at', p.created_at
      ) order by p.created_at desc)
      from public.registration_payments p where p.registration_id = reg_row.id
    ), '[]'::jsonb) end,
    'documents', case when reg_row.id is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'player_id', d.player_id, 'kind', d.kind, 'file_name', d.file_name,
        'verified', d.verified, 'created_at', d.created_at
      ) order by d.created_at desc)
      from public.registration_documents d where d.registration_id = reg_row.id
    ), '[]'::jsonb) end
  );
end;
$$;

create or replace function public.upsert_coach_registration(
  p_token_hash text,
  p_team jsonb,
  p_players jsonb,
  p_coach_email text default null,
  p_submit boolean default false
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  link_row public.coach_access_links;
  t_row public.tournaments;
  target_team_id uuid;
  target_reg_id uuid;
  reg_status text;
  max_players integer;
  roster_deadline timestamptz;
  player_item jsonb;
begin
  select * into link_row from public.coach_access_links
  where token_hash = trim(p_token_hash)
    and revoked_at is null
    and (expires_at is null or expires_at > now())
  limit 1;

  if link_row.id is null then
    raise exception 'Enlace inválido, revocado o vencido.';
  end if;

  select * into t_row from public.tournaments where id = link_row.tournament_id;
  if not t_row.allow_online_registration then
    raise exception 'Inscripción cerrada.';
  end if;

  if t_row.registration_closes_at is not null and now() > t_row.registration_closes_at and link_row.registration_id is null then
    raise exception 'La ventana de inscripción ya cerró.';
  end if;

  roster_deadline := nullif(t_row.settings->'registration'->>'rosterEditDeadline', '')::timestamptz;
  if roster_deadline is not null and now() > roster_deadline then
    raise exception 'El plazo para editar la plantilla ya venció.';
  end if;

  max_players := coalesce((t_row.settings->'registration'->>'maxPlayersPerTeam')::integer, 12);
  if jsonb_typeof(p_players) = 'array' and jsonb_array_length(p_players) > max_players then
    raise exception 'La plantilla supera el máximo de % integrantes.', max_players;
  end if;

  if length(trim(coalesce(p_team->>'name', ''))) = 0 then
    raise exception 'El nombre del equipo es obligatorio.';
  end if;

  if link_row.registration_id is null then
    insert into public.teams(org_id, name, club, city, country, coach_name, contact)
    values (
      t_row.org_id,
      trim(p_team->>'name'),
      nullif(trim(p_team->>'club'), ''),
      nullif(trim(p_team->>'city'), ''),
      nullif(trim(p_team->>'country'), ''),
      nullif(trim(p_team->>'coach_name'), ''),
      coalesce(p_team->'contact', '{}'::jsonb)
    )
    returning id into target_team_id;

    reg_status := case when p_submit then 'submitted' else 'draft' end;
    insert into public.registrations(
      org_id, tournament_id, team_id, status, source, coach_email, submitted_at
    )
    values (
      t_row.org_id, t_row.id, target_team_id, reg_status, 'online',
      nullif(trim(p_coach_email), ''),
      case when p_submit then now() else null end
    )
    returning id into target_reg_id;

    update public.coach_access_links
    set registration_id = target_reg_id
    where id = link_row.id;
  else
    target_reg_id := link_row.registration_id;
    select team_id, status into target_team_id, reg_status from public.registrations where id = target_reg_id;
    if reg_status not in ('draft', 'submitted', 'under_review', 'confirmed') then
      raise exception 'Esta inscripción no puede editarse en su estado actual.';
    end if;

    update public.teams
    set name = trim(p_team->>'name'),
        club = nullif(trim(p_team->>'club'), ''),
        city = nullif(trim(p_team->>'city'), ''),
        country = nullif(trim(p_team->>'country'), ''),
        coach_name = nullif(trim(p_team->>'coach_name'), ''),
        contact = coalesce(p_team->'contact', contact)
    where id = target_team_id;

    update public.registrations
    set coach_email = coalesce(nullif(trim(p_coach_email), ''), coach_email),
        status = case when p_submit and status = 'draft' then 'submitted' else status end,
        submitted_at = case when p_submit and submitted_at is null then now() else submitted_at end
    where id = target_reg_id;
  end if;

  if jsonb_typeof(p_players) = 'array' then
    delete from public.registration_players where registration_id = target_reg_id;
    for player_item in select * from jsonb_array_elements(p_players) loop
      insert into public.registration_players(
        registration_id, tournament_id, full_name, jersey_number, position,
        is_captain, is_libero, birth_date, document_id
      )
      values (
        target_reg_id,
        t_row.id,
        trim(player_item->>'full_name'),
        nullif(player_item->>'jersey_number', '')::integer,
        nullif(player_item->>'position', ''),
        coalesce((player_item->>'is_captain')::boolean, false),
        coalesce((player_item->>'is_libero')::boolean, false),
        nullif(player_item->>'birth_date', '')::date,
        nullif(trim(player_item->>'document_id'), '')
      );
    end loop;
  end if;

  return public.get_coach_portal(p_token_hash);
end;
$$;

create or replace function public.submit_coach_payment(
  p_token_hash text,
  p_amount numeric,
  p_method text,
  p_reference text,
  p_receipt_path text
)
returns public.registration_payments
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  link_row public.coach_access_links;
  created_payment public.registration_payments;
begin
  select * into link_row from public.coach_access_links
  where token_hash = trim(p_token_hash)
    and revoked_at is null
    and (expires_at is null or expires_at > now())
  limit 1;

  if link_row.id is null or link_row.registration_id is null then
    raise exception 'Primero registra los datos del equipo antes de enviar el pago.';
  end if;

  insert into public.registration_payments(
    registration_id, tournament_id, amount, method, reference, receipt_path, status
  )
  values (
    link_row.registration_id,
    link_row.tournament_id,
    coalesce(p_amount, 0),
    coalesce(nullif(trim(p_method), ''), 'transferencia'),
    nullif(trim(p_reference), ''),
    nullif(trim(p_receipt_path), ''),
    'pending'
  )
  returning * into created_payment;

  update public.registrations
  set payment_status = 'pending'
  where id = link_row.registration_id and payment_status <> 'approved';

  return created_payment;
end;
$$;

create or replace function public.add_coach_document(
  p_token_hash text,
  p_player_id uuid,
  p_kind text,
  p_storage_path text,
  p_file_name text
)
returns public.registration_documents
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  link_row public.coach_access_links;
  created_doc public.registration_documents;
begin
  select * into link_row from public.coach_access_links
  where token_hash = trim(p_token_hash)
    and revoked_at is null
    and (expires_at is null or expires_at > now())
  limit 1;

  if link_row.id is null or link_row.registration_id is null then
    raise exception 'Primero registra el equipo antes de subir documentos.';
  end if;

  insert into public.registration_documents(
    registration_id, tournament_id, player_id, kind, storage_path, file_name
  )
  values (
    link_row.registration_id,
    link_row.tournament_id,
    p_player_id,
    p_kind,
    p_storage_path,
    nullif(trim(p_file_name), '')
  )
  returning * into created_doc;

  return created_doc;
end;
$$;

-- Grants
grant select, insert, update, delete on public.advancement_rules to authenticated;
grant select, insert, update, delete on public.schedule_blocks to authenticated;
grant select, insert, update, delete on public.match_awards to authenticated;
grant select, insert, update, delete on public.tournament_awards to authenticated;
grant select, insert, update, delete on public.scoresheet_files to authenticated;
grant select, insert, update, delete on public.registration_payments to authenticated;
grant select, insert, update, delete on public.registration_documents to authenticated;
grant select, insert, update, delete on public.age_exceptions to authenticated;
grant select, insert, update, delete on public.coach_access_links to authenticated;

revoke all on function public.sync_tournament_courts(uuid, jsonb) from public;
revoke all on function public.list_match_roster(uuid) from public;
revoke all on function public.generate_phase_matches(uuid, jsonb) from public;
revoke all on function public.save_match_schedule(uuid, jsonb) from public;
revoke all on function public.record_match_result(uuid, text, text, uuid, jsonb, text) from public;
revoke all on function public.confirm_and_lock_match(uuid) from public;
revoke all on function public.reopen_match(uuid, text) from public;
revoke all on function public.create_coach_access_link(uuid, uuid, text, text, timestamptz) from public;
revoke all on function public.review_registration_status(uuid, text, text) from public;
revoke all on function public.review_registration_payment(uuid, text, text) from public;

grant execute on function public.sync_tournament_courts(uuid, jsonb) to authenticated;
grant execute on function public.list_match_roster(uuid) to authenticated;
grant execute on function public.generate_phase_matches(uuid, jsonb) to authenticated;
grant execute on function public.save_match_schedule(uuid, jsonb) to authenticated;
grant execute on function public.record_match_result(uuid, text, text, uuid, jsonb, text) to authenticated;
grant execute on function public.confirm_and_lock_match(uuid) to authenticated;
grant execute on function public.reopen_match(uuid, text) to authenticated;
grant execute on function public.create_coach_access_link(uuid, uuid, text, text, timestamptz) to authenticated;
grant execute on function public.review_registration_status(uuid, text, text) to authenticated;
grant execute on function public.review_registration_payment(uuid, text, text) to authenticated;

revoke all on function public.get_public_tournament(text) from public;
revoke all on function public.get_coach_portal(text) from public;
revoke all on function public.upsert_coach_registration(text, jsonb, jsonb, text, boolean) from public;
revoke all on function public.submit_coach_payment(text, numeric, text, text, text) from public;
revoke all on function public.add_coach_document(text, uuid, text, text, text) from public;

grant execute on function public.get_public_tournament(text) to anon, authenticated;
grant execute on function public.get_coach_portal(text) to anon, authenticated;
grant execute on function public.upsert_coach_registration(text, jsonb, jsonb, text, boolean) to anon, authenticated;
grant execute on function public.submit_coach_payment(text, numeric, text, text, text) to anon, authenticated;
grant execute on function public.add_coach_document(text, uuid, text, text, text) to anon, authenticated;

-- Enable realtime for live public scoreboard updates
alter publication supabase_realtime add table public.matches;
alter publication supabase_realtime add table public.match_sets;

notify pgrst, 'reload schema';
