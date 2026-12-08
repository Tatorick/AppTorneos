-- Core tournament data model. Public access is intentionally not granted to base tables.
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'organizer', 'scorer', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create table public.rulesets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  is_template boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, org_id)
);

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  slug text not null,
  category text not null,
  gender text not null check (gender in ('F', 'M', 'X')),
  venue text,
  city text,
  start_date date,
  end_date date,
  status text not null default 'draft'
    check (status in ('draft', 'registration', 'scheduled', 'in_progress', 'finished', 'archived')),
  default_ruleset_id uuid,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  created_at timestamptz not null default now(),
  unique (org_id, slug),
  unique (id, org_id),
  foreign key (default_ruleset_id, org_id) references public.rulesets(id, org_id),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  club text,
  city text,
  country text,
  coach_name text,
  contact jsonb not null default '{}'::jsonb check (jsonb_typeof(contact) = 'object'),
  logo_path text,
  created_at timestamptz not null default now(),
  unique (id, org_id)
);

create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  tournament_id uuid not null,
  team_id uuid not null,
  seed integer check (seed is null or seed > 0),
  status text not null default 'pending'
    check (status in ('draft', 'submitted', 'under_review', 'confirmed', 'rejected', 'waitlist', 'withdrawn')),
  source text not null default 'manual' check (source in ('manual', 'online')),
  strength smallint check (strength is null or strength between 1 and 5),
  review_note text,
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tournament_id, team_id),
  unique (id, tournament_id),
  foreign key (tournament_id, org_id) references public.tournaments(id, org_id) on delete cascade,
  foreign key (team_id, org_id) references public.teams(id, org_id)
);

-- Tournament roster snapshots keep past rosters stable when a club edits its team later.
create table public.registration_players (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  tournament_id uuid not null,
  full_name text not null check (length(trim(full_name)) > 0),
  jersey_number integer check (jersey_number is null or jersey_number between 1 and 99),
  position text check (position in ('setter', 'outside', 'opposite', 'middle', 'libero')),
  is_captain boolean not null default false,
  is_libero boolean not null default false,
  birth_date date,
  created_at timestamptz not null default now(),
  unique (registration_id, jersey_number),
  unique (id, registration_id),
  foreign key (registration_id, tournament_id) references public.registrations(id, tournament_id) on delete cascade
);

create table public.phases (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  kind text not null check (kind in ('round_robin', 'groups', 'single_elim')),
  position integer not null check (position > 0),
  ruleset_id uuid references public.rulesets(id) on delete set null,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'active', 'done')),
  created_at timestamptz not null default now(),
  unique (tournament_id, position),
  unique (id, tournament_id)
);

create table public.tournament_groups (
  id uuid primary key default gen_random_uuid(),
  phase_id uuid not null,
  tournament_id uuid not null,
  name text not null,
  position integer not null check (position > 0),
  foreign key (phase_id, tournament_id) references public.phases(id, tournament_id) on delete cascade,
  unique (phase_id, name),
  unique (id, phase_id),
  unique (id, tournament_id)
);

create table public.group_teams (
  group_id uuid not null,
  registration_id uuid not null,
  tournament_id uuid not null,
  slot integer check (slot is null or slot > 0),
  created_at timestamptz not null default now(),
  foreign key (group_id, tournament_id) references public.tournament_groups(id, tournament_id) on delete cascade,
  foreign key (registration_id, tournament_id) references public.registrations(id, tournament_id) on delete cascade,
  primary key (group_id, registration_id),
  unique (group_id, slot)
);

create table public.courts (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  position integer not null default 1 check (position > 0),
  active boolean not null default true,
  unique (tournament_id, name),
  unique (id, tournament_id)
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  phase_id uuid,
  group_id uuid,
  match_number integer not null check (match_number > 0),
  round_label text,
  home_slot jsonb not null,
  away_slot jsonb not null,
  home_registration_id uuid,
  away_registration_id uuid,
  court_id uuid,
  scheduled_at timestamptz,
  ruleset_id uuid references public.rulesets(id) on delete set null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'live', 'finished', 'walkover', 'cancelled')),
  result_type text not null default 'normal' check (result_type in ('normal', 'walkover', 'retired', 'disqualified')),
  winner_registration_id uuid references public.registrations(id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  unique (tournament_id, match_number),
  unique (id, tournament_id),
  foreign key (phase_id, tournament_id) references public.phases(id, tournament_id) on delete cascade,
  foreign key (group_id, tournament_id) references public.tournament_groups(id, tournament_id) on delete cascade,
  foreign key (home_registration_id, tournament_id) references public.registrations(id, tournament_id),
  foreign key (away_registration_id, tournament_id) references public.registrations(id, tournament_id),
  foreign key (court_id, tournament_id) references public.courts(id, tournament_id),
  check (home_registration_id is null or away_registration_id is null or home_registration_id <> away_registration_id)
);

create index matches_tournament_schedule_idx on public.matches(tournament_id, scheduled_at);
create index matches_court_schedule_idx on public.matches(court_id, scheduled_at);
create index matches_home_registration_idx on public.matches(home_registration_id);
create index matches_away_registration_idx on public.matches(away_registration_id);

create table public.match_sets (
  match_id uuid not null,
  tournament_id uuid not null,
  set_number smallint not null check (set_number between 1 and 5),
  home_points integer not null check (home_points >= 0),
  away_points integer not null check (away_points >= 0),
  started_at timestamptz,
  ended_at timestamptz,
  foreign key (match_id, tournament_id) references public.matches(id, tournament_id) on delete cascade,
  primary key (match_id, set_number),
  check (home_points <> away_points)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  tournament_id uuid,
  entity text not null,
  entity_id uuid,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  before_data jsonb,
  after_data jsonb,
  reason text,
  user_id uuid,
  created_at timestamptz not null default now()
);
create index audit_log_tournament_created_idx on public.audit_log(tournament_id, created_at desc);

create or replace function public.is_org_member(target_org uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_org_role(target_org uuid, allowed_roles text[])
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target_org and m.user_id = auth.uid() and m.role = any(allowed_roles)
  );
$$;

create or replace function public.can_access_tournament(target_tournament uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.tournaments t
    join public.memberships m on m.org_id = t.org_id
    where t.id = target_tournament and m.user_id = auth.uid()
  );
$$;

create or replace function public.can_manage_tournament(target_tournament uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.tournaments t
    join public.memberships m on m.org_id = t.org_id
    where t.id = target_tournament and m.user_id = auth.uid()
      and m.role in ('owner', 'organizer')
  );
$$;

create or replace function public.create_organization(p_name text, p_slug text)
returns public.organizations
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  created_org public.organizations;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Organization name is required';
  end if;
  if trim(coalesce(p_slug, '')) !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Slug must use lowercase letters, numbers, and single hyphens';
  end if;

  insert into public.organizations(name, slug)
  values (trim(p_name), trim(p_slug))
  returning * into created_org;

  insert into public.memberships(org_id, user_id, role)
  values (created_org.id, auth.uid(), 'owner');

  return created_org;
end;
$$;

grant execute on function public.create_organization(text, text) to authenticated;
revoke all on function public.create_organization(text, text) from public;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.has_org_role(uuid, text[]) from public;
revoke all on function public.can_access_tournament(uuid) from public;
revoke all on function public.can_manage_tournament(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, text[]) to authenticated;
grant execute on function public.can_access_tournament(uuid) to authenticated;
grant execute on function public.can_manage_tournament(uuid) to authenticated;

create or replace function public.write_audit_log()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  row_data jsonb;
  old_data jsonb;
  entity_uuid uuid;
  tournament_uuid uuid;
  organization_uuid uuid;
begin
  row_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  old_data := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end;
  entity_uuid := coalesce(nullif(row_data->>'id', '')::uuid, nullif(row_data->>'match_id', '')::uuid);
  tournament_uuid := nullif(row_data->>'tournament_id', '')::uuid;
  organization_uuid := nullif(row_data->>'org_id', '')::uuid;

  if organization_uuid is null and tournament_uuid is not null then
    select t.org_id into organization_uuid from public.tournaments t where t.id = tournament_uuid;
  end if;
  if organization_uuid is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  insert into public.audit_log(org_id, tournament_id, entity, entity_id, action, before_data, after_data, user_id)
  values (organization_uuid, tournament_uuid, tg_table_name, entity_uuid, tg_op, old_data,
          case when tg_op = 'DELETE' then null else row_data end, auth.uid());

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Audit data may contain roster details, so only organization owners and organizers can read it.
create trigger audit_tournaments after insert or update or delete on public.tournaments for each row execute function public.write_audit_log();
create trigger audit_rulesets after insert or update or delete on public.rulesets for each row execute function public.write_audit_log();
create trigger audit_teams after insert or update or delete on public.teams for each row execute function public.write_audit_log();
create trigger audit_registrations after insert or update or delete on public.registrations for each row execute function public.write_audit_log();
create trigger audit_registration_players after insert or update or delete on public.registration_players for each row execute function public.write_audit_log();
create trigger audit_phases after insert or update or delete on public.phases for each row execute function public.write_audit_log();
create trigger audit_groups after insert or update or delete on public.tournament_groups for each row execute function public.write_audit_log();
create trigger audit_group_teams after insert or update or delete on public.group_teams for each row execute function public.write_audit_log();
create trigger audit_courts after insert or update or delete on public.courts for each row execute function public.write_audit_log();
create trigger audit_matches after insert or update or delete on public.matches for each row execute function public.write_audit_log();
create trigger audit_match_sets after insert or update or delete on public.match_sets for each row execute function public.write_audit_log();

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.rulesets enable row level security;
alter table public.tournaments enable row level security;
alter table public.teams enable row level security;
alter table public.registrations enable row level security;
alter table public.registration_players enable row level security;
alter table public.phases enable row level security;
alter table public.tournament_groups enable row level security;
alter table public.group_teams enable row level security;
alter table public.courts enable row level security;
alter table public.matches enable row level security;
alter table public.match_sets enable row level security;
alter table public.audit_log enable row level security;

create policy "Organization members can read organizations" on public.organizations
for select to authenticated using (public.is_org_member(id));
create policy "Owners can update organizations" on public.organizations
for update to authenticated using (public.has_org_role(id, array['owner']))
with check (public.has_org_role(id, array['owner']));

create policy "Members can read memberships" on public.memberships
for select to authenticated using (public.is_org_member(org_id));
create policy "Owners can manage memberships" on public.memberships
for all to authenticated using (public.has_org_role(org_id, array['owner']))
with check (public.has_org_role(org_id, array['owner']));

create policy "Members can read rulesets" on public.rulesets
for select to authenticated using (public.is_org_member(org_id));
create policy "Organizers can manage rulesets" on public.rulesets
for all to authenticated using (public.has_org_role(org_id, array['owner', 'organizer']))
with check (public.has_org_role(org_id, array['owner', 'organizer']));

create policy "Members can read tournaments" on public.tournaments
for select to authenticated using (public.is_org_member(org_id));
create policy "Organizers can manage tournaments" on public.tournaments
for all to authenticated using (public.has_org_role(org_id, array['owner', 'organizer']))
with check (public.has_org_role(org_id, array['owner', 'organizer']));

create policy "Members can read teams" on public.teams
for select to authenticated using (public.is_org_member(org_id));
create policy "Organizers can manage teams" on public.teams
for all to authenticated using (public.has_org_role(org_id, array['owner', 'organizer']))
with check (public.has_org_role(org_id, array['owner', 'organizer']));

create policy "Members can read registrations" on public.registrations
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage registrations" on public.registrations
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read registration rosters" on public.registration_players
for select to authenticated using (public.can_manage_tournament(tournament_id));
create policy "Organizers can manage registration rosters" on public.registration_players
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read phases" on public.phases
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage phases" on public.phases
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read tournament groups" on public.tournament_groups
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage tournament groups" on public.tournament_groups
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read group teams" on public.group_teams
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage group teams" on public.group_teams
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read courts" on public.courts
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage courts" on public.courts
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read matches" on public.matches
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage matches" on public.matches
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Members can read match sets" on public.match_sets
for select to authenticated using (public.can_access_tournament(tournament_id));
create policy "Organizers can manage match sets" on public.match_sets
for all to authenticated using (public.can_manage_tournament(tournament_id))
with check (public.can_manage_tournament(tournament_id));

create policy "Organizers can read audit log" on public.audit_log
for select to authenticated using (public.has_org_role(org_id, array['owner', 'organizer']));

-- There are no anonymous policies on base tables. Public data will use narrow read-only RPCs.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
