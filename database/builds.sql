-- Builds shared by the players, read and posted straight from the site (Neon Data API, no server).
-- Run it once in the SQL editor of Neon, after turning on the Data API with its own auth.
--
-- Visitors all come as the role "anonymous". They can read the builds, vote for them and post new
-- ones, shown at once. A random key kept in the browser tells whose build is replaced: builds only hold
-- its fingerprint (owner). An account is optional: it has a key of its own, given back in any browser
-- for the name and its password, or for the Google account linked to it.
--
-- To hide one:  update builds set status = 'rejected' where id = 12;
-- The latest:   select id, title, note, author, upvotes, downvotes from builds order by id desc;
-- To approve each build first, if it is ever needed:
--               alter table builds alter column status set default 'pending';
--               update builds set status = 'approved' where id = 12;
-- Lost password, without Google: delete from authors where name = 'Red'; the name is free again

begin;

-- "Red", "red", "R e d", "Réd" and "Rеd" with a Cyrillic letter are the same name
create function public.name_key(name text) returns text
language sql immutable strict set search_path = '' as $$
  select coalesce(nullif(regexp_replace(plain, '[^[:alnum:]]', '', 'g'), ''), plain)
  from (select translate(
    normalize(regexp_replace(lower(normalize(name, NFKD)), '[\u0300-\u036f]', '', 'g'), NFC),
    'авеікмнорстухѕјһԁӏցոαβεικνορτυχηᴀʙᴄᴅᴇɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢı',
    'abeikmhopctyxsjhdlgnabeikvoptuxnabcdeghijklmnoprstuvwyzi') as plain) as n;
$$;
revoke execute on function public.name_key(text) from public;

-- "King's Shield", which signs the recommended builds, and what looks like it: "K1ng $h13ld", "Kingz
-- Sheild"… The same rule is in shared-builds.ts
create function public.is_reserved(name text) returns boolean
language sql immutable strict set search_path = '' as $$
  select public.name_key(translate(lower(name), '01!|35$', 'oiiiess'))
    ~ 'k+[iyl]+n+q*g+[sz]+h+([iyl]*e[iyle]*[iyl]|[iyl]{2,})d';
$$;
revoke execute on function public.is_reserved(text) from public;

create table public.builds (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  game text not null
    check (game in ('elite-redux', 'radical-red', 'unbound', 'renegade-platinum', 'run-and-bun',
      'emerald-kaizo', 'emerald-imperium', 'emerald-seaglass', 'soul-gold')),
  species integer not null check (species between 1 and 9999),
  ability integer not null check (ability between 1 and 9999),
  innates integer[] not null default '{}'
    check (cardinality(innates) <= 3 and array_position(innates, null) is null
      and 0 < all (innates) and 9999 >= all (innates)),
  item integer not null default 0 check (item between 0 and 9999),
  nature smallint not null check (nature between 0 and 24),
  moves integer[] not null
    check (cardinality(moves) between 1 and 4 and array_position(moves, null) is null
      and 0 < all (moves) and 9999 >= all (moves)),
  -- HP, Atk, Def, SpA, SpD, Spe
  evs smallint[] not null
    check (cardinality(evs) = 6 and array_position(evs, null) is null
      and 0 <= all (evs) and 255 >= all (evs)),
  unrestricted boolean not null,
  -- The level cap it was made for
  level_cap smallint not null check (level_cap between 1 and 100),
  title text not null check (title = btrim(title) and char_length(title) between 3 and 40),
  note text not null default '' check (char_length(note) <= 400),
  author text not null check (author = btrim(author) and char_length(author) between 2 and 20),
  constraint reserved_author check (not public.is_reserved(author)),
  -- The browser or the account that posted it, never shown
  owner uuid not null,
  -- Counted by the function vote
  upvotes integer not null default 0,
  downvotes integer not null default 0,
  -- No link, so that it is no use to spammers
  check (concat_ws(' ', title, note, author) !~* '(https?:|www\.|discord\.gg)')
);

create index builds_listed on public.builds (game, created_at desc) where status = 'approved';

-- The same build is not posted twice for a level cap
create unique index builds_once on public.builds
  (game, species, level_cap, ability, innates, item, nature, moves, evs) where status <> 'rejected';

-- One build of a player waits for each Pokémon and level cap
create unique index builds_waiting on public.builds (owner, game, species, level_cap)
  where status = 'pending';

-- Without accounts nobody can be told apart: the limits are for everyone together
create function public.limit_builds() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.builds where created_at > now() - interval '1 hour') >= 300
    or (select count(*) from public.builds where status = 'pending') >= 2000
  then
    raise exception 'too_many_builds';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_builds() from public;

create trigger limit_builds before insert on public.builds
  for each row execute function public.limit_builds();

-- One vote of each player for a build. voter: fingerprint of a key, as the owner of a build
create table public.votes (
  build bigint not null references public.builds on delete cascade,
  voter uuid not null,
  value smallint not null check (value in (-1, 1)),
  voted_at timestamptz not null default now(),
  primary key (build, voter)
);
create index votes_of on public.votes (voter);
create index votes_latest on public.votes (voted_at);
alter table public.votes enable row level security;
revoke all on public.votes from public, anonymous, authenticated;

-- What is kept of a key or of a password: its fingerprint, useless to come in with
create function public.owner_of(key uuid) returns uuid
language sql immutable strict set search_path = '' as $$
  select encode(substring(sha256(uuid_send(key)) for 16), 'hex')::uuid;
$$;
revoke execute on function public.owner_of(uuid) from public;

-- The accounts, reached only through the functions below
create table public.authors (
  name_key text primary key,
  name text not null check (name = btrim(name) and char_length(name) between 2 and 20
    and name !~* '(https?:|www\.|discord\.gg)'),
  constraint reserved_name check (not public.is_reserved(name)),
  created_at timestamptz not null default now(),
  -- What its browsers keep to post and to save
  key uuid not null unique default gen_random_uuid(),
  -- Fingerprint of what the browser makes out of the password, which never comes here.
  -- Null: made with Google, it signs in only with it
  password uuid,
  -- User of Neon Auth
  google text unique,
  -- The builds the player keeps, public or not
  kept jsonb not null default '[]'
    check (jsonb_typeof(kept) = 'array' and octet_length(kept::text) <= 100000),
  -- Wrong passwords in a row
  tries smallint not null default 0,
  tries_since timestamptz not null default now()
);
alter table public.authors enable row level security;
revoke all on public.authors from public, anonymous, authenticated;

-- Whether others use this name, in an account or on a build. Holds it until the end of the transaction
create function public.is_taken(name text, by_owner uuid) returns boolean
language plpgsql volatile set search_path = '' as $$
declare
  wanted text := public.name_key(name);
begin
  perform pg_advisory_xact_lock(hashtextextended(wanted, 0));
  return exists (select from public.authors a
      where a.name_key = wanted and public.owner_of(a.key) is distinct from by_owner)
    or exists (select from public.builds b
      where public.name_key(b.author) = wanted and b.status <> 'rejected'
        and b.owner is distinct from by_owner);
end;
$$;
revoke execute on function public.is_taken(text, uuid) from public;

-- What the site gets of an account
create function public.account_of(author public.authors) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', author.name, 'key', author.key,
    'google', author.google is not null, 'kept', author.kept);
$$;
revoke execute on function public.account_of(public.authors) from public;

-- Claims a name. The builds this browser posted before follow; a name others posted with is taken.
-- Without a password: for the Google account signed in, which only signs in with it. If it already
-- has an account, signs in to it
create function public.sign_up(new_name text, new_password uuid, old_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  old_owner uuid := public.owner_of(old_key);
  user_id text := case when new_password is null then nullif(auth.user_id(), '') end;
  made public.authors;
begin
  if new_password is null and user_id is null then
    raise exception 'no_google';
  end if;
  select * into made from public.authors where google = user_id;
  if made.name is not null then
    return public.account_of(made);
  end if;
  -- shortcut: one limit for everyone together, a captcha if someone fills it on purpose
  if (select count(*) from public.authors where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many_accounts';
  end if;
  if public.is_taken(new_name, old_owner) then
    raise exception 'name_taken';
  end if;
  insert into public.authors (name_key, name, password, google)
    values (public.name_key(new_name), new_name, public.owner_of(new_password), user_id)
    on conflict (name_key) do nothing returning * into made;
  if made.name is null then
    raise exception 'name_taken';
  end if;
  -- Not those of another account
  if not exists (select from public.authors where key = old_key) then
    update public.builds set owner = public.owner_of(made.key), author = made.name
      where owner = old_owner;
    update public.votes set voter = public.owner_of(made.key) where voter = old_owner;
  end if;
  return public.account_of(made);
end;
$$;
revoke execute on function public.sign_up(text, uuid, uuid) from public;
grant execute on function public.sign_up(text, uuid, uuid) to anonymous, authenticated;

-- Null: wrong name or password
create function public.sign_in(known_name text, known_password uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found public.authors;
begin
  select * into found from public.authors
    where name_key = public.name_key(known_name) for update;
  if found.name is null then
    return null;
  end if;
  if found.tries_since < now() - interval '15 minutes' then
    found.tries := 0;
  end if;
  if found.tries >= 10 then
    raise exception 'too_many_tries';
  end if;
  if found.password = public.owner_of(known_password) then
    update public.authors set tries = 0 where name_key = found.name_key;
    return public.account_of(found);
  end if;
  update public.authors set tries = found.tries + 1, tries_since = now()
    where name_key = found.name_key;
  return null;
end;
$$;
revoke execute on function public.sign_in(text, uuid) from public;
grant execute on function public.sign_in(text, uuid) to anonymous;

-- The account this Google account is linked to; else links it to the one of the key, if any.
-- Null: neither
create function public.google_account(known_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  user_id text := nullif(auth.user_id(), '');
  found public.authors;
begin
  if user_id is null then
    raise exception 'no_google';
  end if;
  select * into found from public.authors where google = user_id;
  if found.name is null then
    update public.authors set google = user_id where key = known_key returning * into found;
  elsif exists (select from public.authors where key = known_key and name_key <> found.name_key) then
    raise exception 'google_used';
  end if;
  if found.name is null then
    return null;
  end if;
  return public.account_of(found);
end;
$$;
revoke execute on function public.google_account(uuid) from public;
grant execute on function public.google_account(uuid) to authenticated;

-- The account of a browser signed in; null: it is gone. With builds, keeps them first
create function public.my_account(known_key uuid, new_kept jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  found public.authors;
begin
  if new_kept is not null then
    update public.authors set kept = new_kept where key = known_key;
  end if;
  select * into found from public.authors where key = known_key;
  if found.name is null then
    return null;
  end if;
  return public.account_of(found);
end;
$$;
revoke execute on function public.my_account(uuid, jsonb) from public;
grant execute on function public.my_account(uuid, jsonb) to anonymous;

-- Posts the builds of a player, 6 at most. Each one takes the place of the one that waited for the same
-- Pokémon and level cap, if any, and of the one shown once it is shown itself. Returns how many are new
create function public.post_builds(new_key uuid, new_builds jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  posted integer;
  new_owner uuid := public.owner_of(new_key);
  claimed text := (select name from public.authors where key = new_key);
begin
  if new_owner is null or jsonb_typeof(new_builds) is distinct from 'array' then
    raise exception 'bad_builds';
  end if;
  if jsonb_array_length(new_builds) not between 1 and 6 then
    raise exception 'bad_builds';
  end if;
  if claimed is null and exists (
    select from jsonb_to_recordset(new_builds) as n(author text)
      where public.is_taken(n.author, new_owner)
  ) then
    raise exception 'name_taken';
  end if;
  delete from public.builds b
    using jsonb_to_recordset(new_builds) as n(game text, species integer, level_cap smallint)
    where b.owner = new_owner and b.status = 'pending'
      and b.game = n.game and b.species = n.species and b.level_cap = n.level_cap;
  insert into public.builds (owner, game, species, ability, innates, item, nature, moves, evs,
      unrestricted, level_cap, title, note, author)
    select new_owner, n.game, n.species, n.ability, n.innates, n.item, n.nature, n.moves, n.evs,
        n.unrestricted, n.level_cap, n.title, n.note, coalesce(claimed, n.author)
    from jsonb_to_recordset(new_builds) as n(game text, species integer, ability integer,
      innates integer[], item integer, nature smallint, moves integer[],
      evs smallint[], unrestricted boolean, level_cap smallint, title text, note text, author text)
    on conflict do nothing;
  get diagnostics posted = row_count;
  return posted;
end;
$$;
revoke execute on function public.post_builds(uuid, jsonb) from public;
grant execute on function public.post_builds(uuid, jsonb) to anonymous;

-- Once shown, a build replaces the one its player had for this Pokémon and level cap
create function public.replace_build() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.builds
    where owner = new.owner and game = new.game and species = new.species
      and level_cap = new.level_cap and status = 'approved' and id < new.id;
  return null;
end;
$$;
revoke execute on function public.replace_build() from public;
create trigger replace_build after insert or update of status on public.builds
  for each row when (new.status = 'approved') execute function public.replace_build();

-- 1: up, -1: down, 0: none. Returns the votes of the build
-- shortcut: without an account a new browser can vote again, ask for an account if it is abused
create function public.vote(voter_key uuid, build_id bigint, new_value smallint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  by_voter uuid := public.owner_of(voter_key);
  voted public.builds;
begin
  select * into voted from public.builds where id = build_id and status = 'approved' for update;
  if voted.id is null or by_voter is null then
    raise exception 'no_build';
  end if;
  if voted.owner = by_voter then
    raise exception 'own_build';
  end if;
  if (select count(*) from public.votes where voted_at > now() - interval '1 hour') >= 2000 then
    raise exception 'too_many_votes';
  end if;
  if new_value = 0 then
    delete from public.votes where build = build_id and voter = by_voter;
  else
    insert into public.votes (build, voter, value) values (build_id, by_voter, new_value)
      on conflict (build, voter) do update set value = excluded.value, voted_at = now();
  end if;
  update public.builds set
      upvotes = (select count(*) from public.votes where build = build_id and value = 1),
      downvotes = (select count(*) from public.votes where build = build_id and value = -1)
    where id = build_id returning * into voted;
  return jsonb_build_object('upvotes', voted.upvotes, 'downvotes', voted.downvotes);
end;
$$;
revoke execute on function public.vote(uuid, bigint, smallint) from public;
grant execute on function public.vote(uuid, bigint, smallint) to anonymous;

-- {"12": 1, "15": -1}: the votes of this player, by build
create function public.my_votes(voter_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(build, value), '{}')
  from public.votes where voter = public.owner_of(voter_key);
$$;
revoke execute on function public.my_votes(uuid) from public;
grant execute on function public.my_votes(uuid) to anonymous;

revoke all on public.builds from public, anonymous, authenticated;
grant usage on schema public to anonymous, authenticated;
-- Not the owner
grant select (id, created_at, status, game, species, ability, innates, item, nature, moves,
  evs, unrestricted, level_cap, title, note, author, upvotes, downvotes) on public.builds to anonymous;

alter table public.builds enable row level security;
create policy "approved builds are public" on public.builds
  for select to anonymous using (status = 'approved');

commit;
