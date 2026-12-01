-- Live talk for the Survey agent (KAL-527, Nightly flag survey-agent-live).
-- The survey-agent function holds the most a live session can cost on the
-- shared AI credit when it starts one, and keeps the hold here; the app
-- reports the session's token use when it ends, which settles the hold once.
-- A session the app never ends keeps its full hold (counted as spent).
-- Service role only.
create table if not exists public.survey_agent_live_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  model text not null,
  held_micros bigint not null,
  actual_micros bigint,
  usage jsonb,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists survey_agent_live_sessions_user_started
  on public.survey_agent_live_sessions (user_id, started_at desc);

alter table public.survey_agent_live_sessions enable row level security;
revoke all on public.survey_agent_live_sessions from anon, authenticated;

INSERT INTO public.feature_flags (key, mode, description) VALUES
  ('survey-agent-live', 'off', 'Survey agent: live talk on OpenAI realtime voice.')
ON CONFLICT (key) DO NOTHING;

-- Live sessions count in the day's totals too.
alter table public.survey_agent_daily_usage
  drop constraint if exists survey_agent_daily_usage_kind_check;
alter table public.survey_agent_daily_usage
  add constraint survey_agent_daily_usage_kind_check check (kind in ('turn', 'transcribe', 'speak', 'look', 'live'));
