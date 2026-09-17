-- Feedback and bug reports of the players, sent from the badge next to the version. Run it once in the SQL editor of
-- Neon, after builds.sql.
--
-- Anonymous: only the category, the text and the time are kept. Visitors can send, never read.
--
-- To read them:  select id, created_at, category, request from feature_requests order by id desc;
-- To delete one: delete from feature_requests where id = 12;

begin;

create table public.feature_requests (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  -- The same list is in feedback.ts
  category text not null check (category in ('bug', 'feature', 'data', 'other')),
  -- The same limits are in feedback.ts
  request text not null
    check (request = btrim(request) and char_length(request) between 10 and 500)
);
alter table public.feature_requests enable row level security;
revoke all on public.feature_requests from public, anonymous, authenticated;

-- Nobody can be told apart: the limits are for everyone together
create function public.request_feature(new_category text, new_request text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.feature_requests
      where created_at > now() - interval '1 hour') >= 60
    or (select count(*) from public.feature_requests) >= 5000
  then
    raise exception 'too_many_requests';
  end if;
  insert into public.feature_requests (category, request)
    values (new_category, btrim(new_request));
end;
$$;
revoke execute on function public.request_feature(text, text) from public;
grant execute on function public.request_feature(text, text) to anonymous;

commit;

-- Then, for the Data API to see the new function: neonctl data-api refresh-schema
