-- chess.de Version 11
-- In Supabase: SQL Editor -> New query -> gesamten Inhalt ausführen.
-- Dieses Skript ist idempotent und kann bei Bedarf erneut ausgeführt werden.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- Spielerprofile
-- ------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  name_lower text not null unique,
  rating int not null default 1200,
  w int not null default 0,
  d int not null default 0,
  l int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Profile sind lesbar" on public.profiles;
create policy "Profile sind lesbar"
  on public.profiles for select
  to anon, authenticated
  using (true);

-- Der Browser darf die Wertung nicht direkt ändern. Wertungen laufen über eine RPC-Funktion.
drop policy if exists "Eigenes Profil aendern" on public.profiles;

create or replace function public.neues_profil()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  n text := coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1));
begin
  n := regexp_replace(n, '[^A-Za-z0-9_]', '', 'g');
  if length(n) < 3 then n := 'spieler_' || substr(new.id::text, 1, 8); end if;
  insert into public.profiles (id, name, name_lower)
  values (new.id, n, lower(n))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists bei_neuem_nutzer on auth.users;
create trigger bei_neuem_nutzer
  after insert on auth.users
  for each row execute procedure public.neues_profil();

create or replace function public.chess_record_bot_result(p_bot_rating int, p_result text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_score numeric;
  v_expected numeric;
  v_new_rating int;
begin
  if v_uid is null then raise exception 'Nicht angemeldet.'; end if;
  if p_bot_rating not in (400,550,700,850,1000,1200,1400,1600,1800,2000,2200,2400) then
    raise exception 'Unbekannter Gegner.';
  end if;
  if p_result not in ('w','d','l') then raise exception 'Ungültiges Ergebnis.'; end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then raise exception 'Spielerprofil nicht gefunden.'; end if;

  v_score := case p_result when 'w' then 1 when 'd' then 0.5 else 0 end;
  v_expected := 1 / (1 + power(10::numeric, (p_bot_rating - v_profile.rating)::numeric / 400));
  v_new_rating := round(v_profile.rating + 32 * (v_score - v_expected));

  update public.profiles
  set rating = v_new_rating,
      w = w + case when p_result = 'w' then 1 else 0 end,
      d = d + case when p_result = 'd' then 1 else 0 end,
      l = l + case when p_result = 'l' then 1 else 0 end
  where id = v_uid
  returning * into v_profile;

  return jsonb_build_object(
    'name', v_profile.name, 'rating', v_profile.rating,
    'w', v_profile.w, 'd', v_profile.d, 'l', v_profile.l
  );
end;
$$;

-- ------------------------------------------------------------
-- Partien und automatische Gegnersuche
-- ------------------------------------------------------------
create table if not exists public.chess_games (
  id uuid primary key default gen_random_uuid(),
  white_id uuid not null references auth.users(id) on delete cascade,
  black_id uuid not null references auth.users(id) on delete cascade,
  time_control text not null,
  status text not null default 'active' check (status in ('active','finished')),
  fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (white_id <> black_id)
);

create table if not exists public.chess_matchmaking_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rating int not null,
  time_control text not null,
  status text not null default 'waiting' check (status in ('waiting','matched')),
  game_id uuid references public.chess_games(id) on delete set null,
  queued_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create index if not exists chess_matchmaking_lookup
  on public.chess_matchmaking_queue (status, time_control, queued_at);

create table if not exists public.chess_game_moves (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.chess_games(id) on delete cascade,
  ply int not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  from_sq text not null check (from_sq ~ '^[a-h][1-8]$'),
  to_sq text not null check (to_sq ~ '^[a-h][1-8]$'),
  promotion text check (promotion is null or promotion in ('q','r','b','n')),
  fen text not null,
  created_at timestamptz not null default now(),
  unique (game_id, ply)
);

create index if not exists chess_game_moves_game_ply
  on public.chess_game_moves (game_id, ply);

alter table public.chess_games enable row level security;
alter table public.chess_matchmaking_queue enable row level security;
alter table public.chess_game_moves enable row level security;

drop policy if exists "Spieler sehen eigene Partien" on public.chess_games;
create policy "Spieler sehen eigene Partien"
  on public.chess_games for select
  to authenticated
  using (auth.uid() = white_id or auth.uid() = black_id);

drop policy if exists "Spieler sehen eigene Zuege" on public.chess_game_moves;
create policy "Spieler sehen eigene Zuege"
  on public.chess_game_moves for select
  to authenticated
  using (
    exists (
      select 1 from public.chess_games g
      where g.id = game_id
        and (g.white_id = auth.uid() or g.black_id = auth.uid())
    )
  );

drop policy if exists "Spieler sehen eigenen Warteschlangenstatus" on public.chess_matchmaking_queue;
create policy "Spieler sehen eigenen Warteschlangenstatus"
  on public.chess_matchmaking_queue for select
  to authenticated
  using (user_id = auth.uid());

-- Hilfsfunktion liefert die Farbe und das öffentliche Profil des Gegners.
create or replace function public.chess_match_payload(p_uid uuid, p_game_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.chess_games%rowtype;
  v_opponent public.profiles%rowtype;
  v_color text;
begin
  select * into v_game from public.chess_games where id = p_game_id;
  if not found or (v_game.white_id <> p_uid and v_game.black_id <> p_uid) then
    raise exception 'Partie nicht gefunden.';
  end if;

  if v_game.white_id = p_uid then
    v_color := 'w';
    select * into v_opponent from public.profiles where id = v_game.black_id;
  else
    v_color := 'b';
    select * into v_opponent from public.profiles where id = v_game.white_id;
  end if;

  return jsonb_build_object(
    'status', 'matched',
    'game_id', v_game.id,
    'color', v_color,
    'time_control', v_game.time_control,
    'opponent_name', coalesce(v_opponent.name, 'Online-Gegner'),
    'opponent_rating', coalesce(v_opponent.rating, 1200)
  );
end;
$$;

create or replace function public.chess_find_match(p_time_control text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_rating int;
  v_mine public.chess_matchmaking_queue%rowtype;
  v_opponent public.chess_matchmaking_queue%rowtype;
  v_game_id uuid;
  v_white uuid;
  v_game_status text;
begin
  if v_uid is null then raise exception 'Bitte anmelden.'; end if;
  if p_time_control not in ('180,2','300,0','600,0','900,10') then
    raise exception 'Diese Bedenkzeit ist nicht verfügbar.';
  end if;

  -- Suchen derselben Bedenkzeit serialisieren, damit zwei gleichzeitige
  -- Anfragen nicht dieselbe wartende Person doppelt zuordnen.
  perform pg_advisory_xact_lock(hashtext('chess-match-' || p_time_control));

  select rating into v_rating from public.profiles where id = v_uid;
  if v_rating is null then raise exception 'Spielerprofil nicht gefunden.'; end if;

  select * into v_mine
  from public.chess_matchmaking_queue
  where user_id = v_uid
  for update;

  if found and v_mine.status = 'matched' and v_mine.game_id is not null then
    select status into v_game_status from public.chess_games where id = v_mine.game_id;
    if v_game_status = 'active' then
      return public.chess_match_payload(v_uid, v_mine.game_id);
    end if;
    delete from public.chess_matchmaking_queue where user_id = v_uid;
  end if;

  insert into public.chess_matchmaking_queue
    (user_id, rating, time_control, status, game_id, queued_at, last_seen)
  values
    (v_uid, v_rating, p_time_control, 'waiting', null, now(), now())
  on conflict (user_id) do update
    set rating = excluded.rating,
        time_control = excluded.time_control,
        status = 'waiting',
        game_id = null,
        queued_at = now(),
        last_seen = now();

  select * into v_opponent
  from public.chess_matchmaking_queue q
  where q.user_id <> v_uid
    and q.status = 'waiting'
    and q.time_control = p_time_control
    and q.rating between v_rating - 400 and v_rating + 400
    and q.last_seen > now() - interval '30 seconds'
  order by q.queued_at asc
  limit 1
  for update skip locked;

  if found then
    v_game_id := gen_random_uuid();
    v_white := case when random() < 0.5 then v_uid else v_opponent.user_id end;

    insert into public.chess_games (id, white_id, black_id, time_control)
    values (
      v_game_id,
      v_white,
      case when v_white = v_uid then v_opponent.user_id else v_uid end,
      p_time_control
    );

    update public.chess_matchmaking_queue
    set status = 'matched', game_id = v_game_id, last_seen = now()
    where user_id in (v_uid, v_opponent.user_id);

    return public.chess_match_payload(v_uid, v_game_id);
  end if;

  return jsonb_build_object('status', 'waiting');
end;
$$;

create or replace function public.chess_match_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_queue public.chess_matchmaking_queue%rowtype;
begin
  if v_uid is null then raise exception 'Bitte anmelden.'; end if;

  update public.chess_matchmaking_queue
  set last_seen = now()
  where user_id = v_uid and status = 'waiting';

  select * into v_queue
  from public.chess_matchmaking_queue
  where user_id = v_uid;

  if not found then return jsonb_build_object('status', 'idle'); end if;
  if v_queue.status = 'matched' and v_queue.game_id is not null then
    if exists (select 1 from public.chess_games where id = v_queue.game_id and status = 'active') then
      return public.chess_match_payload(v_uid, v_queue.game_id);
    end if;
    delete from public.chess_matchmaking_queue where user_id = v_uid;
    return jsonb_build_object('status', 'idle');
  end if;
  return jsonb_build_object('status', 'waiting');
end;
$$;

create or replace function public.chess_cancel_matchmaking()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Bitte anmelden.'; end if;
  delete from public.chess_matchmaking_queue
  where user_id = auth.uid() and status = 'waiting';
  return true;
end;
$$;

create or replace function public.chess_leave_game(p_game_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Bitte anmelden.'; end if;
  update public.chess_games
  set status = 'finished', updated_at = now()
  where id = p_game_id
    and (white_id = auth.uid() or black_id = auth.uid())
    and status = 'active';
  delete from public.chess_matchmaking_queue where user_id = auth.uid();
  return true;
end;
$$;

-- Nur der Spieler, der laut Zugreihenfolge dran ist, darf einen Zug speichern.
-- Die Schachregeln werden im Browser mit chess.js geprüft; für Turnierbetrieb sollte
-- zusätzlich eine serverseitige Schachregelvalidierung ergänzt werden.
create or replace function public.chess_submit_move(
  p_game_id uuid,
  p_from text,
  p_to text,
  p_promotion text,
  p_fen text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.chess_games%rowtype;
  v_count int;
  v_expected uuid;
  v_ply int;
begin
  if v_uid is null then raise exception 'Bitte anmelden.'; end if;
  if p_from !~ '^[a-h][1-8]$' or p_to !~ '^[a-h][1-8]$' then
    raise exception 'Ungültiger Zug.';
  end if;
  if p_promotion is not null and p_promotion not in ('q','r','b','n') then
    raise exception 'Ungültige Umwandlung.';
  end if;
  if length(coalesce(p_fen,'')) > 120 then raise exception 'Ungültige Stellung.'; end if;

  select * into v_game from public.chess_games
  where id = p_game_id
  for update;

  if not found or v_game.status <> 'active' then raise exception 'Diese Partie ist nicht aktiv.'; end if;
  if v_uid <> v_game.white_id and v_uid <> v_game.black_id then
    raise exception 'Du gehörst nicht zu dieser Partie.';
  end if;

  select count(*) into v_count from public.chess_game_moves where game_id = p_game_id;
  v_expected := case when mod(v_count, 2) = 0 then v_game.white_id else v_game.black_id end;
  if v_uid <> v_expected then raise exception 'Der Gegner ist am Zug.'; end if;

  v_ply := v_count + 1;
  insert into public.chess_game_moves
    (game_id, ply, user_id, from_sq, to_sq, promotion, fen)
  values
    (p_game_id, v_ply, v_uid, p_from, p_to, p_promotion, p_fen);

  update public.chess_games
  set fen = p_fen, updated_at = now()
  where id = p_game_id;

  return jsonb_build_object('ok', true, 'ply', v_ply);
end;
$$;

-- Supabase Realtime: Änderungen an Zügen an beide Spieler senden.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'chess_game_moves'
  ) then
    alter publication supabase_realtime add table public.chess_game_moves;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'chess_games'
  ) then
    alter publication supabase_realtime add table public.chess_games;
  end if;
end;
$$;

grant select on public.profiles, public.chess_games, public.chess_game_moves,
  public.chess_matchmaking_queue to anon, authenticated;
grant usage, select on sequence public.chess_game_moves_id_seq to authenticated;
grant execute on function public.chess_record_bot_result(int,text) to authenticated;
grant execute on function public.chess_find_match(text) to authenticated;
grant execute on function public.chess_match_status() to authenticated;
grant execute on function public.chess_cancel_matchmaking() to authenticated;
grant execute on function public.chess_leave_game(uuid) to authenticated;
grant execute on function public.chess_submit_move(uuid,text,text,text,text) to authenticated;


-- RPC-Funktionen nur angemeldeten Spielern erlauben.
revoke all on function public.chess_match_payload(uuid,uuid) from public, anon, authenticated;
revoke all on function public.chess_record_bot_result(int,text) from public, anon;
revoke all on function public.chess_find_match(text) from public, anon;
revoke all on function public.chess_match_status() from public, anon;
revoke all on function public.chess_cancel_matchmaking() from public, anon;
revoke all on function public.chess_leave_game(uuid) from public, anon;
revoke all on function public.chess_submit_move(uuid,text,text,text,text) from public, anon;
grant execute on function public.chess_record_bot_result(int,text) to authenticated;
grant execute on function public.chess_find_match(text) to authenticated;
grant execute on function public.chess_match_status() to authenticated;
grant execute on function public.chess_cancel_matchmaking() to authenticated;
grant execute on function public.chess_leave_game(uuid) to authenticated;
grant execute on function public.chess_submit_move(uuid,text,text,text,text) to authenticated;


-- ------------------------------------------------------------
-- Freundschaften und direkte 1-gegen-1-Herausforderungen
-- Dieses Zusatzschema ist idempotent und kann zusammen mit dem Setup laufen.
-- ------------------------------------------------------------
create table if not exists public.chess_friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create unique index if not exists chess_friend_pending_unique
  on public.chess_friend_requests(sender_id,recipient_id) where status='pending';
create table if not exists public.chess_friendships (
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_low,user_high), check(user_low < user_high)
);
create table if not exists public.chess_friend_challenges (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  time_control text not null check(time_control in ('180,2','300,0','600,0','900,10','1800,0')),
  status text not null default 'pending' check(status in ('pending','accepted','declined')),
  game_id uuid references public.chess_games(id) on delete set null,
  created_at timestamptz not null default now(),
  check(sender_id <> recipient_id)
);
alter table public.chess_friend_requests enable row level security;
alter table public.chess_friendships enable row level security;
alter table public.chess_friend_challenges enable row level security;

create or replace function public.chess_friend_request(p_username text)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_target uuid; v_low uuid; v_high uuid;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 select id into v_target from public.profiles where name_lower=lower(trim(p_username));
 if v_target is null then raise exception 'Spielername nicht gefunden.'; end if;
 if v_target=v_uid then raise exception 'Du kannst dich nicht selbst hinzufügen.'; end if;
 v_low:=least(v_uid,v_target); v_high:=greatest(v_uid,v_target);
 if exists(select 1 from public.chess_friendships where user_low=v_low and user_high=v_high) then raise exception 'Ihr seid bereits befreundet.'; end if;
 if exists(select 1 from public.chess_friend_requests where sender_id=v_target and recipient_id=v_uid and status='pending') then
   update public.chess_friend_requests set status='accepted' where sender_id=v_target and recipient_id=v_uid and status='pending';
   insert into public.chess_friendships(user_low,user_high) values(v_low,v_high) on conflict do nothing;
   return true;
 end if;
 insert into public.chess_friend_requests(sender_id,recipient_id) values(v_uid,v_target) on conflict do nothing;
 return true;
end $$;

create or replace function public.chess_friend_respond(p_request_id uuid,p_accept boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_req public.chess_friend_requests%rowtype; v_low uuid; v_high uuid;
begin
 if auth.uid() is null then raise exception 'Bitte anmelden.'; end if;
 select * into v_req from public.chess_friend_requests where id=p_request_id and recipient_id=auth.uid() and status='pending' for update;
 if not found then raise exception 'Anfrage nicht gefunden.'; end if;
 update public.chess_friend_requests set status=case when p_accept then 'accepted' else 'declined' end where id=p_request_id;
 if p_accept then v_low:=least(v_req.sender_id,v_req.recipient_id);v_high:=greatest(v_req.sender_id,v_req.recipient_id);insert into public.chess_friendships(user_low,user_high) values(v_low,v_high) on conflict do nothing; end if;
 return true;
end $$;

create or replace function public.chess_friends_data()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_friends jsonb; v_requests jsonb; v_challenges jsonb;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'rating',p.rating) order by p.name),'[]'::jsonb) into v_friends
 from public.chess_friendships f join public.profiles p on p.id=case when f.user_low=v_uid then f.user_high else f.user_low end
 where f.user_low=v_uid or f.user_high=v_uid;
 select coalesce(jsonb_agg(jsonb_build_object('request_id',r.id,'name',p.name,'rating',p.rating) order by r.created_at),'[]'::jsonb) into v_requests
 from public.chess_friend_requests r join public.profiles p on p.id=r.sender_id where r.recipient_id=v_uid and r.status='pending';
 select coalesce(jsonb_agg(jsonb_build_object('challenge_id',c.id,'name',p.name,'time_control',c.time_control) order by c.created_at),'[]'::jsonb) into v_challenges
 from public.chess_friend_challenges c join public.profiles p on p.id=c.sender_id where c.recipient_id=v_uid and c.status='pending';
 return jsonb_build_object('friends',v_friends,'incoming_requests',v_requests,'incoming_challenges',v_challenges);
end $$;

create or replace function public.chess_friend_challenge(p_friend_id uuid,p_time_control text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_low uuid; v_high uuid; v_id uuid;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 if p_time_control not in ('180,2','300,0','600,0','900,10','1800,0') then raise exception 'Ungültige Bedenkzeit.'; end if;
 v_low:=least(v_uid,p_friend_id);v_high:=greatest(v_uid,p_friend_id);
 if not exists(select 1 from public.chess_friendships where user_low=v_low and user_high=v_high) then raise exception 'Ihr seid noch nicht befreundet.'; end if;
 if exists(select 1 from public.chess_friend_challenges where sender_id=v_uid and recipient_id=p_friend_id and status='pending') then raise exception 'Du hast dieser Person bereits eine Herausforderung gesendet.'; end if;
 insert into public.chess_friend_challenges(sender_id,recipient_id,time_control) values(v_uid,p_friend_id,p_time_control) returning id into v_id;
 return v_id;
end $$;

create or replace function public.chess_friend_answer_challenge(p_challenge_id uuid,p_accept boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_ch public.chess_friend_challenges%rowtype; v_game uuid; v_white uuid;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 select * into v_ch from public.chess_friend_challenges where id=p_challenge_id and recipient_id=v_uid and status='pending' for update;
 if not found then raise exception 'Herausforderung nicht gefunden.'; end if;
 if not p_accept then update public.chess_friend_challenges set status='declined' where id=p_challenge_id; return jsonb_build_object('status','declined'); end if;
 v_game:=gen_random_uuid(); v_white:=case when random()<0.5 then v_uid else v_ch.sender_id end;
 insert into public.chess_games(id,white_id,black_id,time_control) values(v_game,v_white,case when v_white=v_uid then v_ch.sender_id else v_uid end,v_ch.time_control);
 update public.chess_friend_challenges set status='accepted',game_id=v_game where id=p_challenge_id;
 return public.chess_match_payload(v_uid,v_game);
end $$;

-- Absender kann den Status der Herausforderung prüfen, Empfänger kann sie annehmen.
create or replace function public.chess_friend_outgoing_status()
returns jsonb language sql security definer set search_path=public as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',c.id,'status',c.status,'friend_id',c.recipient_id,
   'match',case when c.status='accepted' and c.game_id is not null then public.chess_match_payload(auth.uid(),c.game_id) else null end
 ) order by c.created_at desc),'[]'::jsonb)
 from public.chess_friend_challenges c
 where c.sender_id=auth.uid() and c.created_at > now()-interval '2 hours';
$$;

grant execute on function public.chess_friend_request(text) to authenticated;
grant execute on function public.chess_friend_respond(uuid,boolean) to authenticated;
grant execute on function public.chess_friends_data() to authenticated;
grant execute on function public.chess_friend_challenge(uuid,text) to authenticated;
grant execute on function public.chess_friend_answer_challenge(uuid,boolean) to authenticated;
grant execute on function public.chess_friend_outgoing_status() to authenticated;
revoke all on function public.chess_friend_request(text) from public,anon;
revoke all on function public.chess_friend_respond(uuid,boolean) from public,anon;
revoke all on function public.chess_friends_data() from public,anon;
revoke all on function public.chess_friend_challenge(uuid,text) from public,anon;
revoke all on function public.chess_friend_answer_challenge(uuid,boolean) from public,anon;
revoke all on function public.chess_friend_outgoing_status() from public,anon;


-- Aktionen während einer Online-Partie: Remis anbieten/annehmen und aufgeben.
alter table public.chess_games add column if not exists draw_offer_by uuid references auth.users(id) on delete set null;
alter table public.chess_games add column if not exists result text;
alter table public.chess_games add column if not exists winner_id uuid references auth.users(id) on delete set null;

create or replace function public.chess_offer_draw(p_game_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_game public.chess_games%rowtype;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 select * into v_game from public.chess_games where id=p_game_id for update;
 if not found or v_game.status<>'active' or (v_uid<>v_game.white_id and v_uid<>v_game.black_id) then raise exception 'Partie nicht verfügbar.'; end if;
 update public.chess_games set draw_offer_by=v_uid,updated_at=now() where id=p_game_id;
 return true;
end $$;

create or replace function public.chess_respond_draw(p_game_id uuid,p_accept boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_game public.chess_games%rowtype;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 select * into v_game from public.chess_games where id=p_game_id for update;
 if not found or v_game.status<>'active' or (v_uid<>v_game.white_id and v_uid<>v_game.black_id) or v_game.draw_offer_by is null or v_game.draw_offer_by=v_uid then raise exception 'Kein offenes Remisangebot gefunden.'; end if;
 if p_accept then
   update public.chess_games set status='finished',result='draw',winner_id=null,draw_offer_by=null,updated_at=now() where id=p_game_id;
 else
   update public.chess_games set draw_offer_by=null,updated_at=now() where id=p_game_id;
 end if;
 return true;
end $$;

create or replace function public.chess_resign_game(p_game_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_game public.chess_games%rowtype; v_winner uuid;
begin
 if v_uid is null then raise exception 'Bitte anmelden.'; end if;
 select * into v_game from public.chess_games where id=p_game_id for update;
 if not found or v_game.status<>'active' or (v_uid<>v_game.white_id and v_uid<>v_game.black_id) then raise exception 'Partie nicht verfügbar.'; end if;
 v_winner:=case when v_uid=v_game.white_id then v_game.black_id else v_game.white_id end;
 update public.chess_games set status='finished',result='resign',winner_id=v_winner,draw_offer_by=null,updated_at=now() where id=p_game_id;
 return true;
end $$;

grant execute on function public.chess_offer_draw(uuid) to authenticated;
grant execute on function public.chess_respond_draw(uuid,boolean) to authenticated;
grant execute on function public.chess_resign_game(uuid) to authenticated;
revoke all on function public.chess_offer_draw(uuid) from public,anon;
revoke all on function public.chess_respond_draw(uuid,boolean) from public,anon;
revoke all on function public.chess_resign_game(uuid) from public,anon;


-- ------------------------------------------------------------
-- Persönliches Brettdesign (Farben und Figuren-Set)
-- ------------------------------------------------------------
alter table public.profiles
  add column if not exists appearance jsonb not null
  default '{"board":"schiefer","pieces":"klassisch","size":88}'::jsonb;

create or replace function public.chess_update_appearance(p_appearance jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_board text := p_appearance->>'board';
  v_pieces text := p_appearance->>'pieces';
  v_size int;
  v_appearance jsonb;
begin
  if v_uid is null then raise exception 'Bitte anmelden.'; end if;
  if p_appearance is null or jsonb_typeof(p_appearance) is distinct from 'object' then raise exception 'Ungültiges Design.'; end if;
  if v_board is null or v_board not in ('schiefer','gruen','holz','nacht','ozean','lavendel') then raise exception 'Unbekanntes Brettdesign.'; end if;
  if v_pieces is null or v_pieces not in ('klassisch','unicode','gold','sahne') then raise exception 'Unbekanntes Figuren-Set.'; end if;
  begin v_size := (p_appearance->>'size')::int;
  exception when others then raise exception 'Ungültige Figurengröße.'; end;
  if v_size is null or v_size < 60 or v_size > 100 then raise exception 'Figurengröße außerhalb des erlaubten Bereichs.'; end if;
  v_appearance := jsonb_build_object('board',v_board,'pieces',v_pieces,'size',v_size);
  update public.profiles set appearance=v_appearance where id=v_uid;
  if not found then raise exception 'Spielerprofil nicht gefunden.'; end if;
  return jsonb_build_object('appearance',v_appearance);
end;
$$;

grant execute on function public.chess_update_appearance(jsonb) to authenticated;
revoke all on function public.chess_update_appearance(jsonb) from public, anon;
