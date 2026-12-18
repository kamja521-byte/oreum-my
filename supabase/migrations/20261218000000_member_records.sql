-- 로그인하고 쓰는 사람의 기록 세 가지: 내 계획, 달리기 기록, 찜
-- 이름, 전화번호, 위치, 대화 원문을 넣는 칸은 일부러 만들지 않았어요.

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task text not null check (task in ('run', 'checkout', 'activity')),
  title text not null check (char_length(title) between 1 and 120),
  slots jsonb not null check (jsonb_typeof(slots) = 'object' and octet_length(slots::text) <= 1000),
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and octet_length(lines::text) <= 12000),
  created_at timestamptz not null default now(),
  -- 비행기 시각과 아이 나이대가 들어 있어서 30일 뒤 지워요
  expires_at timestamptz not null default now() + interval '30 days' check (expires_at <= created_at + interval '30 days')
);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id text not null check (char_length(course_id) <= 60),
  from_id text not null check (char_length(from_id) <= 60),
  km numeric(4, 1) not null check (km > 0 and km < 100),
  minutes int not null check (minutes between 1 and 1000),
  ran_on date not null,
  night boolean not null default false,
  party int not null default 1 check (party between 1 and 9),
  lang text not null default 'ko' check (lang in ('ko', 'en', 'zh')),
  shape text not null default 'square' check (shape in ('square', 'story')),
  created_at timestamptz not null default now()
);

create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('course', 'station', 'place', 'oreum', 'activity')),
  item_id text not null check (char_length(item_id) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (user_id, kind, item_id)
);

create index plans_user_idx on public.plans (user_id, created_at desc);
create index plans_expires_idx on public.plans (expires_at);
create index runs_user_idx on public.runs (user_id, ran_on desc);

-- 본인 기록만 보고, 넣고, 지울 수 있어요. 고치기는 없어요
alter table public.plans enable row level security;
alter table public.runs enable row level security;
alter table public.favorites enable row level security;

revoke all on public.plans, public.runs, public.favorites from anon, authenticated;
grant select, delete on public.plans, public.runs, public.favorites to authenticated;
-- 넣을 때는 내용 칸만 쓸 수 있어요. 주인(user_id)과 지워지는 날은 서버가 정해요
grant insert (task, title, slots, lines) on public.plans to authenticated;
grant insert (course_id, from_id, km, minutes, ran_on, night, party, lang, shape) on public.runs to authenticated;
grant insert (kind, item_id) on public.favorites to authenticated;

create policy "own plans read" on public.plans for select to authenticated using ((select auth.uid()) = user_id and expires_at > now());
create policy "own plans add" on public.plans for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own plans delete" on public.plans for delete to authenticated using ((select auth.uid()) = user_id);
create policy "own runs read" on public.runs for select to authenticated using ((select auth.uid()) = user_id);
create policy "own runs add" on public.runs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own runs delete" on public.runs for delete to authenticated using ((select auth.uid()) = user_id);
create policy "own favorites read" on public.favorites for select to authenticated using ((select auth.uid()) = user_id);
create policy "own favorites add" on public.favorites for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own favorites delete" on public.favorites for delete to authenticated using ((select auth.uid()) = user_id);

-- 한 사람이 한 종류에 300개까지만 저장해요 (무료 저장 공간을 지켜요)
create function public.limit_records() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name) into n using new.user_id;
  if n >= 300 then raise exception 'record_limit'; end if;
  return new;
end $$;
revoke all on function public.limit_records() from public, anon, authenticated;
create trigger plans_limit before insert on public.plans for each row execute function public.limit_records();
create trigger runs_limit before insert on public.runs for each row execute function public.limit_records();
create trigger favorites_limit before insert on public.favorites for each row execute function public.limit_records();

-- 탈퇴: 로그인한 본인 계정만 지워요. 기록도 함께 지워져요
create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 날마다 새벽에 30일 지난 계획을 지워요
create extension if not exists pg_cron;
select cron.schedule('delete-expired-plans', '10 18 * * *', 'delete from public.plans where expires_at <= now()');
