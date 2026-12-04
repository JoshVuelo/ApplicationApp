-- Every platform a job was found on. A collected job whose dedupe_key already exists is not
-- inserted again; its platform is added to the existing row's sources instead.
alter table public.jobs add column if not exists sources text[] not null default '{}';
update public.jobs set sources = array[source] where sources = '{}';

create or replace function public.merge_job_sources() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(array_length(new.sources, 1), 0) = 0 then
    new.sources := array[new.source];
  end if;
  -- Manual imports update the existing row through ON CONFLICT, so let them through.
  if new.source like 'manual:%' then
    return new;
  end if;
  if exists (select 1 from jobs where dedupe_key = new.dedupe_key) then
    update jobs set sources = array_append(sources, new.source)
     where dedupe_key = new.dedupe_key and not (new.source = any(sources));
    return null;
  end if;
  return new;
end $$;

drop trigger if exists jobs_merge_sources on public.jobs;
create trigger jobs_merge_sources before insert on public.jobs
  for each row execute function public.merge_job_sources();
