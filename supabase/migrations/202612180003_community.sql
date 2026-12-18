begin;
alter table hive.posts add column anonymous boolean not null default false;
alter table hive.posts add constraint anonymous_question_only
 check(not anonymous or (kind='question' and attachment is null));

create table hive.chats(
 id uuid primary key default gen_random_uuid(),
 requester uuid not null references hive.members on delete cascade,
 recipient uuid not null references hive.members on delete cascade,
 state text not null check(state in ('pending','accepted','declined')),
 check(requester<>recipient)
);
create unique index chat_pair on hive.chats(least(requester,recipient),greatest(requester,recipient));
create table hive.blocks(
 actor uuid references hive.members on delete cascade,
 peer uuid references hive.members on delete cascade, primary key(actor,peer)
);
create table hive.messages(
 id uuid primary key default gen_random_uuid(),
 chat uuid not null references hive.chats on delete cascade,
 sender uuid not null references hive.members on delete cascade,
 body text not null check(length(trim(body)) between 1 and 6000),
 attachment text unique, created timestamptz not null default now()
);
create index message_history on hive.messages(chat,created desc,id);
create table hive.reports(
 id uuid primary key default gen_random_uuid(), campus uuid not null references hive.institutions,
 reporter uuid not null references hive.members, subject uuid not null references hive.members,
 reason text not null check(length(trim(reason)) between 1 and 500),
 evidence text not null, created timestamptz default now(),
 reviewer uuid references hive.members, outcome text, reviewed timestamptz
);
revoke all on hive.chats,hive.messages,hive.blocks,hive.reports from public,anon,authenticated;

-- Realtime carries only small, recipient-scoped notifications, never chat bodies.
create table public.hive_alerts(
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references hive.members on delete cascade,
 label text not null, seen boolean not null default false, created timestamptz default now()
);
create index alert_history on public.hive_alerts(recipient,created desc);
alter table public.hive_alerts enable row level security;
revoke all on public.hive_alerts from public,anon,authenticated;
grant select on public.hive_alerts to authenticated;
create policy own_alerts on public.hive_alerts for select to authenticated
 using(recipient=auth.uid() and hive.current_campus() is not null);
do $$
begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.hive_alerts;
 end if;
end $$;

create function hive.blocked(a uuid,b uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from hive.blocks where (actor=a and peer=b) or (actor=b and peer=a))
$$;
revoke all on function hive.blocked(uuid,uuid) from public,anon,authenticated;

-- One counter per actor and operation. Concurrent writes serialize on the same key.
create table hive.activity_limits(
 actor uuid references hive.members on delete cascade, operation text,
 window_start timestamptz not null, used integer not null, primary key(actor,operation)
);
revoke all on hive.activity_limits from public,anon,authenticated;
create function hive.charge(op text,cap integer) returns void language plpgsql set search_path='' as $$
declare
 slot timestamptz:=date_trunc('minute',statement_timestamp());
 consumed integer;
begin
 insert into hive.activity_limits as l values(auth.uid(),op,slot,1)
 on conflict(actor,operation) do update set
  used=case when l.window_start<slot then 1 else l.used+1 end,
  window_start=greatest(l.window_start,slot)
 returning used into consumed;
 if consumed>cap then raise sqlstate 'PT429' using message='Slow down'; end if;
end $$;
revoke all on function hive.charge(text,integer) from public,anon,authenticated;

create function public.community(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 school uuid:=hive.current_campus();
 op text:=p->>'action';
 other uuid:=(p->>'peer')::uuid;
 room hive.chats;
 target uuid;
 evidence_text text;
 file_path text:=p->>'attachment';
 result jsonb;
begin
 if school is null then raise insufficient_privilege; end if;
 if op in ('send','request','report','block') then
  perform hive.charge(op,case op when 'send' then 40 when 'block' then 15 else 5 end);
 end if;
 if op='inbox' then
  return jsonb_build_object(
   'people',coalesce((select jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.name,'department',m.department,
    'state',case when b.actor is not null then 'blocked'
     when c.state='pending' then case when c.recipient=me then 'incoming' else 'sent' end
     when c.state='declined' and c.recipient=me then 'available'
     else coalesce(c.state,'available') end
    ) order by m.name,m.id)
    from hive.members m left join hive.chats c on
      (c.requester=me and c.recipient=m.id) or (c.requester=m.id and c.recipient=me)
    left join hive.blocks b on b.actor=me and b.peer=m.id
    where m.campus=school and m.active and m.id<>me
     and (b.actor is not null or not hive.blocked(me,m.id))),'[]'),
   'alerts',coalesce((select jsonb_agg(a order by a.created desc) from
    (select id,label,seen,created from public.hive_alerts where recipient=me order by created desc limit 50) a),'[]'));
 elsif op='seen' then
  update public.hive_alerts set seen=true where recipient=me and not seen;
  return '{"ok":true}';
 elsif op='report' then
  if p->>'post' is not null then
   select t.author,t.title||E'\n'||t.body into target,evidence_text
   from hive.posts t join hive.courses c on c.id=t.course
   where t.id=(p->>'post')::uuid and c.campus=school;
  elsif p->>'reply' is not null then
   select r.author,r.body into target,evidence_text from hive.replies r
   join hive.posts t on t.id=r.post join hive.courses c on c.id=t.course
   where r.id=(p->>'reply')::uuid and c.campus=school;
  else
   select m.sender,m.body into target,evidence_text from hive.messages m join hive.chats c on c.id=m.chat
   where m.id=(p->>'message')::uuid and me in (c.requester,c.recipient);
  end if;
  if target is null or target=me then raise insufficient_privilege; end if;
  insert into hive.reports(campus,reporter,subject,reason,evidence)
   values(school,me,target,p->>'reason',evidence_text);
  return '{"ok":true}';
 elsif op in ('reports','resolve','suspend') then
  if not exists(select from hive.members where id=me and role='moderator') then raise insufficient_privilege; end if;
  if op='reports' then
   return coalesce((select jsonb_agg(r order by r.created) from hive.reports r
    where campus=school and reviewer is null and subject<>me and reporter<>me),'[]');
  end if;
  update hive.reports set reviewer=me,outcome=op,reviewed=now()
   where id=(p->>'report')::uuid and campus=school and reviewer is null and reporter<>me and subject<>me
   returning subject into target;
  if not found then raise insufficient_privilege; end if;
  if op='suspend' then
   update hive.members set active=false where id=target and campus=school and role='student';
   if not found then raise insufficient_privilege; end if;
  end if;
  return '{"ok":true}';
 end if;
 if me=other or not exists(select from hive.members where id=other and active and campus=school)
  then raise insufficient_privilege; end if;
 -- Serialize requests, sends and blocks for a pair, including first contact.
 perform pg_advisory_xact_lock(hashtextextended(least(me,other)::text||greatest(me,other)::text,0));
 select * into room from hive.chats where
  (requester=me and recipient=other) or (recipient=me and requester=other);
 if op='block' then
  insert into hive.blocks values(me,other) on conflict do nothing;
  update hive.chats set state='declined',recipient=me,requester=other where id=room.id;
  insert into public.hive_alerts(recipient,label) values(other,'Conversation availability changed');
 elsif op='unblock' then
  delete from hive.blocks where actor=me and peer=other;
 elsif hive.blocked(me,other) then raise insufficient_privilege;
 elsif op='request' and (room.id is null or (room.state='declined' and room.recipient=me)) then
  if room.id is null then
   insert into hive.chats(requester,recipient,state) values(me,other,'pending');
  else
   update hive.chats set requester=me,recipient=other,state='pending' where id=room.id;
  end if;
  insert into public.hive_alerts(recipient,label) values(other,'New chat request');
 elsif op in ('accept','decline') and room.state='pending' and room.recipient=me then
  update hive.chats set state=case when op='accept' then 'accepted' else 'declined' end where id=room.id;
  insert into public.hive_alerts(recipient,label) values(other,case when op='accept' then 'Chat request accepted' else 'Chat request declined' end);
 elsif room.state='accepted' and op='history' then
  select coalesce(jsonb_agg(m order by created,id),'[]') into result from
   (select id,sender,body,attachment,created from hive.messages where chat=room.id
    order by created desc,id desc limit 100 offset greatest(0,(p->>'offset')::integer)) m;
  return result;
 elsif room.state='accepted' and op='send' then
  if file_path is not null and (file_path !~ ('^'||me||'/[a-f0-9-]{36}[.](png|jpg|pdf)$')
   or not exists(select from storage.objects where bucket_id='chat-files' and name=file_path))
   then raise insufficient_privilege; end if;
  insert into hive.messages(chat,sender,body,attachment) values(room.id,me,p->>'body',file_path);
  insert into public.hive_alerts(recipient,label,seen) values(other,'New private message',false),(me,'Message sent',true);
 else raise insufficient_privilege;
 end if;
 return '{"ok":true}';
end $$;
revoke all on function public.community(jsonb) from public,anon;
grant execute on function public.community(jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('chat-files','chat-files',false,5242880,array['application/pdf','image/png','image/jpeg']);
create policy upload_chat_file on storage.objects for insert to authenticated
 with check(bucket_id='chat-files' and hive.current_campus() is not null
 and name ~ ('^'||auth.uid()||'/[a-f0-9-]{36}[.](png|jpg|pdf)$'));
create function hive.chat_file(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from hive.messages m join hive.chats c on m.chat=c.id
 join hive.members peer on peer.id=case when c.requester=auth.uid() then c.recipient else c.requester end
 where m.attachment=path and c.state='accepted' and auth.uid() in (c.recipient,c.requester)
 and peer.campus=hive.current_campus() and peer.active and not hive.blocked(c.requester,c.recipient))
$$;
revoke all on function hive.chat_file(text) from public,anon;
grant execute on function hive.chat_file(text) to authenticated;
create policy read_chat_file on storage.objects for select to authenticated
 using(bucket_id='chat-files' and hive.chat_file(name));

create or replace function public.course_board(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 campus_id uuid := hive.current_campus();
 actor uuid := auth.uid();
 action text := p->>'action';
 item hive.posts;
 course_id uuid := (p->>'course')::uuid;
 file_path text := p->>'attachment';
 result jsonb;
begin
 if campus_id is null then raise insufficient_privilege; end if;
 if action in ('publish','reply','accept') then perform hive.charge(action,15); end if;
 if action='courses' then
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.code) from hive.courses c where campus=campus_id),'[]');
 elsif action='publish' then
  if not exists(select from hive.courses c where c.campus=campus_id and c.id=course_id and (p->>'topic')=any(c.topics))
    then raise insufficient_privilege; end if;
  if file_path is not null and (file_path !~ ('^'||campus_id||'/'||actor||'/[a-f0-9-]{36}[.](pdf|png|jpg)$')
     or not exists(select from storage.objects where bucket_id='course-files' and name=file_path))
    then raise insufficient_privilege; end if;
  insert into hive.posts(course,topic,kind,author,title,body,attachment,anonymous)
    values(course_id,p->>'topic',p->>'kind',actor,p->>'title',p->>'body',file_path,coalesce((p->>'anonymous')::boolean,false)) returning * into item;
  return jsonb_build_object('id',item.id);
 elsif action='feed' then
  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.created desc,row_data.id),'[]') into result from (
    select t.id,t.course,t.topic,t.kind,t.title,t.body,t.attachment,t.accepted,t.created,t.anonymous,
      case when not t.anonymous or t.author=actor then t.author end as author,
      case when t.anonymous then 'Anonymous asker' else coalesce(m.name,'Former member') end as writer,
      (select count(*) from hive.replies where post=t.id) as responses,
      (select count(*) from hive.marks where post=t.id and kind='vote') as votes,
      exists(select from hive.marks where post=t.id and member=actor and kind='vote') as voted,
      exists(select from hive.marks where post=t.id and member=actor and kind='save') as saved
    from hive.posts t join hive.courses c on c.id=t.course left join hive.members m on m.id=t.author
    where c.campus=campus_id and (course_id is null or course_id=c.id)
    and (p->>'topic' is null or t.topic=p->>'topic')
    and (coalesce(p->>'filter','') in ('','all') or t.kind=p->>'filter'
      or (p->>'filter'='open' and t.kind='question' and t.accepted is null)
      or (p->>'filter'='saved' and exists(select from hive.marks where member=actor and post=t.id and kind='save')))
    and (coalesce(p->>'q','')='' or strpos(lower(concat_ws(' ',t.title,t.body,t.topic,c.code,c.title)),lower(p->>'q'))>0
      or exists(select from hive.replies r where r.post=t.id and strpos(lower(r.body),lower(p->>'q'))>0))
    order by t.created desc,t.id limit 20 offset greatest(0,(p->>'offset')::integer)
  ) row_data;
  return result;
 end if;
 select t.* into item from hive.posts t join hive.courses c on c.id=t.course
   where t.id=(p->>'post')::uuid and c.campus=campus_id;
 if not found then raise insufficient_privilege; end if;
 if action='replies' then
  return coalesce((select jsonb_agg((to_jsonb(r)-'author')||jsonb_build_object('writer',
     case when item.anonymous and r.author=item.author then 'Anonymous asker' else coalesce(m.name,'Former member') end) order by r.created,r.id)
    from hive.replies r left join hive.members m on m.id=r.author where r.post=item.id),'[]');
 elsif action='reply' then
  insert into hive.replies(post,author,body) values(item.id,actor,p->>'body');
  if item.author<>actor and not hive.blocked(actor,item.author) then
   insert into public.hive_alerts(recipient,label) values(item.author,'New reply · '||item.title);
  end if;
 elsif action='accept' and item.kind='question' and item.author=actor then
  if not exists(select from hive.replies where post=item.id and id=(p->>'reply')::uuid)
    then raise insufficient_privilege; end if;
  update hive.posts set accepted=(p->>'reply')::uuid where id=item.id;
  insert into public.hive_alerts(recipient,label)
   select author,'Answer accepted · '||item.title from hive.replies
   where id=(p->>'reply')::uuid and author<>actor and not hive.blocked(actor,author)
    and item.accepted is distinct from id;
 elsif action in ('vote','save') then
  if (p->>'enabled')::boolean then
   insert into hive.marks values(item.id,actor,action) on conflict do nothing;
  else
   delete from hive.marks where member=actor and post=item.id and kind=action;
  end if;
 else raise insufficient_privilege;
 end if;
 return '{"ok":true}';
end $$;
commit;
