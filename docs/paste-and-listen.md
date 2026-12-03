# Paste & Listen operation

The `/listen` page accepts up to 2,000 characters of user-supplied text and
narrates it through the same Supabase queue that verse audio uses. The website
never talks to the Kokoro VPS directly, so no extra service, port, proxy or
Vercel variable is needed.

## Flow

1. `POST /api/audio/private-text` validates the text, applies the shared rate
   limit, and inserts a row into `private_text_jobs` (service role only).
2. The Kokoro worker on the VPS claims it (`claim_private_text_job`) before
   any verse job, since a listener is waiting. It narrates the text, uploads
   `private-text/<job id>.mp3` to the private `scripture-audio` bucket, and
   completes the job. Completing or failing a job **erases the text** in the
   same database statement.
3. The browser polls `GET /api/audio/private-text/<job id>` every 2 seconds
   (bounded at 120 seconds). When ready, it receives a 60-second signed URL,
   downloads the MP3 into memory, and plays it from a `blob:` URL.
4. The browser then calls `DELETE /api/audio/private-text/<job id>`, which
   removes the MP3 and the job row. It also does this on failure or cancel.
5. Anything left behind (a closed tab, a failed delete) expires after one
   hour. The worker sweeps expired jobs every five minutes, deleting both the
   rows and their MP3s.

## What is stored, and for how long

- **Text:** in `private_text_jobs` only from submission until the worker
  finishes, typically seconds. It is never logged.
- **MP3:** in Storage from narration until the browser has downloaded it, or
  at most about an hour if cleanup fails.
- **Browser:** an object URL while the page is open. Clearing or changing the
  text releases it.

## Deploying changes

1. Apply `supabase/migrations/20261203150000_private_text_jobs.sql` to the
   hosted project.
2. On the VPS, update the worker: `git pull`, then
   `docker compose -f worker/compose.yaml up -d --build kokoro-worker`.
3. Deploy the website.

Until the worker is updated, pasted text queues but is never narrated, and the
page reports that the narrator is busy after two minutes.
