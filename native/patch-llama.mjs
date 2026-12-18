// Applies JustTalk's change to a pinned llama.cpp checkout: a request may bring a guess of the answer ("draft_text"), for example the caption of half a
// second ago. The model checks the whole guess in one step instead of writing it again token by token. Every token is still the model's own choice, so
// the answer does not depend on the guess, only the number of steps does. Beside a game every step waits for a frame, so this is where time is won.
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2];
if (!root) throw new Error('usage: node patch-llama.mjs <llama.cpp dir>');
const edit = (f, reps) => {
  const p = path.join(root, f);
  let s = fs.readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
  for (const [a, b] of reps) {
    if (s.includes(b)) continue;
    if (s.split(a).length !== 2)
      throw new Error(`${f}: anchor found ${s.split(a).length - 1} times: ${a.slice(0, 80)}`);
    s = s.replace(a, () => b);
  }
  fs.writeFileSync(p, s);
};
edit('tools/server/server-task.h', [
  [
    '    bool cache_prompt    = true; // remember the prompt to avoid reprocessing all prompt\n',
    '    bool cache_prompt    = true; // remember the prompt to avoid reprocessing all prompt\n    std::string draft_text;      // JustTalk: what the answer will probably be\n',
  ],
]);
edit('tools/server/server-schema.cpp', [
  [
    '    add((new field_bool("return_tokens", params.return_tokens))\n',
    '    add((new field_str("draft_text"))\n        ->set_desc("JustTalk: a guess of the answer, checked by the model in one step")\n        ->set_handler([&](field_eval_context & ctx, const json & data) {\n            ctx.params.draft_text = data.at("draft_text").get<std::string>();\n        }));\n\n    add((new field_bool("return_tokens", params.return_tokens))\n',
  ],
]);
edit('tools/server/server-context.cpp', [
  [
    '    llama_tokens spec_draft;\n',
    `    llama_tokens spec_draft;

    // JustTalk: the guess that came with the request, and how far the answer has followed it
    llama_tokens guess;
    size_t guess_at = 0;

    // continue the guess behind the last tokens of the answer; the nearest place that fits wins
    llama_tokens follow_guess(const llama_tokens & before, llama_token last, int n_max) {
        const int n_guess = (int) guess.size();
        int best = -1;
        for (int n = 3; n >= 1 && best < 0; n--) {
            if ((int) before.size() < n - 1) {
                continue;
            }
            int dist = 1 << 30;
            for (int i = n - 1; i < n_guess; i++) {
                bool same = guess[i] == last;
                for (int k = 1; same && k < n; k++) {
                    same = guess[i - k] == before[before.size() - k];
                }
                const int d = std::abs(i - (int) guess_at);
                if (same && d < dist && (n > 1 || d <= 4)) {
                    dist = d;
                    best = i;
                }
            }
        }
        llama_tokens out;
        if (best >= 0) {
            guess_at = best + 1;
            for (int i = best + 1; i < n_guess && (int) out.size() < n_max; i++) {
                out.push_back(guess[i]);
            }
        } else {
            guess_at++;
        }
        return out;
    }
`,
  ],
  [
    '                if (slot.can_speculate()) {\n                    common_speculative_begin(spec.get(), slot.id, slot.prompt.tokens.get_text_tokens());\n                }\n',
    '                if (slot.can_speculate()) {\n                    common_speculative_begin(spec.get(), slot.id, slot.prompt.tokens.get_text_tokens());\n                }\n                slot.guess    = slot.task->params.draft_text.empty() ? llama_tokens() : common_tokenize(vocab, slot.task->params.draft_text, false, true);\n                slot.guess_at = 0;\n',
  ],
  [
    '                        drafting.push_back(&slot);\n                    }\n                }\n            }\n        });\n',
    '                        drafting.push_back(&slot);\n\n                        // JustTalk: only the guess of the request is used, the answer is too short to repeat itself\n                        common_speculative_get_draft_params(spec.get(), slot.id).drafting = false;\n                        if (!slot.guess.empty()) {\n                            slot.spec_draft = slot.follow_guess(slot.spec_prompt, slot.sampled, std::min(n_draft_max, common_speculative_n_max(spec.get())));\n                        }\n                    }\n                }\n            }\n        });\n',
  ],
  [
    '                common_speculative_accept(spec.get(), slot.id, accepted.size() - 1);\n',
    '                if (slot.guess.empty()) {\n                    common_speculative_accept(spec.get(), slot.id, accepted.size() - 1);\n                }\n',
  ],
  ['        if (spec && batch.has_embd()) {\n', '        if (spec && model_dft && batch.has_embd()) {\n'],
]);
// JustTalk: the speech encoder reserves its working memory for the longest sound it could get (30 s: 554 MB with Qwen3-ASR). JustChat sends at
// most 18 s; JT_AUDIO_WARMUP_FRAMES (10 ms each) lowers the reservation, and the buffer still grows if a longer sound ever comes (docs/research/24).
edit('tools/mtmd/mtmd-subcontext.cpp', [
  [
    '        img.set_size({hparams.warmup_audio_size, hparams.n_mel_bins}, false, false);\n',
    '        int32_t n_warm = hparams.warmup_audio_size;\n        if (const char * w = getenv("JT_AUDIO_WARMUP_FRAMES")) {\n            n_warm = std::max(100, std::min(n_warm, atoi(w)));\n        }\n        img.set_size({n_warm, hparams.n_mel_bins}, false, false);\n',
  ],
]);
console.log('patched', root);
