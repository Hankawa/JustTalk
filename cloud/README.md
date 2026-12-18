# The community cloud: our own engine on a rented graphics card

The same engine as on a desktop (`src/engine`), on Linux with CUDA, on [Modal](https://modal.com). Our server's gateway (`server/cloud/own.ts`) uses it like any other provider, behind the same purse. People whose browser or computer cannot translate get our recognition, translation and voices, and whatever the research adds to the desktop engine reaches them with the next deployment.

| File | What it is |
|---|---|
| `modal_app.py` | Image (CUDA, Node, the native servers built from the pinned sources and `native/patch-*.mjs`), model volume, web endpoint |
| `build-native.sh` | Builds `llama-server` and `tts-server` for Linux + CUDA inside the image |
| `bin/*.exe` | Shell wrappers under the names the engine starts; they turn the engine's Vulkan device names into CUDA ones, so `src/engine` needs no change |
| `serve.ts` | Small HTTP interface around the engine: `/hear`, `/translate`, `/speak`, `/voice`, `/health`. Keeps nothing |
| `bench.mjs` | Several rooms of two people taking turns (FLEURS sentences, never real calls): delay to the first translated sound, and how many rooms a card carries |

## Deploy

Credentials stay out of git (`*.env.local`): `modal.env.local` holds `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`, `cloud.env.local` holds `JT_CLOUD_TOKEN` (the key between our server and the engine; also stored as the Modal secret `justchat-cloud`) and `JT_CLOUD_URL`.

```
modal run cloud/modal_app.py::fetch          # models into the volume, once and after a model change
JT_GPU=L4 modal deploy cloud/modal_app.py    # JT_REGION, JT_IDLE (seconds a card waits for the next sentence), JT_MAX (cards at once)
```

Set `MODAL_IMAGE_BUILDER_VERSION=2025.06`. On our server (`~/justtalk-web/env`): `JT_CLOUD_URL`, `JT_CLOUD_TOKEN`, `JT_CLOUD_USD_HOUR` (price of a running card), `CLOUD_POOL_FREE_USD=30` and `JT_MODAL_CLI` (path to the `modal` program, with the token in the environment) for the community pool.

## Money

A card costs money every second it runs, whether it is translating or waiting for the next sentence, and nothing when it has shut down (`JT_IDLE` after the last request). What the community may spend in a month is Modal's free credit plus what the operator adds on `/admin`; the gateway reads Modal's bill every five minutes (`server/cloud/pool.ts`) and stops at the limit. **The hard stop is in Modal's dashboard: Settings → Usage & Billing, spend limit $0**, so that Modal itself refuses to run anything that would be charged beyond the free credits.
