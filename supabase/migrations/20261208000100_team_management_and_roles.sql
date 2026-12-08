-- Transactional operations for manual team registration and organization roles.

create or replace function public.register_team_to_tournament(
  p_tournament_id uuid,
  p_team_id uuid default null,
  p_name text default null,
  p_club text default null,
  p_city text default null,
  p_country text default null,
  p_coach_name text default null,
  p_strength smallint default 3
)
returns table (team_id uuid, registration_id uuid)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_org_id uuid;
  target_team_id uuid;
  target_registration_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not public.can_manage_tournament(p_tournament_id) then
    raise exception 'Organizer permission required';
  end if;

  select t.org_id into target_org_id
  from public.tournaments t
  where t.id = p_tournament_id;
  if target_org_id is null then
    raise exception 'Tournament not found';
  end if;

  if p_team_id is null then
    if length(trim(coalesce(p_name, ''))) = 0 then
      raise exception 'Team name is required';
    end if;
    insert into public.teams(org_id, name, club, city, country, coach_name)
    values (target_org_id, trim(p_name), nullif(trim(p_club), ''), nullif(trim(p_city), ''),
            nullif(trim(p_country), ''), nullif(trim(p_coach_name), ''))
    returning id into target_team_id;
  else
    select t.id into target_team_id
    from public.teams t
    where t.id = p_team_id and t.org_id = target_org_id;
    if target_team_id is null then
      raise exception 'Team does not belong to this organization';
    end if;
  end if;
  if p_strength is not null and p_strength not between 1 and 5 then
    raise exception 'Team strength must be between 1 and 5';
  end if;

  insert into public.registrations(org_id, tournament_id, team_id, status, source, strength)
  values (target_org_id, p_tournament_id, target_team_id, 'confirmed', 'manual', p_strength)
  on conflict (tournament_id, team_id) do nothing
  returning id into target_registration_id;

  if target_registration_id is null then
    select r.id into target_registration_id
    from public.registrations r
    where r.tournament_id = p_tournament_id and r.team_id = target_team_id;
  end if;

  return query select target_team_id, target_registration_id;
end;
$$;

create or replace function public.save_group_draw(
  p_tournament_id uuid,
  p_seed bigint,
  p_equity_index integer,
  p_assignments jsonb
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_phase_id uuid;
  target_phase_status text;
  target_group_count integer;
  confirmed_count integer;
  supplied_count integer;
  distinct_count integer;
  target_position integer;
begin
  if auth.uid() is null or not public.can_manage_tournament(p_tournament_id) then
    raise exception 'Organizer permission required';
  end if;
  if jsonb_typeof(p_assignments) <> 'array' or jsonb_array_length(p_assignments) < 2 then
    raise exception 'At least two team assignments are required';
  end if;
  if p_equity_index < 0 or p_equity_index > 100 then
    raise exception 'Equity index must be between 0 and 100';
  end if;

  select count(*) into confirmed_count
  from public.registrations r
  where r.tournament_id = p_tournament_id and r.status = 'confirmed';
  select count(*), count(distinct value->>'registration_id'), count(distinct value->>'group_name')
    into supplied_count, distinct_count, target_group_count
  from jsonb_array_elements(p_assignments) as assignments(value);
  if supplied_count <> confirmed_count or distinct_count <> confirmed_count then
    raise exception 'The draw must include every confirmed team exactly once';
  end if;
  if target_group_count < 2 then
    raise exception 'At least two groups are required';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_assignments) as assignments(value)
    left join public.registrations r on r.id = (value->>'registration_id')::uuid and r.tournament_id = p_tournament_id
    where r.id is null or r.status <> 'confirmed' or coalesce(trim(value->>'group_name'), '') = ''
  ) then
    raise exception 'The draw contains an invalid team or group';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_assignments) as assignments(value)
    join public.registrations r on r.id = (value->>'registration_id')::uuid and r.tournament_id = p_tournament_id
    join public.teams t on t.id = r.team_id
    where nullif(trim(t.club), '') is not null
    group by lower(trim(t.club)), value->>'group_name'
    having count(*) > 1
  ) then
    raise exception 'Teams from the same club cannot share a group';
  end if;

  select p.id, p.status into target_phase_id, target_phase_status
  from public.phases p
  where p.tournament_id = p_tournament_id and p.kind = 'groups'
  order by p.position limit 1;
  if target_phase_id is not null then
    if target_phase_status <> 'pending' or exists (select 1 from public.matches m where m.phase_id = target_phase_id) then
      raise exception 'Groups cannot be changed after matches have been generated';
    end if;
    delete from public.group_teams gt using public.tournament_groups g
    where gt.group_id = g.id and g.phase_id = target_phase_id;
    delete from public.tournament_groups g where g.phase_id = target_phase_id;
    update public.phases p
      set config = jsonb_build_object('seed', p_seed, 'equityIndex', p_equity_index, 'groupCount', target_group_count)
      where p.id = target_phase_id;
  else
    select coalesce(max(p.position), 0) + 1 into target_position
    from public.phases p where p.tournament_id = p_tournament_id;
    insert into public.phases(tournament_id, name, kind, position, config)
    values (p_tournament_id, 'Fase de grupos', 'groups', target_position,
            jsonb_build_object('seed', p_seed, 'equityIndex', p_equity_index, 'groupCount', target_group_count))
    returning id into target_phase_id;
  end if;

  insert into public.tournament_groups(phase_id, tournament_id, name, position)
  select target_phase_id, p_tournament_id, names.group_name,
         row_number() over (order by names.group_name)::integer
  from (select distinct value->>'group_name' as group_name from jsonb_array_elements(p_assignments) as assignments(value)) names;

  insert into public.group_teams(group_id, registration_id, tournament_id, slot)
  select g.id, (assignment.value->>'registration_id')::uuid, p_tournament_id,
         row_number() over (partition by g.id order by r.team_id)::integer
  from jsonb_array_elements(p_assignments) as assignment(value)
  join public.tournament_groups g on g.phase_id = target_phase_id and g.name = assignment.value->>'group_name'
  join public.registrations r on r.id = (assignment.value->>'registration_id')::uuid and r.tournament_id = p_tournament_id;

  return target_phase_id;
end;
$$;

create or replace function public.list_org_members(p_org_id uuid)
returns table (user_id uuid, email text, role text, created_at timestamptz)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_org_role(p_org_id, array['owner', 'organizer']) then
    raise exception 'Organizer permission required';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.created_at
    from public.memberships m
    join auth.users u on u.id = m.user_id
    where m.org_id = p_org_id
    order by case m.role when 'owner' then 1 when 'organizer' then 2 when 'scorer' then 3 else 4 end, u.email;
end;
$$;

create or replace function public.add_existing_org_member(p_org_id uuid, p_email text, p_role text)
returns public.memberships
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_user_id uuid;
  saved_membership public.memberships;
begin
  if auth.uid() is null or not public.has_org_role(p_org_id, array['owner']) then
    raise exception 'Organization owner permission required';
  end if;
  if p_role is null or p_role not in ('organizer', 'scorer', 'viewer') then
    raise exception 'Role must be organizer, scorer, or viewer';
  end if;

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null
  limit 1;
  if target_user_id is null then
    raise exception 'No confirmed account exists for this email yet';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'The owner account role cannot be changed here';
  end if;

  insert into public.memberships(org_id, user_id, role)
  values (p_org_id, target_user_id, p_role)
  on conflict (org_id, user_id) do update set role = excluded.role
  returning * into saved_membership;
  return saved_membership;
end;
$$;

revoke all on function public.register_team_to_tournament(uuid, uuid, text, text, text, text, text, smallint) from public;
revoke all on function public.save_group_draw(uuid, bigint, integer, jsonb) from public;
revoke all on function public.list_org_members(uuid) from public;
revoke all on function public.add_existing_org_member(uuid, text, text) from public;
grant execute on function public.register_team_to_tournament(uuid, uuid, text, text, text, text, text, smallint) to authenticated;
grant execute on function public.save_group_draw(uuid, bigint, integer, jsonb) to authenticated;
grant execute on function public.list_org_members(uuid) to authenticated;
grant execute on function public.add_existing_org_member(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
