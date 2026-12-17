-- chess.de Version 11 – Update für bereits eingerichtete Supabase-Projekte
-- Supabase Dashboard -> SQL Editor -> New query -> gesamten Inhalt ausführen.
-- Fügt die Design-Spalte hinzu und erlaubt auch das neue Figuren-Set "sahne".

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
  if v_uid is null then
    raise exception 'Bitte anmelden.';
  end if;

  if p_appearance is null or jsonb_typeof(p_appearance) is distinct from 'object' then
    raise exception 'Ungültiges Design.';
  end if;

  if v_board is null or v_board not in ('schiefer','gruen','holz','nacht','ozean','lavendel') then
    raise exception 'Unbekanntes Brettdesign.';
  end if;

  if v_pieces is null or v_pieces not in ('klassisch','unicode','gold','sahne') then
    raise exception 'Unbekanntes Figuren-Set.';
  end if;

  begin
    v_size := (p_appearance->>'size')::int;
  exception when others then
    raise exception 'Ungültige Figurengröße.';
  end;

  if v_size is null or v_size < 60 or v_size > 100 then
    raise exception 'Figurengröße außerhalb des erlaubten Bereichs.';
  end if;

  v_appearance := jsonb_build_object(
    'board', v_board,
    'pieces', v_pieces,
    'size', v_size
  );

  update public.profiles
     set appearance = v_appearance
   where id = v_uid;

  if not found then
    raise exception 'Spielerprofil nicht gefunden.';
  end if;

  return jsonb_build_object('appearance', v_appearance);
end;
$$;

grant execute on function public.chess_update_appearance(jsonb) to authenticated;
revoke all on function public.chess_update_appearance(jsonb) from public, anon;
