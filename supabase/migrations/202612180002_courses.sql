begin;
create table hive.courses(
 id uuid primary key default gen_random_uuid(),
 campus uuid not null references hive.institutions,
 code text not null, title text not null, topics text[] not null,
 unique(campus,code), check(cardinality(topics)>0)
);
create table hive.posts(
 id uuid primary key default gen_random_uuid(),
 course uuid not null references hive.courses,
 topic text not null, kind text not null check(kind in ('question','note')),
 author uuid references hive.members on delete set null,
 title text not null check(length(btrim(title)) between 1 and 160),
 body text not null check(length(btrim(body)) between 1 and 12000),
 attachment text, accepted uuid, created timestamptz not null default now()
);
create index course_posts on hive.posts(course,created desc);
create table hive.replies(
 id uuid primary key default gen_random_uuid(),
 post uuid not null references hive.posts on delete cascade,
 author uuid references hive.members on delete set null,
 body text not null check(length(btrim(body)) between 1 and 12000),
 created timestamptz not null default now(), unique(post,id)
);
alter table hive.posts add foreign key(id,accepted) references hive.replies(post,id);
create table hive.marks(
 post uuid references hive.posts on delete cascade,
 member uuid references hive.members on delete cascade,
 kind text check(kind in ('vote','save')), primary key(post,member,kind)
);
-- No client table grants. All operations enter through one campus-scoped RPC.
revoke all on hive.courses,hive.posts,hive.replies,hive.marks from public, anon, authenticated;
create function public.course_board(p jsonb) returns jsonb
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
 if action='courses' then
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.code) from hive.courses c where campus=campus_id),'[]');
 elsif action='publish' then
  if not exists(select from hive.courses c where c.campus=campus_id and c.id=course_id and (p->>'topic')=any(c.topics))
    then raise insufficient_privilege; end if;
  if file_path is not null and (file_path !~ ('^'||campus_id||'/'||actor||'/[a-f0-9-]{36}[.](pdf|png|jpg)$')
     or not exists(select from storage.objects where bucket_id='course-files' and name=file_path))
    then raise insufficient_privilege; end if;
  insert into hive.posts(course,topic,kind,author,title,body,attachment)
    values(course_id,p->>'topic',p->>'kind',actor,p->>'title',p->>'body',file_path) returning * into item;
  return jsonb_build_object('id',item.id);
 elsif action='feed' then
  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.created desc,row_data.id),'[]') into result from (
    select t.*,coalesce(m.name,'Former member') as writer,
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
  return coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('writer',coalesce(m.name,'Former member')) order by r.created,r.id)
    from hive.replies r left join hive.members m on m.id=r.author where r.post=item.id),'[]');
 elsif action='reply' then
  insert into hive.replies(post,author,body) values(item.id,actor,p->>'body');
 elsif action='accept' and item.kind='question' and item.author=actor then
  if not exists(select from hive.replies where post=item.id and id=(p->>'reply')::uuid)
    then raise insufficient_privilege; end if;
  update hive.posts set accepted=(p->>'reply')::uuid where id=item.id;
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
revoke all on function public.course_board(jsonb) from public,anon;
grant execute on function public.course_board(jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('course-files','course-files',false,5242880,array['application/pdf','image/png','image/jpeg']);
create policy upload_course_file on storage.objects for insert to authenticated
 with check(bucket_id='course-files' and split_part(name,'/',1)=hive.current_campus()::text
 and split_part(name,'/',2)=auth.uid()::text and name ~ '^[^/]+/[^/]+/[a-f0-9-]{36}[.](pdf|png|jpg)$');
create function hive.can_read_file(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from hive.posts t join hive.courses c on c.id=t.course where c.campus=hive.current_campus() and t.attachment=path)
$$;
revoke all on function hive.can_read_file(text) from public,anon;
grant execute on function hive.can_read_file(text) to authenticated;
create policy read_course_file on storage.objects for select to authenticated
 using(bucket_id='course-files' and hive.can_read_file(name));
commit;
