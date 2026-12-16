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

**An identity moves as a picture** (`src/main/card.ts`). The identity card is a PNG with an encrypted chunk (scrypt, AES-256-GCM); the name card only holds the public friend code. An identity is active on one computer at a time: the one that was started last says so in a signed message to itself and the others stop. After a leak the owner changes to a new key, signed by the old one, and friends are asked to confirm it, because a thief could do the same. Design and risks: [research/7-identity.md](research/7-identity.md).

**People find each other over Nostr relays.** One common relay is enough. Messages are signed and encrypted end to end (NIP-44, kind 25050), including the WebRTC fingerprints. Group messages are signed by their author (kind 25051), so any member who was there can hand them to somebody who was away without being able to change them.

**Pictures travel between friends.** A picture is cropped, re-encoded (which removes hidden data such as places) to at most 18 KB and named by its hash. Profiles carry only the hash; whoever lacks the picture asks the person, or a group member, for it and keeps it.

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
| background of groups and rooms | synchronised between members, encrypted in transit |
| notes about a friend | on this computer unless shared |

Everything from the network is checked for type, length and range, and stripped of control and bidirectional characters. The window is sandboxed, isolated and has a strict content security policy.

## Known risks

- Direct connections show participants each other's IP address. Use a TURN relay and **Always use the relay** to avoid that.
- A modified client could keep a voice description it received. **Only this computer** avoids sharing it.
- Relays see public keys, times and IP addresses, but no contents.
- Whoever has an identity card and its password can act as that person until friends have confirmed a new identity, and can still enter the old groups.
- Anybody with an invite link can join. There is no way to remove somebody; create a new room instead.
- The server for the extra voices accepts requests from any program on the same computer.
- Installers are not code-signed. The updater checks the SHA-512 published in the release, which protects against damage but not against a taken-over GitHub account.

## Room for later

A remote API can take part as a helper that is not a participant: it states its languages like any other computer, and the rules stay the same. It must be off by default and say where speech is sent. `src/net` and `src/shared` do not depend on Electron, which keeps a phone app possible.
