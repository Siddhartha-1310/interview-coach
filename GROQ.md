# Interview Coach · Groq setup

Deploy the API and client together. Existing clients without per-request credentials cannot start AI sessions on the updated API. Keep the existing MongoDB, JWT and email configuration. The API no longer needs a shared Groq key.

1. Sign in and open **AI settings**.
2. Paste a [Groq API key](https://console.groq.com/keys) to fetch models, or type it and click **Load models**.
3. Select an interview model and a Whisper transcription model, or choose typed answers only.
4. Select **Verify and save**. This sends a short JSON test to the interview model using your Groq account. Model listing alone does not establish access or compatibility. The transcription model is tested when you use the microphone.
5. Use **Disconnect** to remove the configuration. Refreshing the page or logging out also clears it.

The full list shows active model IDs from Groq. The pickers use model names to separate likely chat candidates and Whisper models. Some models can appear in the catalog without supporting interview tasks. Changing the interview model may affect score comparability.

## Deployment and privacy

The user key lives in tab memory. AI requests send it to the application API using the X-Groq-Key header. The server creates a request-scoped client and forwards prompts or audio to Groq. Neither browser storage nor MongoDB stores the credential. Interview records and uploaded résumés are still stored by the existing application.

Serve both tiers over HTTPS. Configure proxies to forward X-Groq-Key and X-Groq-Model, redact the key and Authorization from tracing and logs, and disable caching for AI routes. Avoid logging raw request objects. Retire any previous shared key after switching clients.

## Checks

Run npm test in server. Run npm run lint and npm run build in client. For a live check, verify a key, start a short session, submit a voice answer, and confirm the feedback and saved history. Check rate limits and usage in the Groq console.
