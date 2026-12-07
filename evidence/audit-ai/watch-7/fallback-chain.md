# Walkthru transcribe fallback chain

Mocked providers. No live key. Product order: OpenAI → Deepgram → AssemblyAI. One job writes once on success.

| case | fall through? | who wrote | OpenAI credit settled | writes | product UI if the chain ends | honest UI |
| --- | --- | --- | --- | --- | --- | --- |
| openai-timeout-deepgram-ok | openai → deepgram | deepgram | 0 µ$ | 1 | (transcript shown, no fail copy) | (transcript shown) |
| openai-429-deepgram-ok | openai → deepgram | deepgram | 0 µ$ | 1 | (transcript shown, no fail copy) | (transcript shown) |
| openai-500-deepgram-ok | openai → deepgram | deepgram | 0 µ$ | 1 | (transcript shown, no fail copy) | (transcript shown) |
| openai-empty-json-deepgram-ok | openai → deepgram | deepgram | 4500 µ$ | 1 | (transcript shown, no fail copy) | (transcript shown) |
| openai-malformed-deepgram-ok | openai → deepgram | deepgram | 4500 µ$ | 1 | (transcript shown, no fail copy) | (transcript shown) |
| all-timeout | openai → deepgram → assemblyai | none | 0 µ$ | 0 | The job failed. Retry or contact support if it continues. | The provider timed out. Retry in a moment. |
| all-429 | openai → deepgram → assemblyai | none | 0 µ$ | 0 | The job failed. Retry or contact support if it continues. | The provider is busy. Retry in a moment. |
| all-500 | openai → deepgram → assemblyai | none | 0 µ$ | 0 | The job failed. Retry or contact support if it continues. | The provider is temporarily unavailable. |
| all-bad-json | openai → deepgram → assemblyai | none | 4500 µ$ | 0 | The job failed. Retry or contact support if it continues. | The provider returned no usable output. |

## What is wrong

1. **Empty or malformed OpenAI JSON still bills the hold, then Deepgram runs.** Product sets `spent` after `response.ok` and before checking `text` (`openai-transcription-provider.ts`). A 200 with `{}` settles ~$0.0045, then the chain still calls Deepgram. Two bills for one transcript.
2. **When every provider fails, the job is tagged `unknown`.** `transcription-job-worker.ts` failJob always uses `errorCode: "unknown"` unless the daily quota blocked the job. The Audio tab then shows “The job failed. Retry or contact support…” even for a timeout or a 429. Named lines already exist (`provider_timeout`, `provider_rate_limited`, `provider_5xx`).
3. **Last error wins.** An OpenAI 429 followed by a Deepgram timeout shows only the timeout. The 429 is dropped.

Timeout / 429 / 500 that **do** fall through to a working Deepgram: one transcript, one write, OpenAI hold settled at 0. Recording stays. That path is clean except the person is not told OpenAI failed (acceptable if Deepgram is good).

Auto mode still tries local whisper after the whole cloud chain fails. That is a third engine, still one write.
