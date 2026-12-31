# What clients say to each other

The desktop program and the browser version are two clients of one network, together with every installed version that has not been updated yet. This file says what travels between them and how it may change. Keep it up to date in the same commit as the code.

## Rules for changes

1. **The browser version and the newest desktop program always know the same.** A feature that only one of them has needs a reason that lies in the device (a phone cannot show its screen, a browser has no models), not in the schedule.
2. **Add, don't change.** A new field or a new message must be something older versions can ignore. They drop what they don't know.
3. **An old version must lose nothing it had.** Where it cannot take part in something new, it gets the nearest thing it knows (a group's main conversation, an ordinary invitation), and the others are told.
4. **Ask `knows(ver, feature)`** in `src/shared/compat.ts` when the other side's version matters. No version comparisons anywhere else.
5. **Check everything that arrives**: type, length, range, and whether this person may say it (`src/net/wire.ts`, `src/net/place.ts`).

## How long old versions work

Normally supported are the current minor version and the one before it, with all their patches. With 0.3.1 the owner ended support for 0.2.x early, because nobody used it any more: supported is 0.3.x.

Older versions may stop working when, and only when, a change needs it: the cryptography, the identity, or a design that would otherwise have to be kept twice. Then:

1. Raise `OLDEST` in `src/shared/compat.ts` with a new minor version. Everybody sends it as `min`.
2. Publish the desktop program **before** the browser version that needs it, so that people who are told to update can.
3. `scripts/dist.mjs` writes `OLDEST` into `latest.yml`. Installed programs below it show the update as necessary and cannot hide the notice.
4. A program that meets somebody with a higher `min` than its own version says that it has to be updated and leads to the update. The other side sees that this person has to update.

Versions before 0.3.0 don't know `min`. They show that the other side uses a newer version and that updating helps.

An update never touches the identity, friends, groups, channels, voices, chats, settings or models; the data file is copied before the first start of a new version.

## Order of a release

1. `node scripts/verify.mjs` (below) with the packaged program.
2. Desktop program as a draft release, then published by the owner.
3. Browser version: `node scripts/deploy.mjs <host>`. Open pages go on working and offer to reload.

Compatible changes may be released in any order.

## Tests between versions

`node scripts/verify.mjs` runs every combination that has to work: the new program, browsers, and real programs of earlier versions from `.lab/lab-release` (built from their tags with `node scripts/dist.mjs --lab`).

| | browser | desktop, new | desktop, 0.2.x |
|---|---|---|---|
| browser | `lend`, `cloud`, `channels`, `screen` | `web`, `lend`, `move`, `channels`, `screen` | `web`, `move`, `channels` |
| desktop, new | | `run`, `lore`, `mixed`, `social`, `people` | `people` |

## Where messages travel

| Way | Used for |
|---|---|
| Relays, sealed for one person (NIP-44, kind 25050, tag `p`) | finding each other, friends, direct messages, ringing, connection set-up |
| Relays, sealed for a group (tag `r`, key from the group's secret) | who is there, group messages, channels |
| Mailboxes: our own relays keep kind 1059 for 21 days, or less as its `expiration` says; tag `push` (`msg`, `call`) also sends it to the recipient's browsers as a web push (0.4.1) | an envelope of kind 25050 exactly as it was sent live, sealed again for the recipient and signed with a key used once: the relay sees for whom, not from whom. Only `dm`, `dmok`, `mine`, `sync`, `ho`, `dmx`, `minex` and `stk` count when they come out of a mailbox |
| Data channel `ctl` between two people in a call | everything during a call, as JSON |
| Data channel `bulk` | translated speech as Opus |
| Connections of their own, `files` (0.6.1) | files by their SHA-256, in blocks of 64 KB, at most six under way (two during a call) |
| The server's drop, `POST /api/drop`, pieces of 56 KB, `GET /api/drop/<id>` (0.6.1) | a file for somebody who is offline or cannot be reached directly, sealed with AES-256-GCM; the key travels only inside the message. Kept 14 days, 100 MB each (25 MB before 0.6.3), 5 GB together (`server/drop.ts`) |
| Connections of their own | pictures and sound of a shared screen |
| Our own relays and server only, never between people (0.6.4) | counts for the operator: see below |

Unless noted, messages exist since 0.2.0.

**Counts for the operator** (0.6.4, `server/usage.ts`, `activity.ts`, research 31). Only to a JustChat server's relay (an address ending in `/relay`) and its `/api`, and only while the program may ask home (in a browser always, the desktop program while public servers are on). Never names, words, contacts or who with.
- The relay address carries `?v=<version>`, `&via=link` for an identity made by following a link, and `&uncounted` from a program under test (`--e2e`, `navigator.webdriver`).
- On the same connection, after the `REQ` that names the identity: `["JT", {"call":1}]` once per call with somebody, `["JT", {"dl":"ok"|"fail"|"disk"}]` after fetching models. Older servers ignore `JT`; other relays never get it.
- `POST /api/stat` at the end of a call, from each participant: `call` (`tagHash('stat-call:' + room secret)`, 24 hex), `from`/`to` (ms, with others), `people`, `own` (the developer was there), `langs`, `pairs` (`"en>zh": lines`), `lat` (six buckets of first sound), and counts `min`, `helped`, `cloud`, `local`, `none`, `gpu`, `weak`, `nomodel`, `served`, `lines`, `failed`, `skipped`, `huh`, `fixes`, `text`, `pics`, `files`, `scrOk`, `scrFail`, `lost`, `never`; plus `v`, `web`, `uncounted`. Reports of one room that overlap in time are one call. Without `call` (0.6.3 and earlier) a report is counted as such.
- `POST /api/stat {k:'group', g, n, ln, own, made}` once a day per group by a member who did something in it (`g`: `tagHash('stat-group:' + secret)`); `{k:'friend'}` by whoever accepted a friendship. `POST /api/rate {r, web, v}`.
- Unsent reports wait on the device (30 days, 50 at most).

### Profile, part of several messages

**Languages.** Codes are ISO 639-1 (`src/shared/langs.ts`). Every version drops codes it does not know from `hears`, `learning`, `caps.writes` and `caps.says`, and ignores speech (`piece`, `part`, `tr`...) in them. So a new language is a new function: peers on older versions do nothing for somebody whose only language is new, and never claim to, so newer peers do not leave the work to them. Added in 0.2.1: ru, id, th, vi. Added in 0.6.0: nl, tr, hi, ms; to try: ar, pl, sv, yue (the first three-letter code: readers that cut codes to two letters, such as the gateway before 0.6.0, lose it).

`name`, `hue`, `hears`; since 0.2.1 `av`, `face`, `bio`, `learning`, `dnd`, `ver`; since 0.3.0 `ai` (0–3, what this computer does for others: nothing, messages, whole calls after asking, whole calls) and `min`; since 0.4.1 `rk`, the public half of the recovery code. A friend keeps the first `rk` it sees and never takes another. Since 0.6.29 `from`, as in `info`: the country the person's way of speaking comes from (ISO 3166, one of `REGIONS` in `src/shared/regions.ts` for their first language), shown as the variant of that language ("English (UK)") and as a small flag beside their picture (`src/shared/marks.ts`); sent only when the person has one; earlier versions ignore it, and their people show the language's code or its country.

### Between friends

| `t` | Meaning | Since |
|---|---|---|
| `freq` `fok` `fdel` | request, accepted, removed. `was`, `proof`: a new key for somebody known (0.2.2); `rv`: the move signed with the recovery code (kind 25054, `content` the old key, tag `p` the new one): friends who know that `rk` accept at once and ignore the old key from then on (0.4.1) | |
| `pres` | here; `ask`: say so too; `dv`: from which of their devices (0.4.1): ability and busy are the best of the devices heard in the last 100 s | |
| `dm` `dmok` | message, received. `f`: a file (0.6.1, below); with a file and no words `text` is `📎 <name>`, which earlier versions show. `fb`: written with "Send feedback" (`bug`, `idea`, `note`), and then also `name`, `hue`, `hears`, `ver` of the writer, because it may reach somebody who does not know them yet (0.6.1) | |
| `dmx` | something done with a message of ours (0.6.5): `a: {id, at, to, k, v}`, the kinds and values as in a group (`ga`, below); who did it is the sender. Mailed like a `dm`. Earlier versions ignore it | 0.6.5 |
| `typ` | I am writing to you (`on: 1`), or no longer (`on: 0`); live only, never mailed, at most every 3 s while the text changes; forgotten 6.5 s after the last one or when the message comes. Never what is written | 0.5.2 |
| `ring` `unring` `nope` | call into a room, stopped, declined | |
| `flore` | notes shared with one friend | |
| `pic?` `pic` | pictures by their hash | 0.2.1 |
| `fq` `fh` | may I have the file `h` (`g`: proof of the group it was sent in); yes or no (`ok`). Only a file that was offered to the asker: in a direct message between the two, or in a group they share | 0.6.1 |
| `fc` | connection for files: `k` offer, answer or ice, `by` `t` from the one who takes, `g` from the one who gives. Only somebody who was told yes in the last two minutes may offer | 0.6.1 |
| `fu` `fd` | please put file `h` on the server's drop, we cannot reach each other directly; where it is (`u`, `k`), or nothing | 0.6.1 |
| `dev` | to oneself: this identity is in use here. Until 0.4.0 the device with the newer `since` stays and the other stops. Since 0.4.1 (`v: 2`, `nm`: what kind of device, `call`: in a call since) devices stay side by side; a call is on one device at a time, the one that joined last | 0.2.2 |
| `mine` | to oneself, by mail: a direct message I wrote on another device | 0.4.1 |
| `minex` | to oneself, by mail: something I did on another device with a message to or from `to` (as `dmx`) | 0.6.5 |
| `stk` | to oneself, by mail: my stickers, newest first, `{h, m, s, u?, k?}` as a file; a picture another device may lack waits sealed on the drop (14 days), its key only in this letter; `at`: the newest list wins | 0.6.5 |
| `sync` | to oneself, by mail, in parts: profile with `profileAt`, friends, groups, removals (`gone`, key → time; a removal newer than the addition wins), and the keys of all friends and groups (`fk`, `gk`) so that the other device can tell what it lacks. Only sent once a second device has been heard from | 0.4.1 |
| `trq` `tra` | please translate this message of yours; translation | 0.3.0 |
| `lend?` `lend` | may we use your computer for this call; no | 0.3.0 |
| `group` | invitation; `f`: founder, `was`: replaces this group, sent by its founder (0.3.0) | |

**Files** (0.6.1, `src/net/files.ts`). A file in a message is `{h, n, s, m?, u?, k?}`: SHA-256 of its bytes (hex), name (no folders, no control or direction characters, 120 characters), size (at most 100 MB), type; and when it waits on the server, its id there and the AES-256-GCM key (hex, 12 bytes of nonce before the sealed bytes). The receiver checks the size and the hash of what arrives. Small files (8 MB in direct messages, 1 MB in groups) and files on the server are fetched at once, others when opened. Whoever has a file hands it to those it was offered to; in a group that is every member, so it arrives while its author is away. A file goes on the server when nobody it is for is online at the moment it is sent, when the two cannot reach each other directly (`fu`), or always for feedback. A desktop program that uses no public servers of ours (`publicRelays` off) never uses the drop. Versions before 0.6.1 see a direct message with only the file's name and leave a group message with a file out; the sender is told who uses such a version (`knows(ver, 'files')`).

**Feedback** (0.6.1, `ui/feedback.tsx`). A `dm` with `fb` to the developer, whose key the server names in `config.json` (`feedback`, from `FEEDBACK_PK`) and which every client accepts only if `tagHash('research-owner:' + key)` is the hash it carries (`renderer/research.ts`), so a changed server cannot send reports elsewhere. The sender asks for friendship as usual (`freq`); the developer's program takes a `dm` with `fb` from somebody who is not a friend yet, makes them one and answers `fok`. The words go at once; everything the diagnostics kept follows as files (ZIPs of at most 95 MB, the first with the logs and all text, the others with sound), each on the drop when there is one, uploaded in the background (0.6.3; one ZIP of at most 25 MB before). Diagnostics are the events of a research recording (format 2: `line`, `asr`, `tr`, `voice`, `voice-end`, `voice-file`, `track`, `rx`, `person`, `plan`, `chat`, `talk`, `join`, `leave`, `consent`), the voices as WebM, and the voices this computer synthesised as Ogg Opus per speaker and language, each sentence with its offset (`voice-file.sec`); the form says which kinds, from which calls, and to whom, and the button is the consent. After a call with somebody the person may rate it (one of three) and tell the developer more about that call only. The rating goes to our server as a count of the day (`POST /api/rate {r, web}`, and `v` from 0.6.4), nothing else, and nothing when skipped. The message is mailed like any `dm`, so all of it works while the developer is offline.

**Signing in on another device** (0.4.11, `src/net/handoff.ts`). The device that has the identity makes a key `x` and a password `pw` for this once, writes an identity card with `pw` (the same format as a card file) and mails it in pieces `{t: 'ho', i, n, d}` (12 000 bytes each, base 64) to the public half of `x`, with an `expiration` of 30 minutes. The link is `https://justchat.party/#login/<x>/<pw>` or `justchat://login/<x>/<pw>`; the part after `#` or `login/` never reaches a server. The device that opens it listens as `x`, puts the pieces together, opens the card with `pw` and asks before it changes anything, exactly as with a card file. Like every card since 0.7.2 it carries no voice (see Voice sync). Earlier versions do not know these links: a web link opens the start page, an app link does nothing.

**Keeping an account** (0.6.24, `src/net/keep.ts`, `server/keep.ts`). Off until the person turns it on, browser only. The device writes an identity card (the same format, without chats, with a 1×1 picture) sealed with a random data key of 32 characters, prefixes `JTK1\n` and a line of JSON (`p`: the data key sealed with AES-256-GCM under HKDF-SHA-256 of a passkey's PRF output, only when a passkey holds it), and uploads it: `POST /api/keep` → `{id, w}`; `POST /api/keep/<id>?s=<size>` with `x-keep: w` → `{n}`; `POST /api/keep/<id>/<i>` pieces of 56 KB; `GET /api/keep/<id>`; `POST /api/keep/<id>/del`. A new version replaces the old one only when complete; at most 2 MB; gone after 400 days without a write; only `w`'s hash, the size and the time are kept, nothing in logs but the kind of event. The device writes again at most every five minutes, and only when profile, friends or groups changed (once a month anyway). The card carries `keep` (`id`, `w`, the data key), so a device restored from it goes on writing the same box. The link for one's own mailbox is `https://justchat.party/#keep/<id>/<key>`; a passkey's user handle is the id. Restoring asks exactly as a card file does. `/config.json` says `keep: true`. Earlier versions never ask and ignore `keep` in a card.

**Moving from the browser to the desktop program** (0.6.6). The same letters, for a key and a password both derived from a 16-character code (`fromCode`: SHA-256 of `jt-move-sk:` + code, and `tokenFrom` of `jt-move-pw:` + code); every piece also carries `g`, the call to go on with (`secret`, `name`, `k`, `w`, `group`, `ch`), and they wait 180 minutes. The browser opens the download page as `get.html#latest~<code>`, which saves the installer as `JustChat-Setup-<version>-<code>.exe`. A desktop program that nobody has used yet looks once, at start, for such a file name in the downloads folder (three hours at most) and takes it as the link `justchat://move/<code>`, which also works by itself. It asks as for any sign-in link, then joins the call; the browser leaves it, as any device does when another of the same identity joins later. Earlier desktop programs ignore the code.

### In a group

| `t` | Meaning | Since |
|---|---|---|
| `hello` `bye` | in the main voice room, or any other room on its own key | |
| `ghi` | here; `have`: messages I know; `p`: digest of the records, `f`: founder (0.3.0) | 0.2.1 |
| `gsync` | what somebody was missing; `p`: records (0.3.0); `ga`: acts, when the `ad` of the asker differs (0.6.5) | 0.2.1 |
| `ga` | an act on a message, signed by whoever does it (kind 25062: tags `g` group proof, `ms`, `e` the message, `k` kind, `c` channel; content the value): `r` reaction (one emoji, `''` takes it back), `e` correction (the new words; only from the author), `d` withdrawn (`''`; from the author, or from somebody who manages the group), `p` pinned (`1` or `''`; the author or a manager; between friends either), `v` vote (`0,2`: the chosen options of a poll). Only the newest act of each person and kind counts. `ghi` carries `ad`, a digest of the acts I have; whoever has other ones answers with `gsync.ga`. Earlier versions cannot check kind 25062 and leave it out: they show the message as first written, without reactions and with withdrawn messages still there | 0.6.5 |
| `gm` | message, signed (kind 25051); `c`: channel, part of the signature (0.3.0); `p`: a picture by its hash, part of the signature, the text may then be empty (0.4.7). Earlier versions cannot check such a message and leave it out; the picture itself is asked for with `pic?` (up to 200 KB) from whoever handed the message over or wrote it. `f`: a file, part of the signature as tag `f` with the fields in a fixed order (`fileTag`); earlier versions leave such a message out as well (0.6.1). `x` with `xs` (0.6.5): extras signed apart (kind 25061, `created_at` 0, tags `g` and `e` the message's id, content `x` as JSON in the order `readExtra` gives) — `r` the message it answers, `qt` `{w, t}` something said in a call that it answers, `at` who is mentioned (`all` for everybody), `s` a sticker (an image file), `v` a voice message of so many seconds (an audio file; its words, written by the recorder's own computer when it can recognise them, are the text), `q` a poll `{t, o, m?}` (its text lists the options for versions that do not know polls), `fw` passed on. Earlier versions check the message without them and show its words; a member on such a version who hands it over drops them. Extras that do not check out are dropped and the message stays. Between friends `dm` carries `x` as it is | 0.2.1 |
| `gmeta` | name and picture; ignored in groups with a founder unless sent by somebody who may | 0.2.1 |
| `gp` | signed records (kind 25053): `ch:<id>`, `meta`, `crew`; `hush`: who may neither speak nor write for now (0.3.1). `meta` also names and describes the two channels every group has (`text`, `voice`, 0.3.1) | 0.3.0 |
| `gin` | I am in this voice channel; `s`: and show a screen; `m`: with the microphone off, `a`: and said something in the last minute (0.3.1). Also for the voice room every group has since 0.3.1 | 0.3.0 |
| `gkick` | a signed request (`kick` record) that somebody leaves a voice room; counts only from those who manage the group, for a minute | 0.3.1 |
| `gbye` | I leave this group: take me off the list of members. Only ever about the sender. Sent when somebody leaves a group, and by a newcomer's identity whose device signs in with another account and takes its groups along (net/keep.ts). Earlier versions ignore it and keep the sender as a member who is away, as they do for anybody who left | 0.6.24 |
| `glore` | background notes | |
| `gtyp` | I am writing in channel `c` (`on` as `typ` between friends) | 0.5.2 |

A voice channel is a room whose secret is derived from the group's secret and the channel's id. The voice room every group has is the group itself; its written messages carry the channel `voice` (0.3.1). Every voice channel has its own written conversation. What is said in a voice channel is not part of it: it is shown only to those who are there, during the call.

Held back (`hush`) and asked to leave (`kick`) work because every program holds to them; a changed program could ignore them for itself, but nobody else hears or reads it then.

### Announcements (0.6.14, `server/news.ts`)

`GET /api/news` gives `{items: [{id, at, edited, level, title, text, ver?, link?, until?, only?}]}`, the same for everybody (cached five minutes); nothing is sent about who fetches it. `level`: `note` (a card on the home page), `feature` (introduced once after the program starts; with `ver`, desktops before that version show its title in the update hint instead), `alert` (a strip at the top). `title` and `text` by language; a program shows its own, else translates one that is there. `only`: `desktop` or `web`. Programs remember `id:edited` of what was read or closed, so a changed announcement shows again. Desktops fetch it only when they use our server at all. Written on `/admin` (`news`, `unnews`). Programs before 0.6.14 never ask.

### Pictures explained (0.6.7, `server/cloud/picture.ts`)

`POST /api/picture` with `{ev, img?, ctx?, p?}`. `ev` is signed by the identity: kind 25058, at most ten minutes old, used once, tags `h` (the picture's hash: the 32 hex digits of a group's picture, or a file's SHA-256), `l` (the language of the answer), `x` (SHA-256 of `img` + JSON of `ctx` + `p`, so neither can be swapped), `n` (a nonce). `ctx`: up to six earlier messages `{w, t}` with letters instead of names, `p` the letter of whoever sent the picture. The answer is `{ok: true, seen: {text: [{o, t}], what, joke, origin, use}, lang, here?, kept}` or `{ok: false, e}`; `e` is `need-image` when the server does not know the picture (then the client sends it, at most 1280 pixels, as JPEG or as the group's WebP), `person-day`, `day-limit`, `month-limit`, `off`, `failed`, `bad`. A known picture is answered in the language it was first explained in; the client translates it. `/config.json` says `pic: true` when the service runs. Clients before 0.6.7 never ask.

**A picture that looked private (0.6.27).** `web: true` in the request, signed by appending `\nweb` to what `x` hashes, says the person calls the picture public and agrees that it goes to Google Lens. It is then searched; it counts as public, is explained and kept, only when the matching pages and the picture check agree; otherwise the answer stays private with `seen.web = "none"` and nothing is kept. `seen.maybe`: it looked private but showed signs of public media. Earlier programs send no `web` and sign as before.

**"什么意思？" (0.6.13).** The same route explains messages: `{ev, text, tr?, sl?, ctx?, p?, known?}`, with `x` = SHA-256 of `text` + `\n` + `tr` + `\n` + JSON of `ctx` + `p`, and `h` the SHA-256 of `text`. `tr`: the translation the reader saw; `sl`: the language it was written in; `known`: up to eight `{w, g}` from the public lexicon. Nothing of a message is kept. Requests from 0.6.13 carry `v: 3` and may carry `redo: true` (the last explanation was wrong: a picture's kept explanation and its identity are dropped and made again). Answers add `seen.kind` (`text`), `seen.points` `[{t, n}]`, `seen.tone`, `seen.missed`, and for pictures `seen.unknown` (the visual search found nothing it could confirm), `seen.unavailable` (`month`, `person`, `none`, `failed`: it could not search), `seen.private`, and `lens` `{left, of}`, the community's Google Lens searches left this month. A picture's `title` comes only from visual evidence. Without `v: 3` the reason why nothing is named is written into `seen.what`, for programs before 0.6.13. Since 0.6.18 requests carry `v: 4`, and a named picture's answer is `what` (what this picture is, at its most specific level) plus `seen.notes` `[{h, t}]` (headed notes); below `v: 4` the notes are folded into `seen.origin`.

### In a call

| `t` | Meaning | Since |
|---|---|---|
| `info` | profile, abilities (`caps`), sharing of the voice; `own`: tell me what you understood of me, `mt`: send me how you translated my words (`mtr`, 0.6.28; only while the person switched it on), `words`: what I often say, only sent when somebody else's computer listens for me, `helper`: only translates (0.3.0); `from`: the country the person's way of speaking comes from, ISO 3166 (0.4.3; also in profile cards since 0.6.29); `rec`: keeps a transcript of this call, shown to everybody (0.4.8, ignored before); `ra`: records this call for research, voices included, shown to everybody (0.4.8); `nr`: please don't record me, neither my voice nor what reached me (0.4.8; what reached me since 0.4.10); `gv`: the generic voice I chose (`shared/voices.ts`), used for me where there is no voice of mine (0.4.12, ignored before); `dg`: keeps recent diagnostics of this call on this computer (0.6.1, ignored before); `dk`: you may keep my voice and words in yours, until I send `nr` (0.6.2: sent unless the person switched it off; earlier versions never send it, and their voices are not kept). `st`: and they may also be used to improve JustChat, research, evaluation and training, when somebody sends such a call as feedback (0.6.3, off unless the person switches it on; diagnostics write it down per person, `person` and `consent` events). Diagnostics keep the voice of somebody only with `dk`; `nr` from somebody stops that and removes what was kept of them in this call, voice and lines, and while they are there neither this computer's microphone nor what is played here is kept (0.6.1/0.6.2); `gn`: the name of the group whose default voice channel this room is, so that somebody who came by a link that only names the room can join the group (0.4.10, ignored before). In `caps` since 0.4.8: `stay` (helpers keep their work, see plan.ts), `zone` (`cn` or `x`, from the time zone), `since` (when it came into the call); while one member lacks `stay`, everybody uses the 0.4.0 rule | |
| `voice` | description of a voice, or its withdrawal | |
| `cvoice` | permission to use a voice stored with a paid service | 0.3.0 |
| `talk` `part` `tent` `piece` `void` | speech being recognised; `f0` in `piece`: how high the speaker usually speaks, in semitones, only when their voice may be used: chooses a generic voice of about that height (0.4.12, ignored before) | |
| `draft` | replaceable caption `{s,u,q,sl,lang,src,text}` from the assigned computer to an existing listener, only for a matching live `part`. No voice, completion or acknowledgement. Older clients ignore it; `piece` and `tr` are unchanged. | 0.6.40 |
| `live` | low latency (experimental): `{ask:1}` from a listener who wants a cloud service (Google Gemini Live Translate, with the listener's own key) to translate the speaker's voice for them; `{ok:1}` or `{ok:0}` is the speaker's answer, given by the speaker in person and kept for the call. Without `ok:1` nothing of the speaker's voice leaves the listener's computer; older clients never answer, so they are never sent. The listener's own computer then stops voicing that speaker for itself and ignores clips helpers send for them. | 0.7.3 |
| `streamVoice` on the participant card | Optional `1`: the listener accepts early translated audio. For each speaker and target language the assigned local computer may begin an ordinary audio clip before `piece` and end it after the continuation. Opt-in is per listener, including in group calls and on a lending computer. New arrivals and listeners who did not receive the beginning need the full line. Only `tr` carries the final text. Absence or `0` requests normal final audio. No new audio format. | 0.7.0 |
| `simul` on the participant card | Optional `1` (0.7.8): this listener hears some speakers through simultaneous interpretation on their own computer ("low latency on this computer", experimental). A speaker whose call has such a listener sends `part` about every 0.3 s instead of every 0.45 s; nothing else changes, no new message or audio format. Older clients ignore it and send `part` at their usual rate. | 0.7.8 |
| `tr` `redo` | translation for somebody; please take over a sentence | |
| `heard` | to the speaker: this is what was understood | 0.3.0 |
| `mtr` | to a speaker who sent `mt`: how their sentence `u`/`q` (after `n` corrections) came out in `lang`, `text`. Sent by whichever computer made that translation (the listener for itself, a helper); nothing to anybody who did not ask. Display only: the speaker's computer translates a language nobody sent within 6 s itself, where it can (not with a paid service). Earlier versions neither ask nor send | 0.6.28 |
| `fix` `huh` | corrected; not understood | |
| `rx` | to somebody who records the call for research (`ra`), and since 0.6.3 to everybody who keeps its diagnostics (`dg`), unless I sent `nr` or switched off `dk`: a line as it reached me, with its translation and how long the text and the voice took after the line was final. Only the recorder keeps it | 0.4.10 |
| `mute` `chat` `lore` | `chat` from somebody outside the group or the friendship the call belongs to (a guest who came by a link, who has no key to sign a group message) is shown in the call and kept nowhere else (0.5.2; earlier desktops in such a call received it but did not show it). A guest shows the picture of a group message in `chat` (`m.p`) when the sender wrote it, and asks the sender for it (0.5.3) | |
| `typ` | I am writing in this call (`on` as `typ` between friends) | 0.5.2 |
| `shr` | I show something, or no longer | 0.3.0 |
| `swant` | I want to see it at this size, or not at the moment, or no longer; `pre`: connect now without pictures or sound, so that watching starts at once (0.4.7, ignored before) | 0.3.0 |
| `ssdp` `sice` | connection for it; `n`: which attempt, so that answers and addresses of an earlier one are dropped; the sharer makes a new one when it does not come up within seconds (0.4.8, absent before and then accepted as before) | 0.3.0 |
| `r` on an `ssdp` offer, and on the call connection's own `sdp` offer and `again` (signalling, not this channel) | relay addresses are in this attempt, or I added them: add yours too. Connections start without relays and add them only when the direct way does not come up (`src/net/ice.ts`); earlier versions ignore `r` and ask for relays from the start, as before | 0.6.25 |

**Who does the work** (`src/net/plan.ts`) is decided by every program alone, from the same `caps` of everybody present; there is no negotiation, so all of them must use the same rule. Since 0.4.0 `caps.spread` says that a program shares the work between several helpers by speaker, and `caps.busy` that its owner wants other computers to go first. The new rule applies only while every member announces `spread`; as long as one 0.3.x program is present, everybody uses the old one (the strongest helper does everything), and `busy` is ignored.

## Voice sync (0.6.34, optional)

A server with `VOICE_SYNC=on` and a data directory advertises `voiceSync` in config.json. Only enable on a trusted HTTPS origin. The application checks account status on startup and when opening Privacy. For the desktop client the public-service switch applies. An explicit first switch-on authorizes one encrypted v2 profile for this account. No recordings, utterance candidates, learning history or recognition templates. A new recording can replace an active copy. Reading, learning in a call and importing an old card never authorize an upload. A device with its own unrelated profile keeps it. Calls in progress keep their current voice. Sharing with participants remains a separate permission.

`POST /api/voice-sync` uses JSON in the body. Never log bodies. The account key derives separate origin-scoped access and encryption keys via HKDF-SHA256. A bearer capability identifies one slot. Only its hash persists. A client seals the profile with NIP-44 before upload. Anyone with the account secret can recover it. The server sees access times and can associate requests for one slot.

- `read` returns a random revision, enabled state, presence and, only while enabled, the ciphertext.
- `enable` creates a copy or resumes the paused copy. `pause` retains the ciphertext. `replace` requires an enabled slot.
- `erase` removes the ciphertext and disables the slot. A non-secret revision barrier and hashed slot identifier remain to reject old writes. Each mutation needs the exact current revision. Never silently retry a rejected write with a fresh revision.
- Keep the dedicated database below `data/voice-sync/` outside server backups. Do not restore this directory from snapshots. Erasure does not clear local profiles on other devices or third-party services.

Updated clients strip voice and learned data from automatic account backups in both directions. Once a clean upload completes, the server rejects older writers for that box. Updated writers mark both setup and every piece with `clean=1`. Older clients may still read that box, but need an update to refresh it. The server cannot inspect old encrypted backups. Until rewritten or expired they may contain legacy data.

**Cards carry no voice** (0.7.2, `src/shared/card.ts`). Identity cards, sign-in links and kept accounts carry the identity, profile, friends, groups, settings that belong to the person and, when chosen, chats; never `voice` and never `learned` (what was learned in calls may hold other people's voices). A voice moves between devices only through voice sync. Opening a card made before 0.7.2 drops the voice fields it holds; everything else in it still counts. Merging the same identity keeps the voice already on the device. Earlier versions open the new cards and find no voice in them.

**Deleting one's voice** (0.7.2). It removes `voice` and `learned` here, switches learning in calls off (the person can switch it on again), erases the synced copy when one is stored (at once, or after the next successful `read` when the server could not be asked) and stores `voiceGone`, the time of the deletion. `voiceGone` belongs to the person and travels in cards; merging keeps the later one. The sealed sync box carries `at`, when it was stored, beside `v`, `id` and `spk` (earlier versions ignore it). A device with `voiceGone` restores a synced copy only if its `at` is later; a copy without `at` counts as older. A voice recorded or learned afterwards works as before.

Operators must review applicable consent rules, notices, minors and cross-border transfers before enabling sync. Only offer it where permitted. Exclude the slot directory from disk snapshots too. Historical account boxes cannot be edited by the server. Restoring an old account box in an updated client discards its voice fields.

### 0.6.35 · Community cloud fallback

Participants advertise optional caps.localFirst. A browser using paid capacity also sets caps.fallback. Where all participants understand localFirst, first assign each affected direction with paid capacity removed. Accept a computer that can translate to captions even if it cannot speak the language. Otherwise apply the usual assignment and microphone consent rules. Mixed calls retain the previous assignment order. A browser can stop uploading its microphone independently of receiving translations. The explicit desktop engine replacement remains a separate choice. No new message type or account data.
