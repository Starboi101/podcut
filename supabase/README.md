# Supabase pieces

- `functions/transcribe`: automatic transcripts. The app posts audio here;
  the function adds the Deepgram key (Edge Function secret `DEEPGRAM_API_KEY`)
  and asks Nova-3 for word timings and speakers. Deployed with JWT checks off
  (sign-in is test-only), guarded by allowed origins, an 80 MB cap, 30 requests
  per device per hour and 600 audio minutes a day (override with the secrets
  `TRANSCRIBE_PER_HOUR` and `TRANSCRIBE_DAILY_MINUTES`). Usage rows go to
  `public.transcribe_usage` (service role only).
- Sign-in: email + password, with "Confirm email" switched off in
  Authentication › Sign In / Providers › Email (tester phase, no emails sent).
- Tester limits (`migrations/20261214_tester_storage_limits.sql`): the `audio`
  bucket takes audio only, up to 20 MB a file; each person can store 50 MB
  (upload policy + `audio_quota_guard` trigger). `my_storage_used()` feeds the
  meter on the You page. The app makes audio small first (mono AAC 64 kbps,
  `src/lib/compress.ts`), about 0.5 MB a minute. 50 MB × 20 testers = the
  free plan's 1 GB.
