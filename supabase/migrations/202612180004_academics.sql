begin;
create table hive.revision(
 student uuid references hive.members on delete cascade,
 course uuid references hive.courses on delete cascade,
 topic text, primary key(student,course,topic)
);
create table hive.editions(
 id uuid primary key default gen_random_uuid(),
 course uuid not null references hive.courses on delete cascade,
 topics text[] not null, recorded timestamptz not null default clock_timestamp()
);
insert into hive.editions(course,topics) select id,topics from hive.courses;
create function hive.snapshot_topics() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' or new.topics is distinct from old.topics then
  insert into hive.editions(course,topics) values(new.id,new.topics);
 end if;
 return new;
end $$;
create trigger edition after insert or update of topics on hive.courses for each row execute function hive.snapshot_topics();
alter table hive.posts add column version int not null default 1;
create table hive.edits(
 post uuid references hive.posts on delete cascade, version int,
 body text not null, replaced timestamptz not null default now(), primary key(post,version)
);
create table hive.endorsements(
 reply uuid references hive.replies on delete cascade,
 staff uuid references hive.members on delete cascade, primary key(reply,staff)
);
create table hive.annotations(
 id uuid primary key default gen_random_uuid(), post uuid not null references hive.posts on delete cascade,
 author uuid not null references hive.members on delete cascade,
 page int not null check(page between 1 and 10000),
 x int not null check(x>=0), y int not null check(y>=0),
 w int not null check(w>0 and w+x<=10000), h int not null check(h>0 and h+y<=10000),
 private boolean not null, body text not null check(length(trim(body)) between 1 and 2000),
 parent uuid references hive.annotations on delete cascade,
 created timestamptz default clock_timestamp()
);
create index annotation_page on hive.annotations(post,page);
create table hive.listings(
 id uuid primary key default gen_random_uuid(),
 owner uuid not null references hive.members on delete cascade,
 kind text not null check(kind in ('mentor','project')),
 title text not null check(length(trim(title)) between 1 and 100),
 details text not null check(length(trim(details)) between 1 and 1500),
 available boolean not null default true, created timestamptz default now()
);
create table hive.applications(
 listing uuid references hive.listings on delete cascade,
 applicant uuid references hive.members on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','declined')),
 primary key(listing,applicant)
);
revoke all on hive.revision,hive.editions,hive.edits,hive.endorsements,hive.annotations,hive.listings,hive.applications from public,authenticated,anon;

create function public.academic(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 campus_id uuid:=hive.current_campus();
 op text:=p->>'action';
 c hive.courses;
 t hive.posts;
 listing_row hive.listings;
 pin hive.annotations;
 candidate uuid:=(p->>'applicant')::uuid;
begin
 if campus_id is null then raise insufficient_privilege; end if;
 if op='directory' then
  return coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object(
    'name',m.name,'status',(select status from hive.applications where listing=l.id and applicant=me),
    'requests',case when l.owner=me then coalesce((select jsonb_agg(jsonb_build_object('id',a.applicant,'name',s.name,'status',a.status))
       from hive.applications a join hive.members s on s.id=a.applicant
       where a.listing=l.id and s.campus=campus_id and s.active and not hive.blocked(me,s.id)),'[]') else '[]' end
    ) order by l.created desc)
   from hive.listings l join hive.members m on m.id=l.owner
   where m.active and m.campus=campus_id and not hive.blocked(me,m.id)
     and (l.available or l.owner=me or exists(select from hive.applications where listing=l.id and applicant=me))),'[]');
 elsif op='list' then
  perform hive.charge('list',5);
  insert into hive.listings(owner,kind,title,details) values(me,p->>'kind',p->>'title',p->>'details');
 elsif op in ('apply','decide','availability') then
  select l.* into listing_row from hive.listings l join hive.members m on m.id=l.owner
   where l.id=(p->>'listing')::uuid and m.campus=campus_id and m.active and not hive.blocked(me,m.id) for update of l;
  if not found then raise insufficient_privilege; end if;
  if op='apply' and listing_row.owner<>me and listing_row.available then
   perform hive.charge('apply',10);
   insert into hive.applications(listing,applicant) values(listing_row.id,me);
   insert into public.hive_alerts(recipient,label) values(listing_row.owner,'New request · '||listing_row.title);
  elsif op='availability' and listing_row.owner=me then
   update hive.listings set available=(p->>'enabled')::boolean where id=listing_row.id;
  elsif op='decide' and listing_row.owner=me and not hive.blocked(me,candidate)
     and exists(select from hive.members where id=candidate and campus=campus_id and active) then
   update hive.applications set status=p->>'status' where listing=listing_row.id and applicant=candidate
     and status='pending' and p->>'status' in ('accepted','declined');
   if not found then raise insufficient_privilege; end if;
   insert into public.hive_alerts(recipient,label) values(candidate,'Request '||(p->>'status')||' · '||listing_row.title);
  else raise insufficient_privilege; end if;
 elsif op in ('study','progress','candidates') then
  select * into c from hive.courses where campus=campus_id and id=(p->>'course')::uuid;
  if not found then raise insufficient_privilege; end if;
  if op='candidates' then
   return coalesce((select jsonb_agg(row_data) from (select id,title,topic,accepted is not null as solved
    from hive.posts where course=c.id and kind='question' order by created desc limit 500) row_data),'[]');
  elsif op='study' then
   return jsonb_build_object(
    'versions',(select jsonb_agg(jsonb_build_object('topics',topics,'recorded',recorded) order by recorded desc) from hive.editions where course=c.id),
    'done',coalesce((select jsonb_agg(topic) from hive.revision where student=me and course=c.id),'[]'),
    'counts',coalesce((select jsonb_object_agg(topic,n) from (select topic,count(*) n from hive.posts where course=c.id group by topic) totals),'{}'));
  elsif not exists(select from hive.editions where course=c.id and (p->>'topic')=any(topics)) then raise insufficient_privilege;
  elsif (p->>'enabled')::boolean then
   insert into hive.revision values(me,c.id,p->>'topic') on conflict do nothing;
  else delete from hive.revision where student=me and course=c.id and topic=p->>'topic';
  end if;
 else
  select h.* into t from hive.posts h join hive.courses k on h.course=k.id
    where k.campus=campus_id and h.id=(p->>'post')::uuid;
  if not found then raise insufficient_privilege; end if;
  if op='preview' then
   return jsonb_build_object('body',t.body,'answer',(select body from hive.replies where id=t.accepted and post=t.id));
  elsif op='history' then
   return jsonb_build_object('version',t.version,'body',t.body,'edits',
     coalesce((select jsonb_agg(e order by version desc) from hive.edits e where post=t.id),'[]'));
  elsif op='edit' and t.author=me then
   perform hive.charge('edit',10);
   update hive.posts set body=p->>'body',version=version+1 where id=t.id and version=t.version and version=(p->>'version')::int;
   if not found then raise sqlstate 'PT409' using message='Stale edit'; end if;
   insert into hive.edits values(t.id,t.version,t.body,now());
  elsif op='badges' then
   return coalesce((select jsonb_agg(distinct r.id) from hive.replies r join hive.endorsements e on e.reply=r.id
    join hive.members m on m.id=e.staff where r.post=t.id and m.active and m.campus=campus_id and m.role in ('ta','faculty')),'[]');
  elsif op='endorse' and exists(select from hive.members where id=me and role in ('ta','faculty'))
    and exists(select from hive.replies where id=(p->>'reply')::uuid and post=t.id and author<>me) then
   if (p->>'enabled')::boolean then insert into hive.endorsements values((p->>'reply')::uuid,me) on conflict do nothing;
   else delete from hive.endorsements where staff=me and reply=(p->>'reply')::uuid; end if;
  elsif op in ('pins','annotate','respond') and t.attachment like '%.pdf' then
   if op='pins' then
    return coalesce((select jsonb_agg((to_jsonb(a)-'author')||jsonb_build_object('name',m.name) order by a.created)
      from hive.annotations a join hive.members m on m.id=a.author where a.post=t.id and (not a.private or a.author=me)
      and a.page=(p->>'page')::int),'[]');
   end if;
   perform hive.charge('annotate',20);
   if op='annotate' then
    insert into hive.annotations(post,author,page,x,y,w,h,private,body)
     values(t.id,me,(p->>'page')::int,(p->>'x')::int,(p->>'y')::int,(p->>'w')::int,(p->>'h')::int,(p->>'private')::boolean,p->>'body');
   else
    select * into pin from hive.annotations where post=t.id and id=(p->>'parent')::uuid and parent is null and not private;
    if not found then raise insufficient_privilege; end if;
    insert into hive.annotations(post,author,page,x,y,w,h,private,body,parent)
     values(t.id,me,pin.page,pin.x,pin.y,pin.w,pin.h,false,p->>'body',pin.id);
   end if;
  else raise insufficient_privilege; end if;
 end if;
 return '{"ok":true}';
end $$;
revoke all on function public.academic(jsonb) from public,anon;
grant execute on function public.academic(jsonb) to authenticated;
commit;
