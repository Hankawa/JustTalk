# Round 6: the browser version (December 2026)

Question: can somebody take part with nothing but a link, without a second product, without a forced account and without an open bill?

Everything here was measured on one computer (RTX 5080, Windows 11) with real browsers: Edge 159 and Firefox 162, phones and tablets as emulated by Playwright. Networks, real phones and real providers add to every number. Prices and protocols of the providers: [8-providers.md](8-providers.md).

## What was reused

The window of the desktop program was already a web page. The browser version runs the same files; only two layers are different: `src/web/bridge.ts` stands in for Electron (storage, links, files), `src/web/engine.ts` for the model servers. Both sides answer the same calls, so calls, groups, identity and interface are one implementation.

| | size |
|---|---|
| code and styles | 1034 KB, about 290 KB compressed |
| speech detector | 644 KB |
| models | none |

**Speech detection without a runtime.** Silero's network is small enough to be written out in 250 lines (`src/shared/vad.ts`) that read the same model file. Compared with the native library window by window: 30,491 of 30,491 decisions identical, 0.37 ms per 32 ms window on one core.

## Who does the work

| Source | How | Costs |
|---|---|---|
| somebody in the call with a desktop | the rules of 0.1.0 (`net/plan.ts`): a participant without abilities is listened to and translated for | nothing |
| a friend's computer, the friend not in the call | asks over the encrypted channel; the computer joins visibly as a helper (`renderer/lend.ts`) | nothing |
| the author of a message | translates what they wrote, on request | nothing |
| paid service | only for people who agreed, only while nobody above can do it | see below |

The first row needed no change on the other side: **the unmodified 0.2.2, 0.2.1 and 0.2.0 programs work with browsers.**

A paid service never hears anybody but the person who agreed to it (`mayHear` in `plan.ts`), never counts as "somebody who can do it" for others, and is switched off ten seconds after a computer takes over.

## Delay

From the end of the sound to the first translated sound at the listener; 24 real short sentences of conversation, packaged programs.

| | median | slowest tenth |
|---|---|---|
| desktop → desktop, both 0.2.2 (round 4) | 327 ms | 814 ms |
| desktop → browser | 321 ms | 849 ms |
| browser → desktop | 423 ms | 918 ms |
| browser → browser, a desktop translates | 424 ms | 919 ms |

Being listened to from afar costs about 0.1 s: the sound has to travel before it can be recognised.

Paid path. No provider could be called, because there are no keys. Stand-ins that follow the published protocols were put in front of the local engine (`test/mock/vendors.ts`):

| | median | slowest tenth |
|---|---|---|
| our side and the local engine | 0.50–0.53 s | 0.69–0.71 s |
| with the delays published for Soniox (180 + 500 + 330 ms) | **1.1 s** | 1.5 s |
| with the delays published for Alibaba's closest models (790 + 500 + 470 ms) | **1.7 s** | 2.3 s |

The last two rows are an **expectation, not a measurement**. They say what is left when our part is as fast as it can be. What helps: the browser decides where the sentence ends, and translation starts on the interim text.

## Cost

`bench/cost.ts`: 73 minutes of real two-person conversation (47 % speech, 4 sentences a minute), the prompts and the accounting of the gateway, list prices of 2026-12-17.

| | Alibaba Beijing | Alibaba Singapore | Soniox + small model |
|---|---|---|---|
| one minute of speech into one language | $0.0030 | $0.0034 | $0.0161 |
| two browsers, 10 minutes | $0.014 | $0.016 | $0.075 |
| two browsers, 2 hours | $0.17 | $0.19 | $0.90 |
| four people, four languages, 1 hour | $0.22 | $0.26 | $1.40 |
| eight people, three languages, 2 hours | $0.80 | $0.92 | $5.21 |
| any of these with one desktop that can translate | 0 | 0 | 0 |

- Speaking is 46–82 % of the bill, hearing 15–33 %, translating the rest. Captions only would cost about a fifth with Soniox and half with Alibaba.
- Silence is not sent. In the end-to-end test 1.1–1.3 seconds were sent per second of speech, in a call where 60 % was silence.
- The same sentence for two listeners of one language is translated and spoken once (`server/cloud/shared.ts`), if their notes and names are the same. This is not in the table.
- The tokens per second of sound for Alibaba are inferred from examples in its documentation. Check them against the first real bill.

## Voices

| | |
|---|---|
| learned in a browser while a friend's desktop listens, 14 sentences | likeness to the speaker 0.85, to somebody else 0.48 |
| who receives it | nobody before the owner has said so, as on the desktop |

The numbers of round 5 for the desktop are 0.92 and 0.50 with more sentences; sound that has been through Opus describes the person a little less well.

The description (1024 numbers) works with every JustTalk computer and with no provider: they want a recording. A voice at a provider is therefore a second, separate permission that names the company. Others use it through a random token and never learn what it stands for. How alike it sounds **has not been tested**: no keys.

## What was tried and not used

| | why not |
|---|---|
| Translation and recognition built into browsers | not available in Edge on this computer for any pair tried, different in every browser, no names or context; the hosted variant of recognition sends speech to the maker of the browser |
| ONNX Runtime for the speech detector | more than ten times the size of the detector itself |
| One identity active in two places | needs synchronisation and a place for it; the rule "used in one place at a time" works between browser and desktop without change |
| All-in-one speech translation services | 5 to 20 times the price, one bill per listener language, no names or background |
| A common pool of free minutes for everybody | an open bill; codes with a limit instead |

## Mistakes found on the way

- **A race that 0.2.2 has too.** While a computer opened a stream for one person, it went on with an old list of who can do what, and could cancel the stream of another person it had just begun. One of four hand-overs between service and desktop was silent. Now four of four.
- Closing the server while a sentence was running lost that sentence from the books. Work in progress is now stopped and paid for first.
- Rows in the settings were squeezed into each other in languages with long texts, on the desktop as well.
- Anybody in a call could have sent "this is what you said", together with a description of a voice, and so taught a browser a wrong voice. Descriptions are only learned from friends.

## Not tested

- Real phones, above all iPhones: WebKit for Windows has neither WebRTC nor Web Audio, so only interface, storage, messages and cards could be checked there. Safari before version 26 cannot decode the translated voice and shows captions.
- Calls between different networks. Without a TURN relay some mobile networks will not connect.
- Anything about the quality of real providers.
