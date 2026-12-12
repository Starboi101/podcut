# Supabase pieces

- `functions/transcribe`: automatic transcripts. The app posts audio here;
  the function adds the Deepgram key (Edge Function secret `DEEPGRAM_API_KEY`)
  and asks Nova-3 for word timings and speakers. Deployed with JWT checks off
  (sign-in is test-only), guarded by allowed origins, an 80 MB cap, 30 requests
  per device per hour and 600 audio minutes a day (override with the secrets
  `TRANSCRIBE_PER_HOUR` and `TRANSCRIBE_DAILY_MINUTES`). Usage rows go to
  `public.transcribe_usage` (service role only).
