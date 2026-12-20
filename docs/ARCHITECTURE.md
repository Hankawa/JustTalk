# Architecture

[中文](zh/ARCHITECTURE.md)

## How a sentence travels

```
speaker's computer                                          listener's computer
microphone ─┬─ WebRTC audio (Opus, encrypted, direct) ────→ original voice (quiet under the translation, or alone)
            └─ speech detection → recognition → clauses ─text→ translation → speech in the speaker's voice → headphones
                    ↑ names, words, background                    ↑ names, words, background
```

Everybody translates into their own language, so the listening language is a personal setting and not a property of the room.

## Processes

| | |
|---|---|
| `src/main` | window, storage, notification area, updates, starting and stopping the engine |
| `src/renderer` | interface, audio mixing, WebRTC, signalling |
| `src/engine` | a utility process that owns the model servers and offers hear, translate, speak |
| model servers | `llama-server` twice (recognition, translation), `tts-server` (speech), `audiocpp_server` (extra voices, only while needed) |
| `src/net` | protocol and rules; no Electron, mostly pure logic with unit tests |
| `src/shared` | languages, names, catalogue of models |

Audio goes from the window to the engine over a MessagePort. Model servers listen on 127.0.0.1 only; the llama.cpp and speech servers require a random token. The engine restarts after a crash without ending the call.

## The browser version

The same window runs in a browser. `src/web/bridge.ts` replaces Electron (IndexedDB instead of a file, links, downloads) and `src/web/engine.ts` replaces the engine process behind the same calls; calls, groups, identity and interface are not written twice. `server/` hands out the page, forwards the encrypted signalling like any other relay, and issues short-lived TURN access. Running it: [WEB.md](WEB.md).

A browser has no models, so somebody else does the work. From the outside it looks the same whoever does it, because every source states its abilities in the same form (`Caps`) and the rules in `src/net/plan.ts` do the rest:

1. a computer in the call; versions from 0.2.0 do this without knowing about browsers
2. a friend's computer whose owner is not in the call. It is asked over the encrypted channel, joins visibly as a helper and leaves with the last person (`src/renderer/lend.ts`)
3. a hosted service, for people who agreed to it and only while neither of the others can do it (`server/cloud`)

Whoever listens for a person without a recogniser sends them what was understood (`heard`), so they see and can correct their own words, and their voice can be learned. Messages that the receiver cannot translate are translated by their author's computer on request (`trq`, `tra`).

**The hosted service is off by default and never an open bill.** Keys stay on the server. People sign in with the key of their identity; there are no accounts. Every call has to pass `server/cloud/purse.ts` first: an invitation code with an amount, a limit per person and day, limits per day and month for everybody, and a switch. The service only ever hears the person who agreed (`mayHear`), never other people in the call. Providers are behind three small interfaces; a model without a known price is not used.

## Channels

A group may have up to 30 channels. Each is a small signed record (`src/net/place.ts`); members pass records on like messages, and the newest valid one wins. There is no server that could say who is in charge, so it has to follow from the group itself: the secret of a new group is derived from its founder's public key, which makes the founder provable to everybody who has the secret. The founder names administrators; only their records count, unless the group is open to changes by everybody. Groups made before 0.3.0 have no founder, everybody may change them.

Removing somebody cannot take away what they know. So the group gets a new key, the others receive it automatically from the founder, and the old one is abandoned.

Channels are written or voice channels, and channels of one kind behave alike. Every group has one of each that cannot be deleted (`''` and `voice`). A voice channel has its own written conversation as well: what is typed is signed and kept like any message, what is said shows only during the call and is neither kept nor sent to anybody who isn't there. Both appear in one timeline and look different.

Whatever can be done with a group, a channel, a person, a message or a shared screen is found at the thing: a click, a right click, a long press, or the visible more button. The menu of a person separates what counts only for me (mute, volumes, block; kept on this computer) from managing the group (holding back with a `hush` record, a signed `kick` out of a voice room), which everybody's program carries out.

A voice channel is a room whose secret is derived from the group's secret and the channel's id. It exists without anybody creating or keeping it. Being alone or silent costs nothing: no recogniser runs while nobody is there to hear, muted microphones send no packets.

## Shared screens

Pictures go directly from one person to another over a connection of their own (`src/net/screens.ts`), so that they can never hold up voices. Nothing is encoded for nobody: each viewer says how large the picture is on their screen and gets that size; whoever hides the window gets nothing until it is visible again. The encoder of the graphics card is used where there is one.

On the desktop the pictures come from a small program of our own (`native/capture`, handed over by `src/capture/host.ts`), because Chromium manages only 10 to 15 a second. It runs while something is shown, and makes pictures only while somebody watches. If it cannot start, Chromium takes over.

Sound is taken from one program (`applicationLoopback`) or from the whole computer except JustChat, so nobody hears themselves. Shared sound, original voices and translated voices have separate volumes, and the first is lowered while a translation is spoken. Measurements: [research/10-screens.md](research/10-screens.md).

## Decisions

**Recognition happens at the speaker, translation and speech at the listener.** The speaker's microphone is the cleanest signal and each computer recognises one person. Only text travels in addition to the voice. Whoever benefits pays for the translation.

**Computers that can't keep up are helped.** Everybody applies the same rules (`src/net/plan.ts`) to the same facts, so nobody negotiates: the listener, then the speaker, then the strongest other participant, then captions only. Each computer states which languages it can write and speak (`Caps.writes`, `Caps.says`), because not everybody has the same models. A computer that says nothing is an earlier version and is only given the first nine languages. A listener remembers who owes them a sentence and turns to the next one if that person leaves or nothing arrives within nine seconds.

**Speed is judged by real sentences.** Three sentences in a row slower than speech, and a computer stops speaking for itself and others; it tries again later. A test at installation time says little about an evening with a game running.

**Translate while people speak.** Recognition runs about every 450 ms on everything said so far, with the confirmed text as a prefix. A clause is committed when two results agree, it ends in punctuation and the speaker has gone on. Japanese and Korean wait for the end of the sentence.

**Results that exist are checked, not made again.** The last recognition of a sentence usually says the same as the one before. The earlier text is handed to our build of llama-server as a guess and verified in one step (`draft_text`, `native/patch-llama.mjs`). Beside a game, translations start from what has been said so far in the same way.

**The length of a pause depends on the words before it.** The translation model, which is loaded anyway, gives the probability that a sentence can end here. Finished sentences wait 0.24 s, obviously unfinished ones 0.8 s. Silence counts from the moment the sound stops, judged by loudness, because the voice detector notices it 0.2 to 1 s later.

**Weights stay in plain graphics memory.** Memory that the processor can reach as well is the first to be moved out when a game needs space, and then everything takes ten times as long. Measurements: [research/4-latency.md](research/4-latency.md).

**Spoken translations never pile up.** Silence is trimmed, speech is sped up to 1.35× at most, and beyond 14 s of backlog older lines stay captions.

**A voice is 1024 numbers.** They come from a short recording that is then discarded, and follow the mood of the current sentence. The second voice model wants a recording instead; it gets a sentence synthesised by the first one, so nobody records again and no real recording travels.

**A voice improves while its owner talks** (`src/shared/voicebank.ts`). The description that is made for every sentence anyway is averaged if the sentence is long and clear enough and sounds like the owner. Learning happens on the owner's computer. A voice that was only learned is given to nobody before the owner has said who may use it. Measurements: [research/5-voice.md](research/5-voice.md).

**An identity moves as a picture** (`src/shared/card.ts`). The identity card is a PNG with an encrypted chunk (scrypt, AES-256-GCM); the name card only holds the public friend code. An identity is active on one computer at a time: the one that was started last says so in a signed message to itself and the others stop. After a leak the owner changes to a new key, signed by the old one, and friends are asked to confirm it, because a thief could do the same. Design and risks: [research/7-identity.md](research/7-identity.md).

**People find each other over Nostr relays.** One common relay is enough. Messages are signed and encrypted end to end (NIP-44, kind 25050), including the WebRTC fingerprints. Group messages are signed by their author (kind 25051), so any member who was there can hand them to somebody who was away without being able to change them.

**Context comes from what people write anyway.** The description of a channel, or else the name of the channel and the description of the group, tells the translator what a short message is about; short text messages also bring the two before them. Only the nearest level is used, because several at once translated worse. A wrong description does no harm, so there is no switch. Measurements: [research/11-context.md](research/11-context.md).

**Versions agree without negotiating.** Everybody states their version and the oldest one they understand; both sides apply `fit()` from `src/shared/compat.ts`. See [PROTOCOL.md](PROTOCOL.md).

**Pictures travel between friends.** A picture is cropped, re-encoded (which removes hidden data such as places) to at most 18 KB and named by its hash. Profiles carry only the hash; whoever lacks the picture asks the person, or a group member, for it and keeps it.

**Files go directly** (`src/net/files.ts`, 0.6.1). A message carries a file's hash, name and size; the bytes go from computer to computer over a connection of their own, in blocks, at most six under way, because more than about half a megabyte in flight collapses a data channel on links of 30 ms and more. Only when nobody it is for is online, or two computers cannot reach each other, does a file wait on our server, sealed with a key that only the message carries. Without our server files still go directly.

**Diagnostics keep themselves** (`src/renderer/diag.ts`, 0.6.1), so that a problem can be reported without making it happen again: the logs and everything a research recording keeps, from one stream of events written to both (0.6.3): recognition with its times, every translation made here for anybody, the synthesised voices, what reached each listener, and the voices of the call, each person's own as far as they allow it (on unless they switch it off; everybody is told once). Use for research and training is a separate choice of each person (`st`), off unless they switch it on. Whoever finds a problem can report it alone, without asking the others to send theirs. Somebody who says no (`nr`) is not kept, and what was kept of them in that call goes. It stays on the computer and goes only with feedback, with "Attach diagnostics" ticked; the line above the button says what goes, from which calls, to whom. Feedback is a direct message to the developer, who becomes a friend, so the conversation goes on there (`ui/feedback.tsx`); after a call it can be about that call alone, next to a rating of one of three, which our server counts per day and nothing more (`ui/rate.tsx`).

**Models come from several places at once.** Every 8 MB piece has a hash in `src/shared/pieces.ts`. The downloader uses Hugging Face and ModelScope together, prefers whichever is faster, and drops a source that delivers wrong data. Friends are one more source, asked only when the public ones are slow (`src/net/share.ts`). Measurements: [research/3-sharing.md](research/3-sharing.md).

**Updates come from GitHub releases** and are downloaded and installed only when asked for, never during a call. Models, chats and settings live in the user's data folder and are not part of an update. Before the first start of a new version the data file is copied to `backups/`.

## Data

| | |
|---|---|
| recording for one's voice | discarded after use, never written to disk |
| voice description, what it was learned from, identity key | on this computer, encrypted with the Windows account |
| identity card | a file the user saves, encrypted with their password |
| voice description of others | in memory, deleted after the call |
| last ~100 s of speech in a call | in memory, for replay; can be switched off |
| chats, friends, notes | on this computer, not encrypted |
| files sent and received | on this computer (`files/`) while a message mentions them, at most 3 GB, the oldest first (a browser 600 MB); on our server only sealed, for 14 days, when nobody it was for was online |
| diagnostics | on this computer (`diag/`, `logs/`): events of calls 7 days, the voices of those who allow it 3 days, at most 1 GB (a browser 100 MB); can be switched off and deleted; sent only with feedback that has "Attach diagnostics" ticked |
| background of groups and rooms | synchronised between members, encrypted in transit |
| notes about a friend | on this computer unless shared |
| browser version | the same, in the browser's storage |
| a kept account, only after turning it on (0.6.24) | an identity card without chats, sealed with a key the person holds (a passkey, or a link in their own mailbox); our server has the ciphertext, a random id, its size and when it was written |
| hosted service, only after agreeing | one's own speech and the text of the call go to the named provider; the server keeps sums of money, public keys and invitation codes, no contents |
| a voice stored with a provider | a recording, after separate consent; deleted on request or after 60 days without use |

Everything from the network is checked for type, length and range, and stripped of control and bidirectional characters. The window is sandboxed, isolated and has a strict content security policy.

## Known risks

- The browser version is as trustworthy as its server: it delivers the program anew each time. The desktop program does not have this weakness.
- A browser keeps the identity key unencrypted in its own storage, and may delete it. The interface asks people to save an identity card.

- Direct connections show participants each other's IP address. Use a TURN relay and **Always use the relay** to avoid that.
- A modified client could keep a voice description it received. **Only this computer** avoids sharing it.
- Relays see public keys, times and IP addresses, but no contents.
- Whoever has an identity card and its password can act as that person until friends have confirmed a new identity, and can still enter the old groups.
- Anybody with an invite link can join. There is no way to remove somebody; create a new room instead.
- The server for the extra voices accepts requests from any program on the same computer.
- Installers are not code-signed. The updater checks the SHA-512 published in the release, which protects against damage but not against a taken-over GitHub account.

## Room for later

A phone app can use `src/net`, `src/shared` and the window as they are. Models that run in real time on a phone are missing.
