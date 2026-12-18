begin;
create table hive.rooms (
 id uuid primary key default gen_random_uuid(),
 chat uuid not null references hive.chats on delete cascade,
 post uuid not null references hive.posts on delete cascade,
 created timestamptz not null default now(),
 unique(chat,post)
);
create table hive.room_updates (
 room uuid references hive.rooms on delete cascade,
 seq bigint generated always as identity,
 actor uuid not null,
 nonce uuid not null,
 delta text not null check (length(delta) between 4 and 100000 and delta ~ '^[a-zA-Z0-9+/]+={0,2}$'),
 primary key(room,seq), unique(room,actor,nonce)
);
revoke all on hive.rooms,hive.room_updates from public,anon,authenticated;

-- Realtime publishes a wake-up signal only. The payload is read through the RPC.
create table public.room_signals (
 room uuid primary key references hive.rooms on delete cascade,
 revision bigint not null
);
alter table public.room_signals enable row level security;
revoke all on public.room_signals from public,anon,authenticated;
grant select on public.room_signals to authenticated;
create function hive.room_access(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from hive.rooms r
 join hive.chats c on c.id=r.chat
 join hive.posts p on p.id=r.post
 join hive.courses k on k.id=p.course
 join hive.members other on other.id=case when auth.uid()=c.requester then c.recipient else c.requester end
 where r.id=target and auth.uid() in(c.requester,c.recipient)
 and c.state='accepted' and not hive.blocked(c.requester,c.recipient)
 and other.active and other.campus=k.campus and k.campus=hive.current_campus())
$$;
revoke all on function hive.room_access(uuid) from public,anon;
grant execute on function hive.room_access(uuid) to authenticated;
create policy participant_signal on public.room_signals for select to authenticated using(hive.room_access(room));
do $$
begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.room_signals;
 end if;
end $$;

create function public.collaboration(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 school uuid:=hive.current_campus();
 op text:=p->>'action';
 peer uuid:=(p->>'peer')::uuid;
 target uuid:=(p->>'room')::uuid;
 question uuid:=(p->>'post')::uuid;
 pair uuid;
 serial bigint;
begin
 if school is null then raise insufficient_privilege; end if;
 if op='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',m.name,'title',t.title,'body',t.body) order by r.created desc)
    from hive.rooms r join hive.chats c on c.id=r.chat
    join hive.members m on m.id=case when me=c.requester then c.recipient else c.requester end
    join hive.posts t on t.id=r.post
    where me in (c.requester,c.recipient) and hive.room_access(r.id)),'[]');
 elsif op='open' then
  select c.id into pair from hive.chats c join hive.members m on m.id=peer
   where ((c.requester=me and c.recipient=peer) or (c.recipient=me and c.requester=peer))
    and c.state='accepted' and not hive.blocked(me,peer) and m.active and m.campus=school for update of c;
  if pair is null or not exists(select from hive.posts t join hive.courses k on k.id=t.course
    where t.id=question and t.kind='question' and k.campus=school) then raise insufficient_privilege; end if;
  insert into hive.rooms(chat,post) values(pair,question) on conflict do nothing returning id into target;
  if found then
   perform hive.charge('open_room',10);
   insert into public.hive_alerts(recipient,label) values(peer,'New doubt room · Open Rooms');
  else
   select id into target from hive.rooms where chat=pair and post=question;
  end if;
  return jsonb_build_object('id',target);
 end if;
 if not hive.room_access(target) then raise insufficient_privilege; end if;
 if op='push' then
  -- Allocate sequence numbers under the room lock to preserve commit order.
  perform 1 from hive.rooms where id=target for update;
  if not hive.room_access(target) then raise insufficient_privilege; end if;
  perform hive.charge('room_update',180);
  insert into hive.room_updates(room,actor,nonce,delta)
   values(target,me,(p->>'nonce')::uuid,p->>'delta')
   on conflict(room,actor,nonce) do nothing returning seq into serial;
  if found then
   insert into public.room_signals values(target,serial)
    on conflict(room) do update set revision=excluded.revision;
  end if;
  return '{"ok":true}';
 elsif op='pull' then
  return coalesce((select jsonb_agg(u order by seq) from
    (select seq,delta from hive.room_updates where room=target and seq>coalesce((p->>'after')::bigint,0)
       order by seq limit 25) u),'[]');
 end if;
 raise insufficient_privilege;
end $$;
revoke all on function public.collaboration(jsonb) from public,anon;
grant execute on function public.collaboration(jsonb) to authenticated;
commit;
