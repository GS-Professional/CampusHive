begin;
create schema hive;
revoke all on schema hive from public;
grant usage on schema hive to authenticated;

create table hive.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120)
);
create table hive.domains (
  domain text primary key check (domain = lower(trim(domain)) and domain !~ '[@[:space:]]' and domain <> ''),
  campus uuid not null references hive.institutions
);
create table hive.members (
  id uuid primary key references auth.users on delete cascade,
  campus uuid not null references hive.institutions,
  role text not null default 'student' check (role in ('student','ta','faculty','moderator')),
  active boolean not null default true,
  name text not null default 'New student' check (length(trim(name)) between 1 and 60),
  programme text not null default '' check (length(programme) <= 80),
  department text not null default '' check (length(department) <= 100),
  batch text not null default '' check (batch = '' or batch ~ '^[0-9]{4}$'),
  bio text not null default '' check (length(bio) <= 400),
  interests text not null default '' check (length(interests) <= 160)
);
create index members_campus on hive.members(campus) where active;
alter table hive.members enable row level security;
alter table hive.domains enable row level security;
alter table hive.institutions enable row level security;

-- The database resolves membership from the authenticated account on every request.
-- A changed domain never transfers an existing profile or privileges automatically.
create function hive.current_campus() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.campus from hive.members m
  join auth.users u on m.id = u.id
  join hive.domains d on d.campus = m.campus and d.domain = lower(split_part(u.email,'@',2))
  where m.id = auth.uid() and m.active and u.email_confirmed_at is not null
    and u.email ~ '^[^@]+@[^@]+$'
$$;
revoke all on function hive.current_campus() from public, anon;
grant execute on function hive.current_campus() to authenticated;

create policy campus_read on hive.members for select to authenticated
  using (active and campus = (select hive.current_campus()));
create policy own_profile on hive.members for update to authenticated
  using (id = (select auth.uid()) and active and campus = (select hive.current_campus()))
  with check (id = (select auth.uid()) and active and campus = (select hive.current_campus()));
create policy own_campus on hive.institutions for select to authenticated
  using (id = (select hive.current_campus()));
revoke all on all tables in schema hive from public, anon, authenticated;
grant select on hive.members, hive.institutions to authenticated;
grant update(name, programme, department, batch, bio, interests) on hive.members to authenticated;

create function public.join_campus() returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into hive.members(id,campus)
    select u.id,d.campus from auth.users u
    join hive.domains d on lower(split_part(u.email,'@',2)) = d.domain
    where u.id = auth.uid() and u.email_confirmed_at is not null
      and u.email ~ '^[^@]+@[^@]+$'
    on conflict(id) do nothing;
  if hive.current_campus() is null then
    raise insufficient_privilege using message = 'Campus access unavailable';
  end if;
end
$$;

create function public.campus_profile(target uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(m) - 'active' || jsonb_build_object('institution',i.name)
  from hive.members m join hive.institutions i on i.id=m.campus
  where m.id=coalesce(target,auth.uid())
$$;

create function public.save_profile(p jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  update hive.members set name=trim(p->>'name'), department=p->>'department',
    programme=p->>'programme', batch=p->>'batch', bio=p->>'bio', interests=p->>'interests'
    where id=auth.uid();
  return public.campus_profile();
end
$$;
revoke all on function public.join_campus(), public.campus_profile(uuid), public.save_profile(jsonb) from public, anon;
grant execute on function public.join_campus(), public.campus_profile(uuid), public.save_profile(jsonb) to authenticated;
commit;
