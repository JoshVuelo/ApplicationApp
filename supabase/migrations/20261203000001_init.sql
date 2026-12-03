-- Core schema for the job search dashboard.

-- Who may use the app. Add the two household emails here after creating their auth users.
create table public.app_users (
  email text primary key
);

create or replace function public.is_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- Single-row profile: CV, fit criteria and search settings.
create table public.profile (
  id int primary key default 1 check (id = 1),
  candidate jsonb not null default '{}'::jsonb,
  criteria jsonb not null default '{}'::jsonb,
  search jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_id text not null,
  url text not null default '',
  title text not null,
  company text not null default '',
  location text not null default '',
  description text not null default '',
  posted_at timestamptz,
  dedupe_key text not null unique,
  status text not null default 'new' check (status in ('new', 'saved', 'discarded', 'applied')),
  score_status text not null default 'pending' check (score_status in ('pending', 'scored', 'error', 'skipped')),
  analysis jsonb,
  score_error text,
  scored_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_id)
);
create index jobs_score_status_idx on public.jobs (score_status);
create index jobs_posted_at_idx on public.jobs (posted_at desc);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.jobs (id) on delete cascade,
  cover_letter jsonb not null,
  cv jsonb,
  cv_changes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_users enable row level security;
alter table public.profile enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;

create policy "app users read own row" on public.app_users
  for select to authenticated using (public.is_app_user());
create policy "app users manage profile" on public.profile
  for all to authenticated using (public.is_app_user()) with check (public.is_app_user());
create policy "app users manage jobs" on public.jobs
  for all to authenticated using (public.is_app_user()) with check (public.is_app_user());
create policy "app users manage applications" on public.applications
  for all to authenticated using (public.is_app_user()) with check (public.is_app_user());

-- Default profile. Placeholder criteria until the real ones are filled in on the Settings page.
insert into public.profile (id, candidate, criteria, search) values (
  1,
  jsonb_build_object(
    'cvText', '',
    'cv', null,
    'signatureName', '',
    'address', ''
  ),
  jsonb_build_object(
    'workModes', jsonb_build_object('preferred', jsonb_build_array('remote', 'hybrid'), 'acceptable', jsonb_build_array('onsite')),
    'hours', jsonb_build_object('preferred', jsonb_build_array('full_time', 'part_time')),
    'industries', jsonb_build_object('preferred', jsonb_build_array(), 'avoid', jsonb_build_array()),
    'responsibilities', jsonb_build_object('preferred', jsonb_build_array(), 'avoid', jsonb_build_array('Direct B2C customer service', 'Phone support / call center', 'Consumer-facing sales calls')),
    'germanLevel', 'A2',
    'seniority', jsonb_build_object('preferred', jsonb_build_array()),
    'pay', 'Average or above average for her qualifications and experience',
    'dealbreakers', jsonb_build_array(),
    'notes', 'American, native English speaker with a valid German work permit, German at A2. Focus on jobs where German is not required; German-required jobs are not excluded but should score low on language. Steer away from roles built around direct B2C customer contact, especially phone service.',
    'weights', jsonb_build_object('workMode', 4, 'hours', 2, 'industry', 2, 'responsibilities', 4, 'language', 5, 'seniority', 1, 'pay', 3)
  ),
  jsonb_build_object(
    'keywords', jsonb_build_array('English'),
    'location', 'Frankfurt am Main',
    'radiusKm', 30,
    'days', 30,
    'excludeTitleWords', jsonb_build_array('Ausbildung', 'Praktikum', 'Werkstudent', 'Minijob', 'Fahrer', 'Pflege'),
    'greenhouseBoards', jsonb_build_array(),
    'leverCompanies', jsonb_build_array(),
    'personioCompanies', jsonb_build_array(),
    'maxScorePerRun', 60
  )
);
