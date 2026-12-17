# Hosted speech, translation and voice services for a browser client

Researched 2026-12-17 from public documentation, pricing pages and public leaderboards. No account was created and no service was called with audio or text, so **every latency and quality statement below is somebody else's measurement or claim, never ours**.

How to read it:

- "Seen" dates are 2026-12-17 unless another date is given. Dates in brackets are the page's own "last updated" date.
- **[claim]** = the vendor's own number. **[indep.]** = a third party's measurement. **[inferred]** = derived by us from a documented example; check it on a real bill. **not found** = looked for, not seen.
- Prices are list prices in USD without tax, unless marked ¥.
- The 13 languages: zh en ja ko es fr de pt it ru id th vi.

## 1. Short answer

1. **Two vendors cover almost everything, and one adapter set serves both stacks.**
   - **Alibaba Model Studio** (Beijing for mainland China, the same protocol in Singapore for abroad): recogniser `qwen-audio-3.1-asr-flash-streaming`, translator `qwen3.8-flash`, voice `qwen-audio-3.1-tts-flash` with a cloned voice. All 13 languages in every stage. About **$0.0026 per minute of speech** in Beijing and **$0.0029** in Singapore **[inferred in part]**.
   - **Soniox** (US, EU, Japan, India): `stt-rt-v6` with built-in streaming translation plus `tts-rt-v2` with a cloned voice. All 13 languages. About **$0.015 per minute of speech**. No retention and no training by default, hard monthly spending limit.
2. **Mainland stack:** Alibaba Beijing. **Global stack:** Soniox for recognition and translation, Soniox voice first, with Alibaba Singapore and Inworld TTS-2 Flash as measured alternatives for the voice.
3. **The models named in the brief have been overtaken.** `qwen3-asr-flash-realtime` and Qwen3-TTS-VC still exist, but the Qwen-Audio 3.1 family (late 2026) is cheaper, covers th/vi/id in the voice, and has better independent recognition scores. Soniox, which had no voice product a year ago, now has cloning.
4. **OpenAI, Gemini and Claude list neither mainland China nor Hong Kong nor Russia as supported.** OpenAI also forbids *offering access* to unsupported places, so a gateway abroad does not solve this for users in mainland China.
5. **Nothing here proves casual-speech quality or the sound of a clone across languages.** All leaderboards found are English, or preset voices. That has to be measured by us.

## 2. Recognition (streaming)

### 2.1 Comparison

| Service, model id | Protocol and audio in | Price | Silence / open connection billed? | Languages missing of 13 | Custom words / context |
|---|---|---|---|---|---|
| **Soniox** `stt-rt-v6` (3 Nov 2026) | WebSocket, binary frames; pcm_s16le and others, or auto: aac aiff amr asf flac mp3 ogg wav webm | $2 /1M audio tokens, $4 /1M text tokens in and out; about $0.12/h, **$0.18/h with translation** [claim] | **Yes: "full stream duration"**, so about $0.06/h for a silent open stream | none | `context`: key/values, free text, `terms`, `translation_terms`; max 8,000 tokens |
| **Alibaba** `qwen-audio-3.1-asr-flash-streaming` | WebSocket, binary frames; pcm wav mp3 opus(ogg) speex aac amr, mono | Beijing $0.848 in / $0.636 out per 1M tokens; Singapore $0.93 / $0.70. The doc's example bills 50 input tokens for 4 s, so **about $0.04/h** [inferred] | not found; assume sent audio is billed, and stop sending in silence | none | inline `vocabulary` (word to weight 1-5 or 50, up to 2000), stored lists, conversation `context` updatable mid-task |
| **Alibaba** `qwen-audio-3.1-asr-flash-message` | same protocol, 16 kHz, one utterance at a time | same; also in Tokyo | same | none (tuned for id ja th fil vi ko ms) | same, plus `disfluency_removal_enabled` |
| **Alibaba** `qwen3-asr-flash-realtime` | WebSocket, base64 in JSON; pcm or opus, 8/16 kHz | Beijing $0.000047/s ($0.17/h); Singapore $0.00009/s ($0.32/h) | billed per second of input audio | none | `corpus.text` up to 10,000 tokens |
| **Alibaba** `fun-asr-realtime`, `paraformer-realtime-v2` | WebSocket, binary | $0.000047/s and $0.000035/s in Beijing; Fun-ASR $0.00009/s in Singapore; Paraformer Beijing only | per second of input audio | not checked | hot words |
| **ElevenLabs** `scribe_v3_live` | WebSocket | $0.22/h, keyterms +$0.05/h | not found | none claimed (90+ languages) | keyterms |
| **Deepgram** `nova-3` multilingual | WebSocket | $0.0058/min promotional (was $0.0092), keyterms +$0.0013/min | per second of processed audio, silence included | none on the model page | keyterms |
| **Deepgram** `flux-general-multi` | WebSocket, turn detection | $0.0078/min | same | **zh ko id th vi** | keyterms |
| **AssemblyAI** STT-3.7-Realtime | WebSocket | $0.30/h; Agent variant $0.45/h | not checked | "32 languages"; vi and ko listed, the full list was not checked | built-in keyterms |
| **OpenAI** `gpt-live-transcribe` | WebSocket / WebRTC | $0.017/min ($1.02/h) | by audio duration | not checked | not checked |
| **Google** `gemini-transcribe-live-1` | Live API WebSocket; 8/16 kHz PCM | about $0.0064/min | by audio tokens sent | "88 languages", list not checked | 1,000 terms |
| **Google** Chirp 3 | gRPC | $0.016/min | per second | not checked | not checked |
| **Azure** real-time | Speech SDK | $1.00/h; translation $2.50/h | not checked | not checked | not checked |
| **Volcengine** 豆包流式语音识别 2.0 | WebSocket, own binary framing | ¥1/h; BytePlus $0.15/h | by audio duration | the low-latency two-way mode takes **Chinese, English and dialects only**; other languages need the `nostream` mode | hot words, context |
| **Cartesia** `ink-2` | WebSocket | 3 credits/s, $0.40/h on the Scale plan | not checked | stable model only en fr hi ja es; `ink-preview` has 44 | 500 keyterms (preview) |
| **Fish** `transcribe-stream-2` | WebSocket | $0.12/h until 31 Dec 2026, then $0.26/h | **yes, session time** | not checked | not checked |

### 2.2 Independent numbers (English only)

Artificial Analysis streaming index: word error rate, and seconds from detected end of speech to the final text (https://artificialanalysis.ai/speech-to-text/streaming). The "AgentTalk" column is the conversational part.

| Model | WER index | AgentTalk | Seconds to final |
|---|---|---|---|
| Qwen Audio 3.1 ASR Flash **Message** Streaming | **2.0 %** (best of the list) | 1.9 % | 0.79 |
| MAI-Transcribe-2-Streaming (Microsoft) | 2.5 % | 2.3 % | 0.13 |
| Gemini Transcribe Live 1 | 2.6 % | 1.7 % | 0.33 |
| ElevenLabs Scribe v3 Live | 2.9 % | 2.9 % | **0.08** |
| AssemblyAI STT-3.7-Realtime-Agent | 3.2 % | 2.3 % | 0.10 |
| Qwen3 ASR Flash Realtime | 3.8 % | 2.5 % | 0.40 |
| GPT Live Transcribe | 3.9 % | 2.8 % | 0.81 |
| **Soniox v6 Real-Time** | **4.6 %** | 3.7 % | **0.08** |
| Chirp 3 Streaming | 4.8 % | 4.3 % | 1.28 |
| Azure real-time | 5.2 % | 4.9 % | 0.62 |
| Deepgram Flux EN / Nova-3 | 5.9 % / 6.6 % | 5.3 % / 5.1 % | 0.04 / 0.07 |

The `-streaming` Qwen model we recommend is **not** in this list; only its `-message` sibling is.

Coval (https://benchmarks.coval.ai/stt), median time to final segment: Scribe v3 Live 72 ms, Nova-3 94 ms, Flux multi 147 ms, Gemini 3.5 Transcribe Live 266 ms, Soniox v6 278 ms, Chirp 3 645 ms. The two sites rank Soniox's speed differently because they define the metric differently.

Soniox publishes a table from the Pipecat benchmark in which it looks better than here (https://soniox.com/benchmarks). It is a vendor page quoting a third party.

**No independent result was found for fast casual Chinese, Japanese, Thai, Vietnamese or Indonesian.** Run our own recordings before fixing the choice. Real recordings may not leave the computer, so use synthetic or licensed speech for that.

## 3. Translation

| Model | Price per 1M tokens in / out | Latency seen | Terms and context | Places |
|---|---|---|---|---|
| **`qwen3.8-flash`** | Beijing $0.113 / $0.382; Singapore $0.15 / $0.47 | 1.4 s p50 on one gateway [indep., thinking not separated] | free prompt: history, nicknames, style | Beijing, Singapore, US, others |
| `qwen3.7-flash` | Beijing $0.028 / $0.110; Singapore $0.030 / $0.130 | 1.1 s, same source | same | same |
| `qwen-mt-flash` | Beijing $0.101 / $0.28; intl $0.16 / $0.49 | not found | `terms`, `tm_list`, `domains`; **no system message, no history** | 92 languages. **Limit 60 requests/min** |
| `qwen-mt-lite` | Beijing $0.086 / $0.229; intl $0.12 / $0.36 | "fastest" [claim] | same | 31 languages |
| **`gpt-6-luna`** | $0.10 / $0.50 (Fast mode double) | 0.5 s at best provider, same gateway | free prompt; set `reasoning_effort: "none"` | not CN, HK, RU |
| **`claude-haiku-5.5`** | $0.10 / $0.50 up to 100k prompt | 0.5-0.6 s | free prompt | not CN, HK, RU |
| `gemini-3.5-flash-lite` | $0.30 / $2.50 | 0.6-0.7 s | free prompt | not CN, HK, RU |
| `deepseek-flash` (V4.1) | $0.15 / $0.60; **double at peak**, 01-04 and 06-10 UTC on weekdays | 1.0 s from DeepSeek itself | free prompt; thinking is on by default, turn it off | Chinese company; the API page names no country limit |
| Soniox built-in | inside the recogniser price | streams while the person is speaking | `translation_terms`, shared context | one target language per stream |
| 豆包机器翻译 | ¥1.8 / ¥5.4 | not found | not checked | mainland |
| DeepL | official price not found; third-party pages say about $25 per 1M characters | not found | glossaries | not checked |

Latency is p50 on live traffic at Vercel's AI Gateway (https://vercel.com/ai-gateway/models/gpt-6-luna/providers and the same address for the other models). It does not say whether reasoning was on, so treat it as an upper hint. Artificial Analysis measures these models mostly with reasoning on, which does not apply here.

DeepL at about $0.0225 for 900 characters would cost more than the whole Alibaba stack.

**Why an ordinary small model rather than Qwen-MT:** slang, nicknames and half sentences need the previous lines and a list of who is in the room. Qwen-MT takes one message without history, and 60 requests a minute for the whole account is about five people talking at once.

## 4. Voice (streaming, with cloning)

### 4.1 Comparison

| Service, model id | Price | 900 characters | Creating / keeping a voice | Missing of 13 | Reference audio |
|---|---|---|---|---|---|
| **Alibaba `qwen-audio-3.1-tts-flash`** | Beijing $0.212 in / $1.696 out per 1M tokens; Singapore $0.23 / $1.87. Doc example: 40 characters = 30 output tokens | **about $0.0013-0.0014** [inferred] | **free**; 1,000 voices per account | none | 10-20 s recommended, max 60 s |
| Alibaba `qwen-audio-3.1-tts-plus` | Beijing $0.20, Singapore $0.30 per 10,000 characters (a Chinese character counts 2) | $0.018 / $0.027 | free, same quota | none | same |
| Alibaba `cosyvoice-v3.5-flash` | $0.116 per 10,000, Beijing only | $0.0104 | free | **es it** | same |
| Alibaba `qwen3-tts-vc-realtime` | model price not found; voice $0.01 each | not found | `qwen-voice-enrollment` | **3 or more**: the page says 10 languages without naming them | 5 s+ |
| **Soniox `tts-rt-v2`** | $4 /1M text tokens, $21.50 /1M audio tokens; about $0.70/h | **$0.0118** | free as far as the price page shows; **20 voices per organization by default** | none (zh simplified only) | up to 2 min |
| **Inworld `inworld-tts-2-flash`** | $15 /1M characters on demand, $10 on the $25 plan | $0.0135 | 100 voices on demand (5 on free accounts), 500 / 3,000 / 10,000 on plans | none; id th vi are "tier 2" | 10-30 s |
| Inworld `inworld-tts-2` | $25 /1M on demand | $0.0225 | same | same | same |
| Fish `s3-pro` | $15 /1M **UTF-8 bytes** (Chinese, Japanese, Thai cost 3 bytes a character) | $0.0135 Latin | no price listed; also works without storing a voice | none | short clip |
| ElevenLabs `eleven_v4_turbo` | $0.04 /1k characters | $0.036 | in paid plans | none claimed (90+) | instant clone |
| ElevenLabs `eleven_flash_v2_5` | $0.04 /1k | $0.036 | same | **th** (32 languages) | same |
| Cartesia `sonic-3.6` | 1 credit/character; $45-65 per 1M over the plan | $0.035-0.059 | from the $5 plan | none (44) | 10-60 s |
| MiniMax `speech-2.8-turbo` / `hd` | $60 / $100 per 1M | $0.054 / $0.09 | **$1.50 per voice**, deleted if unused for 7 days | none | 10 s - 5 min |
| Volcengine 声音复刻 2.0 | ¥3 per 10,000 characters | ¥0.27 | **¥138 per voice**, less in bulk | not checked | 14-30 s |
| BytePlus voice replication | $30 /1M | $0.027 | **$2 per voice** | not checked | same |
| Azure Personal Voice | $24 /1M; storage meter $600 per 1,000 voices (period not stated in the price feed) | $0.0216 | access by application | none claimed (about 100) | 5-90 s |
| Google Chirp 3 instant custom voice | $60 /1M | $0.054 | key kept by us, not by Google | an en-US voice can only speak de es fr pt besides English: **not usable across our languages** | about 10 s |
| Palabra TTS | $0.009 /1k | $0.0081 | not checked | full list not checked | **30 s minimum** by API |
| DeepSeek TTS | $0.45 per 10,000, half price for now | - | **no cloning**, two voices | es fr de pt it ru | - |
| OpenAI | - | - | cloning only for approved customers, through sales | - | - |

### 4.2 Time to first sound and naturalness

Coval (https://benchmarks.coval.ai/tts, 47 samples, median ms to the first audible sound), and the Artificial Analysis Speech Arena score (https://artificialanalysis.ai/text-to-speech/leaderboard; preset voices, not clones):

| Model | First sound [indep.] | Vendor's claim | Arena score |
|---|---|---|---|
| Palabra TTS v1 | 31 | 35 | - |
| **Inworld TTS-2 Flash** | **56** | 20 (server side, P90) | 1215 |
| Inworld TTS-2 | 175 | 100 | 1276 |
| ElevenLabs v4 Turbo | 185 | about 100 | 1345 |
| ElevenLabs Flash v2.5 | 226 | about 75-100 | - |
| Cartesia Sonic 3.6 | 289 | not found | 1296 |
| Fish S2.1 Pro | 293 | S3 Pro: 40-60 server side | S3 Pro 1343 |
| **Soniox tts-rt-v2** | **332** | none | **1183** |
| Google Chirp 3 HD | 481 | - | - |
| Alibaba `qwen3-tts-flash-realtime` (old) | 722, test location unknown | - | - |
| **Alibaba `qwen-audio-3.1-tts-flash`** | **not found** | not found | not rated; the **Plus** model is first with **1357** |

OpenRouter shows 0.47 s for `qwen-audio-3.1-tts-flash`. That includes its own proxy.

**No independent comparison of clone likeness, or of one cloned voice speaking another language, was found.** This is the property the product depends on most.

## 5. All-in-one speech translation

| Service, model id | Price for 60 s of speech | Voice kept? | Languages out of 13 | Notes |
|---|---|---|---|---|
| **Alibaba `qwen3.8-livetranslate-flash-realtime`** | Singapore: 420 in x $7.5 + 750 out x $30 per 1M = **$0.026** (up to $0.030 if text is billed too); Beijing **$0.019-0.022** | Yes: copied live (`once`/`always`) or a stored voice id | all 13 with sound (language list read on the 3.5 page) | 2.3 s delay [claim for 3.5]. Silence removed by the server is not billed. **10 requests/min, 100,000 tokens/min per account** |
| **Google `gemini-4-live-translate`** | $0.0053 in + $0.0315 out = **$0.037** | Yes, copied live by default; a stored clone is not accepted | all needed ones listed as far as checked (70+) | not CN, HK, RU. Free tier content is used by Google; paid is not |
| OpenAI `gpt-realtime-translate` | **$0.034** by audio duration | "Dynamic voice adaptation", tone and pitch, no choice | **no Thai** (13 output languages) | Silence must be streamed, so it is billed. One session per speaker and language. No vocabulary |
| Palabra | **$0.04** | Yes, live copy | 60+, list not fully checked | Under 1 s [claim], no retention [claim], 10 sessions |
| Azure Live Interpreter | $1/h in + $2/h custom voice + $10/1M characters = **$0.059** | Yes, personal voice, by application | not checked | |
| BytePlus / 豆包同声传译 2.0 | $0.076 / about ¥0.50 | Yes, live copy for 16 languages | all 13, but **one side must be Chinese or English** | 2-3 s [claim]. Japanese to Korean impossible directly |
| ElevenLabs realtime translation | price not found; parts cost about $0.041 | Yes, `voice_id` | 90+ | enterprise workspaces only |
| Soniox STT + translation + TTS | **$0.015** | Yes, stored clone | all 13 | a two-socket pipeline, documented by Soniox |

Every extra listening language multiplies the whole price of an all-in-one service. A pipeline pays recognition once. `qwen3.8-livetranslate` is the best one to keep as a comparison for delay.

## 6. Terms, places, privacy, spending limits

| Vendor | Kept by default | Used for training | Way out | Places | Spending limit at the vendor | Trial |
|---|---|---|---|---|---|---|
| **Soniox** | Nothing for real-time streams; a cloned voice stays until deleted | **Never** | not needed | No country list found; regions US, EU, JP, IN, on request per project | **Yes, monthly per organization and project; requests are refused above it** (small delay) | None since Oct 2025 |
| **Alibaba** | Up to 30 days | "Never" without authorization | Zero retention for enterprise customers, by application, **outside mainland China only**. 3.1 ASR/TTS and qwen3.8-flash are covered | Beijing, Singapore, Frankfurt, Tokyo, Hong Kong, Virginia; not every model everywhere | **Yes, monthly per account, workspace and API key, with automatic stop** (small delay) | Singapore only, 90 days: about 1M tokens per model, 10,000 characters of TTS, 10 h of Qwen3-ASR |
| **Inworld** | Content retained unless zero retention is on | Privacy policy allows use for training | Zero retention from the **$300/month** plan | US-embargoed places excluded; no China statement found | Prepaid credit; auto-reload is optional | about 70 min of TTS |
| ElevenLabs | Yes | Yes, to improve services | Opt-out in settings; zero retention is enterprise only | US-sanctioned places excluded | not checked | 10,000 characters |
| Cartesia | Yes | **Yes** | Form; zero retention enterprise only, **never for cloning** | not found | Overage is off by default | 20,000 credits, no commercial use |
| Fish | Yes | **Yes, terms allow training on content** | Enterprise agreement | US export rules | Prepaid | `s3-pro-free` |
| Deepgram | Sampled data | Yes by default | `mip_opt_out=true` per request | EU endpoint | not found | $200 |
| AssemblyAI | not checked | Some files | Opt-out, not for EU processing | EU endpoint | not found | $50 |
| OpenAI | 30 days abuse logs | No | By approval | **No CN, HK, RU**; offering access there can end the account | not checked | none found |
| Google Gemini | not checked | Free tier yes, paid no | Use paid | **No CN, HK, RU** | not checked | free tier |
| Anthropic | not checked | not checked | - | **No CN, HK, RU** | not checked | - |

Commercial points that concern us:

- Every cloning service makes **us** responsible for the speaker's consent. Azure, Google and OpenAI demand a spoken consent statement. Soniox, Alibaba, Inworld and BytePlus only require that we have consent. Our own consent screen must record when and for which service it was given.
- Soniox forbids reselling the service as such and using outputs to train models. **Nothing that comes out of Soniox may feed our own voice learning or a test set for other models.**
- Alibaba reviews reference recordings: a voice starts as `DEPLOYING` and may end as `UNDEPLOYED`. Text passes a content filter that cannot be switched off. Blocked content may be kept for up to 2 years.
- Mainland law for a service offered there: *Deep Synthesis Provisions*, article 14, require separate consent for editing voices (https://www.chinalawtranslate.com/en/deep-synthesis/). The labelling measures in force since 1 Sep 2025 require an audible cue or a visible label for synthetic speech (https://www.chinalawtranslate.com/en/ai-labeling/). Whether our own service would need a filing or licence there was **not researched** and needs a lawyer.

Default limits that will be hit first:

| Service | Default |
|---|---|
| Soniox recognition | 10 streams at once, 100 requests/min, 300 min per stream |
| Soniox voice | **3 streams at once**, 100 requests/min, 2 min per stream, 5 streams per socket |
| Soniox cloned voices | **20 per organization** |
| Alibaba `qwen-audio-3.1-asr-flash-streaming` | 1,200 tasks/min |
| Alibaba `qwen-audio-3.1-tts-flash` | **180 tasks/min**, about 15 people talking without pause at 12 sentences/min |
| Alibaba voice creation | 600 requests/min, 1,000 voices per account |
| Inworld on demand | 5 at once |

## 7. Wire protocols

All of these run server to server. Long-lived keys stay in the gateway.

### 7.1 Soniox recognition, with optional translation

Docs: https://docs.soniox.com/api-reference/stt/websocket-api , /stt/rt/endpoint-detection , /translation/stt-translation/rt-translation

```
wss://stt-rt.soniox.com/transcribe-websocket        (also stt-rt.eu / stt-rt.jp / stt-rt.in .soniox.com, key per region)
Authorization: Bearer <KEY>
```

The old `api_key` field in the first message stops working on **15 January 2027**. Use the header.

First message (text frame):

```json
{
  "model": "stt-rt-v6",
  "audio_format": "pcm_s16le", "sample_rate": 16000, "num_channels": 1,
  "language_hints": ["zh"],
  "enable_language_identification": true,
  "enable_endpoint_detection": true,
  "endpoint_latency_adjustment_level": 2, "endpoint_sensitivity": 0.3, "max_endpoint_delay_ms": 1000,
  "context": {
    "general": [{ "key": "setting", "value": "Friends chatting" }],
    "terms": ["nickname1", "nickname2"],
    "translation_terms": [{ "source": "nickname1", "target": "nickname1" }]
  },
  "translation": { "type": "one_way", "target_language": "en" },
  "client_reference_id": "<random id>"
}
```

- Leave `translation` out to only recognise. `two_way` needs `language_a` and `language_b`.
- `max_endpoint_delay_ms` 500-3000 (default 2000), level 0-3, sensitivity -1 to 1.
- **Audio:** binary frames, raw bytes.
- **Control:** `{"type":"finalize"}` forces everything final and returns a `<fin>` token; send it about 200 ms after speech ends and not too often. `{"type":"ping","id":7}` gets `{"type":"pong","id":7}`. A stream dies after 20 s without a message.
- **End:** an **empty text frame**. Keep reading until `finished`.

Result:

```json
{ "tokens": [
    { "text": "你好", "start_ms": 600, "end_ms": 760, "confidence": 0.97, "is_final": true, "language": "zh", "translation_status": "original" },
    { "text": "Hello", "confidence": 0.95, "is_final": true, "language": "en", "source_language": "zh", "translation_status": "translation" },
    { "text": "<end>", "is_final": true } ],
  "final_audio_proc_ms": 760, "total_audio_proc_ms": 880 }
```

- Final tokens arrive once: append them. Non-final tokens are replaced by every message.
- `translation_status` is `none`, `original` or `translation`. Translated tokens have no times and do not line up one to one.
- `<end>` closes a sentence. Last message: `{"tokens":[],...,"finished":true}`.
- Error: `{"error_code":503,"error_type":"service_unavailable","error_message":"...","request_id":"..."}`, then the socket closes. 402 = balance or budget used up.

### 7.2 Alibaba `qwen-audio-3.1-asr-flash-streaming` (recommended)

Docs: https://www.alibabacloud.com/help/en/model-studio/qwen-audio-asr-streaming-client-events and `...-server-events`

```
wss://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference
wss://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api-ws/v1/inference       (other key)
Authorization: Bearer <KEY>
```

First message. Wait for `task-started` before sending audio:

```json
{ "header": { "action": "run-task", "task_id": "<uuid>", "streaming": "duplex" },
  "payload": { "task_group": "audio", "task": "asr", "function": "recognition",
    "model": "qwen-audio-3.1-asr-flash-streaming",
    "parameters": { "format": "pcm", "sample_rate": 16000, "language_hints": ["zh"],
      "max_sentence_silence": 400, "vad_model": "near_meeting_16k", "heartbeat": true,
      "vocabulary": { "nickname1": 4 } },
    "input": { "context": [ { "role": "user", "content": [ { "type": "input_text", "text": "previous line" } ] } ] } } }
```

- `max_sentence_silence` 200-6000 ms, default 800. Weights 1-5; 50 is a "super" word, at most 50 of those.
- **Audio:** binary frames; the examples send 100 ms (3,200 bytes) at a time.
- **Context while running:** same header with `"action":"continue-task"` and `payload.input.context`. Five messages per kind, 400 characters per turn.
- **End:** `{"header":{"action":"finish-task","task_id":"<uuid>","streaming":"duplex"},"payload":{"input":{}}}`, then read until `task-finished`.

Result:

```json
{ "header": { "task_id": "<uuid>", "event": "result-generated" },
  "payload": { "output": { "sentence": { "sentence_id": 1, "begin_time": 0, "end_time": null, "text": "Please",
      "sentence_end": false, "words": [ { "text": "Please", "begin_time": 0, "end_time": 320, "punctuation": "", "fixed": false } ] } },
    "usage": { "input_tokens": 50, "output_tokens": 13, "total_tokens": 63 } } }
```

- Each result **replaces** the text of its `sentence_id`. `sentence_end: true` is final. Skip `heartbeat: true`.
- `usage` is cumulative for the task: never add it up.
- `stash` previews the next sentence; do not append it.
- Failure: `"event":"task-failed"` with `error_code` and `error_message` in the header; close the socket.

### 7.3 Alibaba `qwen3-asr-flash-realtime`

Docs: https://www.alibabacloud.com/help/en/model-studio/qwen-asr-realtime-client-events , `...-server-events` , `qwen-asr-realtime-interaction-process`

```
wss://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime?model=qwen3-asr-flash-realtime
Authorization: Bearer <KEY>
```

```json
{ "event_id": "e1", "type": "session.update", "session": {
    "input_audio_format": "pcm", "sample_rate": 16000,
    "input_audio_transcription": { "language": "zh", "corpus": { "text": "nicknames and topic" } },
    "turn_detection": { "type": "server_vad", "threshold": 0.0, "silence_duration_ms": 400 } } }
{ "event_id": "e2", "type": "input_audio_buffer.append", "audio": "<base64>" }
{ "event_id": "e3", "type": "input_audio_buffer.commit" }
{ "event_id": "e4", "type": "session.finish" }
```

- `turn_detection: null` is manual mode; only then send `commit`. Keep under 60 s per session in manual mode.
- Interim: `conversation.item.input_audio_transcription.text`. Show `text` (fixed) + `stash` (may change).
- Final: `conversation.item.input_audio_transcription.completed` with `transcript`, `language`, `emotion`.
- Also `session.created`, `session.updated`, `input_audio_buffer.speech_started` / `speech_stopped` / `committed`, `conversation.item.created`, `...failed`, `error`, `session.finished`. Close only after `session.finished`, or the last sentence is lost.
- The limit is 20 new sessions per second on the limits page and 1,200/min on the model page.

### 7.4 Translation: chat completions with streaming

Docs: https://www.alibabacloud.com/help/en/model-studio/machine-translation , `.../deep-thinking` , https://developers.openai.com/api/docs/models/gpt-6-luna

```
POST https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions      qwen3.8-flash, qwen-mt-*
POST https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions
POST https://api.openai.com/v1/chat/completions                                                   gpt-6-luna
POST https://api.deepseek.com/chat/completions                                                    deepseek-flash
Authorization: Bearer <KEY>
```

```json
{ "model": "qwen3.8-flash", "stream": true, "stream_options": { "include_usage": true },
  "enable_thinking": false, "temperature": 0.2, "max_tokens": 200,
  "messages": [ { "role": "system", "content": "Translate casual speech into English. ..." },
                { "role": "user", "content": "..." } ] }
```

- Reasoning must be off, and each family has its own switch: `enable_thinking: false` for Qwen, `"reasoning_effort": "none"` for `gpt-6-luna`; DeepSeek's switch is on its "Thinking Mode" page (not copied here).
- Answer: server-sent events, `data: {"choices":[{"delta":{"content":"..."}}]}`, a last chunk with empty `choices` and `usage`, then `data: [DONE]`.
- `qwen-mt-flash` / `-lite` use the same address with exactly one user message and `"translation_options": {"source_lang":"Chinese","target_lang":"English","terms":[{"source":"...","target":"..."}]}`.

### 7.5 Voice 1: Alibaba `qwen-audio-3.1-tts-flash`

Docs: https://www.alibabacloud.com/help/en/model-studio/qwen-audio-tts-client-events , `qwen-audio-tts-server-events` , `voice-clone-design-http-api`

Create a voice (Beijing or Singapore; WAV 16-bit, MP3 or M4A, at least 16 kHz, at most 10 MB):

```
POST https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/customization
Authorization: Bearer <KEY>
```
```json
{ "model": "voice-enrollment", "input": { "action": "create_voice", "target_model": "qwen-audio-3.1-tts-flash",
    "prefix": "u1a2b3", "audio": "data:audio/wav;base64,...", "language_hints": ["zh"],
    "max_prompt_audio_length": 20.0, "enable_preprocess": false } }
```

- Answer: `{"output":{"voice_id":"qwen-audio-3.1-tts-flash-u1a2b3-xxxxxx"},"usage":{"count":1},"request_id":"..."}`
- Poll `{"action":"query_voice","voice_id":"..."}` until `status` is `OK` (`DEPLOYING`, `UNDEPLOYED` = refused).
- Delete: same address, `{"model":"voice-enrollment","input":{"action":"delete_voice","voice_id":"..."}}`. Also `list_voice`, `update_voice`.
- `prefix`: letters and digits, at most 10. Never put a name there. `query_voice` returns a link to the stored recording, so Alibaba **keeps the clip** as long as the voice exists.
- A voice belongs to one model and one region.

Speak:

```
wss://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference     (also ap-southeast-1, eu-central-1)
```
```json
{ "header": { "action": "run-task", "task_id": "<uuid>", "streaming": "duplex" },
  "payload": { "task_group": "audio", "task": "tts", "function": "SpeechSynthesizer", "model": "qwen-audio-3.1-tts-flash",
    "parameters": { "text_type": "PlainText", "voice": "<voice_id>", "format": "pcm", "sample_rate": 24000, "language_hints": ["en"] },
    "input": {} } }
{ "header": { "action": "continue-task", "task_id": "<uuid>", "streaming": "duplex" }, "payload": { "input": { "text": "Hello there." } } }
{ "header": { "action": "finish-task", "task_id": "<uuid>", "streaming": "duplex" }, "payload": { "input": {} } }
```

- Wait for `task-started` before `continue-task`. Text may come in pieces, but **sound starts only after a complete sentence** or `finish-task`.
- Sound comes as **binary frames**, each announced by a `result-generated` event with `output.type` = `sentence-synthesis`. `sentence-begin` and `sentence-end` carry text and cumulative usage.
- End: `task-finished`. Cancel: `finish-task` with `"input":{"directive":"cancel"}`.
- Reuse the socket for the next `run-task` with a new `task_id`.
- Formats pcm, wav, mp3, opus; 8-48 kHz; `rate` 0.5-2.0. `enable_aigc_tag: true` writes the Chinese label into wav, mp3 and opus, not into pcm.

### 7.6 Voice 2: Soniox `tts-rt-v2`

Docs: https://docs.soniox.com/api-reference/tts/websocket-api , /api-reference/voices/create_voice , /api-reference/voices/delete_voice , /tts/concepts/voice-cloning

```
POST   https://api.soniox.com/v1/voices          multipart/form-data: name (unique, up to 128), file (up to 2 min, 35 MB)
GET    https://api.soniox.com/v1/voices/{id}
DELETE https://api.soniox.com/v1/voices/{id}     204, removes the voice and its embeddings
Authorization: Bearer <KEY>                      regional: api.eu / api.jp / api.in .soniox.com
```

- 201 answer: `{"id":"<uuid>","name":"...","filename":"...","created_at":"...","models":[{"model":"tts-rt-v2","status":"processing"}]}`.
- Poll until that model is `ready` ("typically within seconds"). Other states: `not_computed`, `failed`. A new model needs the recompute call.

```
wss://tts-rt.soniox.com/tts-websocket            (also tts-rt.eu / .jp / .in)
Authorization: Bearer <KEY>
```
```json
{ "stream_id": "s1", "model": "tts-rt-v2", "language": "en", "voice": "<uuid>", "audio_format": "pcm_s16le", "sample_rate": 24000, "reduce_silence": true }
{ "stream_id": "s1", "text": "Hello ", "text_end": false }
{ "stream_id": "s1", "text": "there.", "text_end": true }
```

- Sound: `{"stream_id":"s1","audio":"<base64>","audio_end":false}`; the last one has `audio_end: true`, then `{"stream_id":"s1","terminated":true}`. Reuse the id only after that.
- Cancel: `{"stream_id":"s1","cancel":true}`.
- **Can start speaking before the sentence is complete.** A stream that gets no text for a few seconds without `text_end` is ended, so open it with the first translated words, not earlier.
- Between streams, send a keepalive at least every 40 s (every 20-30 s recommended). An error ends one stream and not the socket. `speed` 0.7-1.3.

### 7.7 Voice 3: Inworld `inworld-tts-2-flash` (alternative with the lowest measured delay)

Docs: https://docs.inworld.ai/api-reference/ttsAPI/texttospeech/synthesize-speech-websocket , .../voiceservice/clone-voice , .../delete-voice

```
POST   https://api.inworld.ai/voices/v1/voices:clone     {"displayName":"u1a2b3","languageCode":"zh-CN","voiceSamples":[{"audioData":"<base64 wav/mp3>"}]}
       -> {"voice":{"voiceId":"<workspace>__<voice>",...}}
DELETE https://api.inworld.ai/voices/v1/voices/{voiceId}  -> {}
Authorization: Basic <KEY>
```
```
wss://api.inworld.ai/tts/v1/voice:streamBidirectional
```
```json
{ "create": { "voiceId": "<voiceId>", "modelId": "inworld-tts-2-flash", "language": "en-US",
    "audioConfig": { "audioEncoding": "PCM", "sampleRateHertz": 24000 },
    "autoMode": true, "autoModeStrategy": "SENTENCE_BOUNDARY" }, "contextId": "c1" }
{ "send_text": { "text": "Hello there." }, "contextId": "c1" }
{ "close_context": {}, "contextId": "c1" }
```

- Sound: `{"result":{"contextId":"c1","audioChunk":{"audioContent":"<base64>","usage":{...}},"status":{"code":0}}}`.
- Also `contextCreated`, `flushCompleted`, `contextClosed`. Cancel with `cancel_context`. `flush_context` speaks what is buffered.

## 8. Recommended stacks and arithmetic

Assumptions from the brief: 60 s of speech = 280 Chinese characters or 150 English words = 900 characters of Latin-script output. Ours: 60 s of translated sound, 12 utterances a minute, 325 prompt tokens per translation including the previous lines, 220 translated tokens a minute, 175 recognised tokens a minute.

### 8.1 Mainland China: Alibaba, Beijing

| Stage | Calculation | $ per minute of speech |
|---|---|---|
| `qwen-audio-3.1-asr-flash-streaming` | 60 s x 12.5 = 750 tokens x $0.848/1M + 175 x $0.636/1M | 0.00075 |
| `qwen3.8-flash`, thinking off | 12 x 325 = 3,900 x $0.113/1M + 220 x $0.382/1M | 0.00052 |
| `qwen-audio-3.1-tts-flash`, cloned voice | 900 characters = 158 tokens x $0.212/1M + 60 s x 12.5 = 750 x $1.696/1M | 0.00131 |
| **Total** | | **0.0026** |

12.5 tokens per second is written down for other Qwen-Audio models. For these two it is [inferred] from the documentation's examples. If it is wrong by a factor of two, the stack still costs about half a cent a minute.

With a better voice (`qwen-audio-3.1-tts-plus`): 900 / 10,000 x $0.20 = $0.018, total about **$0.019**.

Why: the only vendor seen with recognition, a small language model and cloned speech in all 13 languages inside mainland China, one protocol, a budget that stops by itself, and the same code abroad. Volcengine is the alternative, but costs ¥138 per cloned voice and its low-latency recogniser covers only Chinese and English.

Weak points: no published delay for the recogniser or the voice, sound starts only after a full sentence, and 30 days of retention that cannot be switched off in mainland China.

### 8.2 Global: Soniox, with the voice replaceable

| Stage | Calculation | $ per minute of speech |
|---|---|---|
| `stt-rt-v6`, recognition + one translation | 500 audio tokens x $2/1M + (270 + 270) text tokens x $4/1M | 0.0032 |
| `tts-rt-v2`, cloned voice | 270 x $4/1M + 500 x $21.50/1M | 0.0118 |
| **Total** | | **0.0150** |

Add up to $0.06 per hour for each stream that stays open in silence. Context is billed as text: 300 tokens = $0.0012 each time it is sent; how often it is counted on a long stream was not found.

Variants with recognition once and a language model per target language ($0.0021 + $0.0005):

| Voice | Total |
|---|---|
| Soniox `tts-rt-v2` | $0.0144 |
| Alibaba `qwen-audio-3.1-tts-flash`, Singapore | **$0.0040** |
| Inworld `inworld-tts-2-flash`, on demand | $0.0161 |

Alibaba Singapore alone: 0.00082 + 0.00069 + 0.00144 = **$0.0029**.

Why Soniox first although it costs five times as much: nothing is stored and nothing is used for training by default, which is what this product promises people. It translates while the person is still speaking and its voice can start in the middle of a sentence. It has regions near Japan and Europe. Its weak points are an average voice score (1183, against 1357 for the best), 332 ms to the first sound, a mediocre English error rate, 20 voices and 3 parallel voice streams until raised.

**Group calls:** use recognition without `translation` and one language-model call per listening language. A Soniox stream translates into one language only, so three languages would otherwise need three billed streams.

A group example, one speaker for one minute, two listening languages, Soniox + small model: 0.0021 + 2 x (0.0005 + 0.0118) = **$0.027**.

### 8.3 Expected delay (an estimate, not a measurement)

| Step | Soniox | Alibaba |
|---|---|---|
| Deciding that the sentence is over | 200-500 ms | 200-800 ms (`max_sentence_silence`) |
| Final text | 80-280 ms [indep.] | not found; 790 ms for the sibling model [indep.] |
| Translation | mostly done during speech | 0.5-1.4 s to the first words |
| First sound | 330 ms [indep.] | not found; 470 ms through a proxy |
| **From end of speech to first sound** | **about 0.7-1.2 s + network** | **about 1.5-3 s + network** |

Starting the translation on the interim text removes most of the translation step in both cases.

## 9. What to do first

1. Build the Alibaba adapter first: one implementation serves Beijing and Singapore. Then Soniox. Keep recognition, translation and voice as three replaceable parts.
2. Measure with synthetic or licensed speech: delay from end of speech to first sound; casual zh, ja, ko, th, vi; nicknames with and without the word list; the likeness of one clone in all 13 languages. The last one decides the voice vendor.
3. Detect speech in the browser and send nothing in silence. Close idle Soniox streams.
4. Set the vendor's monthly limit on day one (Soniox project limit; Alibaba "Stop Service When Budget Reached"), in addition to our own counters. Both react with a delay.
5. Create a voice only after consent that names the vendor, use a random label, delete it when the person withdraws or has been away for some time. With 20 Soniox voices, create for the call and delete afterwards.
6. Do not send users in mainland China, Hong Kong or Russia through OpenAI, Gemini or Claude.

The owner has to provide: an Alibaba Cloud account with Model Studio in Beijing and Singapore, a Soniox account with prepaid balance and access to the EU and JP regions, and later a request for higher Soniox limits.

## 10. Not verified

- Anything by calling a service. All sample messages are from documentation, shortened; the values in them were chosen by us.
- Reaching Soniox or Inworld **from mainland China**. Neither says anything about it. If the gateway for mainland users is in mainland China, only Alibaba, Volcengine and DeepSeek are safe assumptions.
- Whether an international Alibaba account may serve mainland users from Beijing without further identity checks or filings.
- Token rates of the Qwen-Audio 3.1 recogniser and voice, and billing of silence for the recogniser.
- Delay of `qwen-audio-3.1-tts-flash` and `qwen-audio-3.1-asr-flash-streaming` from any place.
- How long Alibaba keeps the reference recording after `delete_voice`.
- Price of `qwen3-tts-vc-realtime`: no longer in the price table; the model appears only in the free-quota list.
- Official DeepL prices, ElevenLabs realtime translation price, the period of Azure's voice storage fee, AssemblyAI's and Palabra's full language lists.
- The rows marked "not checked" above.

## 11. Sources

Alibaba, all under https://www.alibabacloud.com/help/en/model-studio/ :
`model-pricing` [17 Dec 2026], `real-time-speech-recognition-user-guide` [11 Dec 2026], `voice-cloning-user-guide` [10 Dec 2026], `qwen-audio-asr-streaming-client-events`, `qwen-audio-asr-streaming-server-events`, `qwen-asr-realtime-client-events`, `qwen-asr-realtime-server-events`, `qwen-audio-tts-client-events`, `qwen-audio-tts-server-events`, `qwen-audio-tts-websocket-api`, `voice-clone-design-http-api`, `machine-translation`, `qwen-mt-flash`, `improve-asr-accuracy`, `qwen3-8-livetranslate-flash-realtime`, `qwen3-5-livetranslate-flash-realtime` (audio token rule, languages), `livetranslate-realtime-voice-cloning-api`, `rate-limit`, `data-retention-policy`, `privacy-notice`, `budget-management`, `regions`, `new-free-quota`. Chinese price page: https://help.aliyun.com/zh/model-studio/model-pricing

Soniox: https://soniox.com/pricing , https://docs.soniox.com/stt/models , /tts/models , /tts/concepts/voice-cloning , /stt/concepts/context , /stt/rt/limits-and-quotas , /tts/rt/limits-and-quotas , /console/limits , /data-residency , /security-and-privacy , https://soniox.com/policies/terms-of-service [29 June 2026] , https://soniox.com/blog/2025-10-27-free-credits-update-for-soniox-api

Other vendors:
- OpenAI: https://developers.openai.com/api/docs/pricing , /guides/realtime-translation , /guides/custom-voices , /guides/your-data , /supported-countries ; https://developers.openai.com/cookbook/examples/voice_solutions/realtime_translation_guide
- Google: https://ai.google.dev/gemini-api/docs/pricing , https://aistudio.google.com/docs/live-api/live-translate , /docs/available-regions , https://cloud.google.com/speech-to-text/pricing , https://cloud.google.com/text-to-speech/pricing , https://docs.cloud.google.com/text-to-speech/docs/chirp3-instant-custom-voice
- Anthropic: https://platform.claude.com/docs/en/about-claude/pricing , /docs/en/api/supported-regions
- DeepSeek: https://api-docs.deepseek.com/quick_start/pricing , /guides/tts
- Azure: price feed https://prices.azure.com/api/retail/prices (region eastus, product Azure Speech) , https://learn.microsoft.com/en-us/azure/ai-services/speech-service/personal-voice-overview [16 Dec 2026]
- Volcengine / BytePlus: https://docs.volcengine.com/docs/doubao-voice/billing-instructions [23 Nov 2026] , https://docs.byteplus.com/en/docs/byteplusvoice/live-interpretaion-billing , /voicereplicationbilling , /asrbilling , /live-interpretation-2-0-integration-guide
- ElevenLabs: https://elevenlabs.io/pricing/api , https://elevenlabs.io/docs/overview/models , /docs/api-reference/realtime-translation/v-1-translation-realtime , https://elevenlabs.io/terms-of-use
- Cartesia: https://www.cartesia.ai/pricing , https://docs.cartesia.ai/build-with-cartesia/tts-models/latest , /enterprise/zero-data-retention , https://www.cartesia.ai/legal/terms
- Inworld: https://inworld.ai/pricing , https://docs.inworld.ai/tts/tts-models , /tts/capabilities/multilingual , /portal/zero-data-retention , https://inworld.ai/privacy
- Fish: https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits , /models/s3-pro , https://fish.audio/terms/
- MiniMax: https://platform.minimax.io/docs/pricing/overview , /docs/guides/speech-voice-clone
- Deepgram: https://deepgram.com/pricing , https://developers.deepgram.com/docs/models-languages-overview , /docs/the-deepgram-model-improvement-partnership-program
- AssemblyAI: https://www.assemblyai.com/pricing , /docs/data-retention-and-model-training
- Palabra: https://www.palabra.ai/pricing , https://docs.palabra.ai/docs/clone-voice-api

Independent: https://artificialanalysis.ai/speech-to-text/streaming , https://artificialanalysis.ai/text-to-speech/leaderboard , https://benchmarks.coval.ai/tts , https://benchmarks.coval.ai/stt , https://vercel.com/ai-gateway/models , https://openrouter.ai/qwen/qwen-audio-3.1-tts-flash
