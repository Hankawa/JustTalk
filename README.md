<div align="center">

<img src="resources/logo.svg" width="96" alt="">

# JustChat

Voice chat for friends who don't share a language.<br>
Everyone speaks their own and hears the others in theirs, in the speaker's own voice.

**English** · [简体中文](README.zh.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

**[Try it in your browser](https://justchat.party)** · **[Download for Windows](https://justchat.party/download/)**

No account, nothing to install to join: open an invitation link, press Join, and you're in the conversation.

</div>

![A call between four people who speak English, Korean, Japanese and Chinese](docs/images/call.webp)

JustChat is a voice and text chat app for Windows and the browser: friends, groups, rooms, direct messages. Speech recognition, translation and voices run on the participants' own computers. There is no sign-up: your account is a key that stays on your own devices. The Windows program works without any server of ours; the browser version at [justchat.party](https://justchat.party) gets its page and help with connecting from there.

## How it works

Each person speaks their own language. A computer with JustChat installed listens, translates and speaks the translation to everybody else in the voice of the person who spoke, about half a second after they stop. That computer can be your own, or a friend's in the same call: people in a browser or on a phone borrow translation from the computers that are there, and the call shows whose computer it is. If nobody can translate at the moment, talking and writing work as usual.

## What's in it

- **Languages**: Chinese, English, Japanese, Korean, German, French, Spanish, Italian, Portuguese, Russian, Indonesian, Thai, Vietnamese, Dutch, Turkish, Hindi, Malay; to try: Arabic, Polish, Swedish, Cantonese
- **Captions** with the original underneath, corrections, and replay of the last sentences
- **Names and in-jokes**: nicknames are recognised, and each group can note what it talks about
- **Channels**: groups can have text channels and voice channels that are always open
- **Screen sharing**: show a window or a screen with its sound, several people at once; translated and original voices have their own volume
- **Profiles** with pictures, group chat that catches up after being offline, do not disturb
- **Sign in on another device**: a link, valid for 30 minutes, brings your account, friends and groups to the browser, the desktop app or another computer
- **Identity card**: an encrypted picture that brings your account, friends and chats to a new computer without any network
- **Friends help out**: if your computer can't translate in time, another one in the call does it for you
- **Messages wait**: a direct message to somebody who is offline arrives when they come back (up to 21 days), sealed so that the server can't read it
- **Several devices**: use the same identity on a computer and a phone at once; a call moves to whichever device joins
- **Notifications in the browser** while the page is closed, opened on your device
- **Recovery code**: if your identity card leaks, move to a new identity and friends follow on their own
- **Invite links into a channel**: a newcomer opens the link and is in the voice channel with one press; a name and the language of their device are already filled in, and can be changed at any time
- **Browser version**: friends who don't want to install anything join from a browser on a computer, phone or tablet, and a computer in the call translates. It runs at [justchat.party](https://justchat.party); you can also host it yourself, see [WEB.md](docs/WEB.md) (in Chinese)

| | |
|---|---|
| ![Home screen](docs/images/home.webp) | ![Group chat in the dark theme](docs/images/group-dark.webp) |

## Install

1. Download `JustChat-Setup-x.y.z.exe` from [justchat.party/download](https://justchat.party/download/) and run it. It is not code-signed, so Windows asks first: **More info › Run anyway**.
2. Choose a name and the language you want to hear. Download the models when asked.
3. Send your friend code to somebody, or create a room and share the link.

You can join calls while the models are downloading, as long as somebody in the call has them.

| | Full | Captions only |
|---|---|---|
| Graphics card | 8 GB (with 4–6 GB a smaller recognition model is used) | not needed |
| or processor | fast, 6 cores or more | 4 cores |
| Memory | 12 GB | 8 GB |
| Download | 4.3 GB | 3.0 GB |

Windows 10 or 11, 64-bit. **Hearing speech in Indonesian, Thai, Vietnamese, Dutch, Turkish, Hindi, Malay, Arabic, Polish, Swedish or Cantonese** needs an extra 3 GB voice pack and a graphics card with 8 GB; without it you get captions. Nobody else has to install it.

Upgrading: run the new installer, or use **Settings › About and updates**. Friends, chats, your voice and the models are kept.

## Good to know

- Translation makes mistakes, especially with slang, sarcasm and names that are also ordinary words. The original is always shown.
- A short sentence is heard about 0.3 s after the speaker stops, or 0.5 s while another program keeps the graphics card busy (medians on one computer with an RTX 5080, without network and audio device delays). It waits longer when somebody pauses in the middle of a sentence.
- Participants connect directly, so they can see each other's IP address. A TURN relay can be configured to avoid that.
- Calls between different networks have had little testing. [Reports](https://github.com/Hankawa/JustTalk/issues) are welcome.

## Privacy

Recordings, chats and keys stay on your computer. People in a call receive your voice, captions and profile, and, if you allow it, a description of your voice (1024 numbers, no recording). Public Nostr relays carry encrypted messages so that friends can find each other. Programs that use justchat.party tell it counts of how JustChat is used (how long calls were, how many people, which languages, what went wrong), never names, words or who with; turn off "Use public servers" in the settings and nothing is sent. Details: [architecture and security](docs/ARCHITECTURE.md).

Please only use voices of people who agree.

## Development

Needs [Node.js](https://nodejs.org) 24 or newer on Windows.

```powershell
npm install
node node_modules/electron/install.js
npm run native
npm start
```

See [CONTRIBUTING](CONTRIBUTING.md), [architecture](docs/ARCHITECTURE.md), [self-hosting](docs/SELF-HOSTING.md) and the [research notes](docs/research) (in Chinese).

## What is open

JustChat is here so that people who don't share a language can talk naturally. We would be glad to see others build on it, and to see them do better than we do.

- **The program, the browser version, the protocol and the server** are open source under the Apache License 2.0: read how your voice is handled, build it yourself, run your own server, make your own version.
- **JustChat's core technology** (simultaneous interpretation in [src/core](src/core), the paced voice server patch in [native/core](native/core) and our own model weights) is dual-licensed: GPL-3.0-or-later, free for individuals, research and open-source or GPL projects, or a commercial licence for closed-source products. Details: [src/core/README.md](src/core/README.md).
- **Research** on how JustChat behaves is in [docs/research](docs/research) (mostly in Chinese). Other research, such as models we train and how translations are evaluated, is published case by case, as code, papers, reports or model files, with its terms stated each time.
- **Your conversations are never published.** Allowing JustChat to keep a call for a problem report, or to use it for research and training, does not include publishing it.
- **The name JustChat** is not covered by the licence: see [TRADEMARKS](TRADEMARKS.md). To cite JustChat: [CITATION.cff](CITATION.cff).

## Licence

JustChat's own code: [Apache License 2.0](LICENSE), © 2026 Hankawa ([NOTICE](NOTICE)), except the core technology in `src/core`, `native/core` and our own model weights: GPL-3.0-or-later or a commercial licence ([src/core/README.md](src/core/README.md)). Components and models: [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES.md).

## Support

JustChat is free and open source. If it helps you talk with your friends, you can support its development:

[![Support JustChat on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/hankawa)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Hankawa/JustTalk&type=Date)](https://www.star-history.com/#Hankawa/JustTalk&Date)
