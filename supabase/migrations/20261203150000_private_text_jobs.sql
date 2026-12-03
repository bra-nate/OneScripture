-- Paste & Listen queue. Pasted text travels to the Kokoro worker through
-- Supabase, like verse jobs, but is wiped as soon as narration finishes and
-- the MP3 is deleted once the listener's browser has it (or after an hour).
-- Only service_role can touch the table or its functions.

create table public.private_text_jobs (
  id uuid primary key default gen_random_uuid(),
  text text,
  voice_id text not null,
  status text not null default 'queued',
  attempt_count smallint not null default 0,
  locked_by text,
  locked_at timestamptz,
  storage_path text,
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null default now() + interval '1 hour',
  constraint private_text_jobs_status
    check (status in ('queued', 'processing', 'ready', 'failed')),
  constraint private_text_jobs_text_length
    check (text is null or char_length(text) between 1 and 2000),
  constraint private_text_jobs_voice
    check (voice_id in ('af_heart', 'am_michael')),
  constraint private_text_jobs_queued_has_text
    check (status not in ('queued', 'processing') or text is not null),
  constraint private_text_jobs_ready_has_audio
    check (status <> 'ready' or storage_path is not null)
);

create index private_text_jobs_queue_idx
  on public.private_text_jobs (created_at)
  where status in ('queued', 'processing');

create index private_text_jobs_expiry_idx
  on public.private_text_jobs (expires_at);

alter table public.private_text_jobs enable row level security;
revoke all on table public.private_text_jobs from public, anon, authenticated;
grant select, insert, update, delete on table public.private_text_jobs to service_role;

-- Claims the oldest queued job, or one whose worker died mid-narration.
-- A job gets two attempts; after that the listener can simply try again.
create or replace function public.claim_private_text_job(
  p_worker_id text,
  p_lock_timeout_seconds integer default 300
)
returns table (job_id uuid, text text, voice_id text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if length(btrim(p_worker_id)) < 1 or length(p_worker_id) > 128 then
    raise exception 'worker id must contain 1 to 128 characters';
  end if;

  update public.private_text_jobs
  set status = 'failed',
      text = null,
      locked_by = null,
      locked_at = null,
      error_code = 'abandoned_lock',
      completed_at = now()
  where status = 'processing'
    and attempt_count >= 2
    and locked_at < now() - make_interval(secs => p_lock_timeout_seconds);

  return query
  with next_job as (
    select job.id
    from public.private_text_jobs as job
    where job.expires_at > now()
      and (
        job.status = 'queued'
        or (
          job.status = 'processing'
          and job.locked_at < now() - make_interval(secs => p_lock_timeout_seconds)
        )
      )
    order by job.created_at
    for update skip locked
    limit 1
  )
  update public.private_text_jobs as job
  set status = 'processing',
      attempt_count = job.attempt_count + 1,
      locked_by = btrim(p_worker_id),
      locked_at = now()
  from next_job
  where job.id = next_job.id
  returning job.id, job.text, job.voice_id;
end;
$$;

-- Marks a job ready and erases the pasted text in the same statement.
create or replace function public.complete_private_text_job(
  p_job_id uuid,
  p_worker_id text,
  p_storage_path text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.private_text_jobs
  set status = 'ready',
      text = null,
      storage_path = p_storage_path,
      locked_by = null,
      locked_at = null,
      completed_at = now()
  where id = p_job_id
    and status = 'processing'
    and locked_by = btrim(p_worker_id);
$$;

create or replace function public.fail_private_text_job(
  p_job_id uuid,
  p_worker_id text,
  p_error_code text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.private_text_jobs
  set status = 'failed',
      text = null,
      error_code = left(coalesce(nullif(btrim(p_error_code), ''), 'unexpected_error'), 64),
      locked_by = null,
      locked_at = null,
      completed_at = now()
  where id = p_job_id
    and status = 'processing'
    and locked_by = btrim(p_worker_id);
$$;

-- Removes expired jobs and hands back their MP3 paths so the caller can
-- delete the objects through the Storage API.
create or replace function public.take_expired_private_text_jobs()
returns table (storage_path text)
language sql
security definer
set search_path = ''
as $$
  delete from public.private_text_jobs
  where expires_at <= now()
  returning private_text_jobs.storage_path;
$$;

revoke all on function public.claim_private_text_job(text, integer)
  from public, anon, authenticated;
revoke all on function public.complete_private_text_job(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.fail_private_text_job(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.take_expired_private_text_jobs()
  from public, anon, authenticated;

grant execute on function public.claim_private_text_job(text, integer) to service_role;
grant execute on function public.complete_private_text_job(uuid, text, text) to service_role;
grant execute on function public.fail_private_text_job(uuid, text, text) to service_role;
grant execute on function public.take_expired_private_text_jobs() to service_role;
