# Paste & Listen operation

The `/listen` page accepts up to 2,000 characters of user-supplied text. Its
`/api/audio/private-text` route rate limits requests, calls the private Kokoro
service, and returns MP3 bytes with `Cache-Control: private, no-store`.

The private service uses a temporary directory for WAV and MP3 conversion,
reads the MP3 into memory, and removes both files before responding. It never
writes the text or audio to Supabase or object storage. The browser holds an
object URL only while the page is open or until the user clears or changes the
text. Playback preferences alone are saved in browser local storage.

## Configuration

1. Set the same random secret of at least 32 characters as
   `ONESCRIPTURE_PRIVATE_TTS_TOKEN` in `worker/worker.env` and in the Next.js
   server environment.
2. Start the service with `docker compose -f worker/compose.yaml up -d private-tts`.
3. Set `ONESCRIPTURE_PRIVATE_TTS_URL` on the Next.js server to the private
   service origin. For local Next.js development, use `http://127.0.0.1:8788`.
   For a remote Next.js deployment, put the service behind an authenticated
   HTTPS reverse proxy reachable by that server. Keep port 8788 private.
4. The existing Supabase configuration and audio selection rate limit RPC must
   be available to the Next.js server.

The feature generates audio anew for each request. Once a request completes,
there is no server-side copy to resume. Leaving the page or clearing the audio
releases the browser's copy. Server access logs and any reverse proxy must be
configured not to record request bodies.
