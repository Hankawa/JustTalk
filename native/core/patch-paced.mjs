// SPDX-License-Identifier: GPL-3.0-or-later OR LicenseRef-JustChat-Commercial
// Copyright (C) 2026 Hankawa. JustChat core technology, not under the project's Apache-2.0 licence: see src/core/README.md.
// Paced text for the voice server (0.7.8, simultaneous interpretation), applied after native/patch-qwentts.mjs to the same qwentts.cpp checkout
// (qwentts.cpp itself stays MIT): "paced": <id> on /v1/audio/speech opens an utterance whose text keeps arriving through
// POST /v1/audio/paced/<id> ({text, final, allow, stop}; answers {step, nxt, eos}); the voice runs only as far as `allow` (frames), codec_eos waits
// for the end of the text, the prompt follows the paced adapters' layout (prompt_builder_build_paced: no language id, the speaker embedding alone
// in its row), and its audio leaves every two frames. Whole-text requests are unchanged. Generated from the lab copy (.lab/src/qwentts-paced).
//   node native/core/patch-paced.mjs <qwentts.cpp dir>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2];
if (!root) throw new Error('usage: node patch-paced.mjs <qwentts.cpp dir>');
const edit = (f, reps) => {
  const p = path.join(root, f);
  let s = fs.readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
  for (const [a, b] of reps) {
    if (s.includes(b)) continue;
    if (!s.includes(a)) throw new Error(`${f}: anchor not found: ${a.slice(0, 80)}`);
    s = s.replace(a, () => b);
  }
  fs.writeFileSync(p, s);
};
edit('src/qwen.h', [
  [
    '    int             ref_T;\n};\n',
    "    int             ref_T;\n};\n\n// JustTalk: text token ids of the loaded model's tokenizer (no special tokens). Returns the count,\n// writes at most max ids.\nQT_API int qt_tokenize(struct qt_context * q, const char * text, int32_t * ids, int max);\n",
  ],
  [
    '    int             ref_T;\n',
    '    int             ref_T;\n\n    // JustTalk: paced text (see qt_paced_cb). NULL keeps the whole-text prompt.\n    qt_paced_cb paced;\n    void *      paced_user_data;\n',
  ],
  [
    'typedef bool (*qt_audio_chunk_cb)(const float * samples, int n_samples, void * user_data);\n\n',
    "typedef bool (*qt_audio_chunk_cb)(const float * samples, int n_samples, void * user_data);\n\n// JustTalk: paced text. The text of the utterance arrives while the voice is generated (simultaneous\n// interpretation): the prompt carries only the first text token, and every following frame asks for\n// the text token of its position. op QT_PACED_TOKEN returns the token at pos (-1 = nothing yet, the\n// model reads tts_pad; -2 = tts_eos) and must not block. op QT_PACED_WAIT is called before the frame\n// pos is generated and may block until the listener needs more audio; nonzero stops the synthesis.\n// op QT_PACED_MAY_END returns nonzero when the frame pos may end the utterance (codec_eos is\n// suppressed before that). The layout follows the paced adapters' training: no language id, the\n// speaker embedding alone in its row.\nenum { QT_PACED_TOKEN = 0, QT_PACED_WAIT = 1, QT_PACED_MAY_END = 2 };\ntypedef int (*qt_paced_cb)(void * user_data, int op, int pos);\n\n",
  ],
]);
edit('src/qwen.cpp', [
  [
    '}  // extern "C"\n',
    '}  // extern "C"\n\n// JustTalk\nint qt_tokenize(struct qt_context * q, const char * text, int32_t * ids, int max) {\n    if (!q || !text) {\n        return 0;\n    }\n    std::vector<int> v = bpe_encode(&q->tok, std::string(text), /*add_eos=*/false);\n    for (int i = 0; i < (int) v.size() && i < max; i++) {\n        ids[i] = (int32_t) v[(size_t) i];\n    }\n    return (int) v.size();\n}\n',
  ],
  [
    '    p->ref_codes             = nullptr;\n',
    '    p->ref_codes             = nullptr;\n    p->paced                 = nullptr;\n    p->paced_user_data       = nullptr;\n',
  ],
]);
edit('src/prompt-builder.h', [
  [
    '           icl ? "yes" : "no");\n\n    return true;\n}\n',
    '           icl ? "yes" : "no");\n\n    return true;\n}\n\n// JustTalk: the prompt of a paced utterance, laid out as the paced adapters were trained (paced/pack/c_talker.py\n// layout_stream + embed): rows 0-2 the assistant role (text only); rows 3-7 tts_pad x4 + tts_bos summed with the codec\n// stream [nothink, think_bos, think_eos, -, codec_pad], where row 6 is the speaker embedding alone (replacing the row,\n// not added to it); row 8 the first text token summed with codec_bos. No language id. The rest of the text comes\n// through the overlay, one row per generated frame, as it arrives.\nstatic bool prompt_builder_build_paced(PipelineTTS * pt, const BPETokenizer * tok, int32_t first_token,\n                                       const float * ref_spk_emb, PromptBuilderOutput * out) {\n    const int hidden = pt->talker.hidden_size;\n    if (!pt->prompt_cache.initialized) {\n        qt_log(QT_LOG_ERROR, "[Prompt] FATAL: prompt cache is not initialized");\n        return false;\n    }\n    PromptCache &    pc   = pt->prompt_cache;\n    std::vector<int> role = bpe_encode(tok, "<|im_start|>assistant\\n", /*add_eos=*/false);\n    if ((int) role.size() != 3) {\n        qt_log(QT_LOG_ERROR, "[Prompt] FATAL: role tokenized to %d ids", (int) role.size());\n        return false;\n    }\n    const int T_ctx = 9;\n    out->T_ctx      = T_ctx;\n    out->hidden     = hidden;\n    out->N_text     = 1;\n    out->input_embed.assign((size_t) T_ctx * (size_t) hidden, 0.0f);\n    auto row_ptr = [&](int r) { return out->input_embed.data() + (size_t) r * (size_t) hidden; };\n    {\n        std::vector<int32_t> head = { (int32_t) role[0], (int32_t) role[1], (int32_t) role[2] };\n        project_text_ids(pt, head, row_ptr(0));\n    }\n    const int codec_ids[5] = { pt->codec_specials.nothink_id, pt->codec_specials.think_bos_id,\n                               pt->codec_specials.think_eos_id, -2, pt->codec_specials.pad_id };\n    std::vector<float> ce((size_t) hidden);\n    for (int i = 0; i < 5; i++) {\n        float * r = row_ptr(3 + i);\n        if (codec_ids[i] == -2) {\n            if (ref_spk_emb) {\n                std::memcpy(r, ref_spk_emb, (size_t) hidden * sizeof(float));\n            } else {\n                std::memcpy(r, pc.tts_pad_emb.data(), (size_t) hidden * sizeof(float));\n            }\n            continue;\n        }\n        std::memcpy(r, (i == 4 ? pc.tts_bos_emb : pc.tts_pad_emb).data(), (size_t) hidden * sizeof(float));\n        embed_row_to_f32(pt->gguf_talker, "talker.codec_embd.weight", codec_ids[i], hidden, ce.data());\n        vec_add(r, ce.data(), hidden);\n    }\n    {\n        std::vector<int32_t> first = { first_token };\n        project_text_ids(pt, first, row_ptr(8));\n        vec_add(row_ptr(8), pc.codec_bos_emb.data(), hidden);\n    }\n    out->prompt_ids      = { (int32_t) role[0], (int32_t) role[1], (int32_t) role[2], first_token };\n    out->T_trailing      = 0;\n    out->trailing_text_hidden.clear();\n    out->tts_pad_embed   = pc.tts_pad_emb;\n    qt_log(QT_LOG_INFO, "[Prompt] Built paced prompt: first token %d, speaker %s", (int) first_token,\n           ref_spk_emb ? "yes" : "no");\n    return true;\n}\n',
  ],
]);
edit('src/pipeline-tts.cpp', [
  [
    '                ok = tts_engine_codec_flush(e);\n                if (ok && e->codec_target < (1 << (CODEC_STREAM_CLASSES - 1))) {\n',
    '                ok = tts_engine_codec_flush(e);\n                // JustTalk: a paced utterance is heard while it is made; its audio leaves every two frames (0.16 s)\n                bool paced_lane = false;\n                for (const TtsSlot & ps : e->slots) {\n                    paced_lane = paced_lane || ps.job->params->paced != NULL;\n                }\n                if (ok && e->codec_target < (paced_lane ? 2 : (1 << (CODEC_STREAM_CLASSES - 1)))) {\n',
  ],
  [
    '                                         s.prompt.tts_pad_embed.data();\n',
    '                                         s.prompt.tts_pad_embed.data();\n                    if (p->paced) {  // JustTalk: the text row of the next position, as far as the text has arrived\n                        const int tk = p->paced(p->paced_user_data, QT_PACED_TOKEN, s.step + 1);\n                        if (tk == -2) {\n                            s.prev_overlay = pt->prompt_cache.tts_eos_emb.data();\n                        } else if (tk >= 0) {\n                            s.paced_row.assign((size_t) hidden, 0.0f);\n                            std::vector<int32_t> one = { (int32_t) tk };\n                            project_text_ids(pt, one, s.paced_row.data());\n                            s.prev_overlay = s.paced_row.data();\n                        }\n                    }\n',
  ],
  [
    '        apply_suppress(s.logits.data(), vocab, vocab - 1024, vocab, codec_eos_id);\n',
    '        apply_suppress(s.logits.data(), vocab, vocab - 1024, vocab, codec_eos_id);\n        if (p->paced && !p->paced(p->paced_user_data, QT_PACED_MAY_END, s.step)) {\n            s.logits[(size_t) codec_eos_id] = -INFINITY;  // JustTalk: the text is not complete yet\n        }\n',
  ],
  [
    '    const int n_acoustic    = pt->code_predictor.num_acoustic_codebooks;\n\n',
    '    const int n_acoustic    = pt->code_predictor.num_acoustic_codebooks;\n\n    // JustTalk: a paced utterance waits here until its listener needs more audio (the text should arrive before\n    // the voice runs past it). Only one paced utterance runs per server, so the wait holds nobody else up.\n    for (int i = 0; i < N; i++) {\n        TtsSlot & s = e->slots[(size_t) i];\n        const struct qt_tts_params * p = s.job->params;\n        if (p->paced && !s.finished && p->paced(p->paced_user_data, QT_PACED_WAIT, s.step) != 0) {\n            s.finished = true;\n        }\n    }\n\n',
  ],
  [
    '    Timer t_build;\n    if (!prompt_builder_build(pt, e->tok, params->text, lang, instruct, speaker, ref_spk_emb_ptr, ref_text,\n',
    '    Timer t_build;\n    if (params->paced) {  // JustTalk: paced text\n        const int first = params->paced(params->paced_user_data, QT_PACED_TOKEN, 0);\n        if (first < 0 || !prompt_builder_build_paced(pt, e->tok, (int32_t) first, ref_spk_emb_ptr, &s.prompt)) {\n            qt_set_error("tts_engine_admit: paced utterance without a first text token");\n            e->slots.pop_back();\n            return tts_admit_fail(job, QT_STATUS_INVALID_PARAMS);\n        }\n    } else if (!prompt_builder_build(pt, e->tok, params->text, lang, instruct, speaker, ref_spk_emb_ptr, ref_text,\n',
  ],
  [
    '    const float *        prev_overlay;    // trailing text row or tts_pad row\n',
    '    const float *        prev_overlay;    // trailing text row or tts_pad row\n    std::vector<float>   paced_row;       // JustTalk: the projected text row of a paced utterance\n',
  ],
  ['#include "pipeline-tts.h"\n', '#include "pipeline-tts.h"\n#include <cmath>\n'],
]);
edit('src/tts-server.h', [
  [
    '    svr.Get("/health", tts_handle_health);\n',
    '    svr.Get("/health", tts_handle_health);\n    // JustTalk: {"text": "...", "final": bool, "allow": frames, "stop": bool} for a paced utterance; answers {"step": frame the voice is at,\n    // "nxt": first frame position after the text so far, "eos": position of the end of the text or -1}.\n    svr.Post(R"(/v1/audio/paced/(.+))", [&be](const httplib::Request & req, httplib::Response & res) {\n        if (!be.paced_feed) {\n            tts_json_error(res, 501, "not_implemented", "paced text is not supported");\n            return;\n        }\n        yyjson_doc * doc = yyjson_read(req.body.c_str(), req.body.size(), 0);\n        yyjson_val * root = doc ? yyjson_doc_get_root(doc) : NULL;\n        if (!yyjson_is_obj(root)) {\n            if (doc) yyjson_doc_free(doc);\n            tts_json_error(res, 400, "invalid_request_error", "request body must be a JSON object");\n            return;\n        }\n        yyjson_val * t = yyjson_obj_get(root, "text");\n        yyjson_val * a = yyjson_obj_get(root, "allow");\n        const std::string text  = yyjson_is_str(t) ? yyjson_get_str(t) : "";\n        const bool        final = yyjson_is_true(yyjson_obj_get(root, "final"));\n        const bool        stop  = yyjson_is_true(yyjson_obj_get(root, "stop"));\n        const int         allow = yyjson_is_num(a) ? (int) yyjson_get_num(a) : -1;\n        yyjson_doc_free(doc);\n        int step = 0, nxt = 0, eos = -1;\n        if (!be.paced_feed(req.matches[1], text, final, allow, stop, step, nxt, eos)) {\n            tts_json_error(res, 404, "not_found", "no such paced utterance");\n            return;\n        }\n        res.set_content("{\\"step\\":" + std::to_string(step) + ",\\"nxt\\":" + std::to_string(nxt) + ",\\"eos\\":" + std::to_string(eos) + "}",\n                        "application/json");\n    });\n',
  ],
  [
    '    req.xvec_only          = yyjson_is_true(yyjson_obj_get(root, "xvec_only"));\n',
    '    req.xvec_only          = yyjson_is_true(yyjson_obj_get(root, "xvec_only"));\n    yyjson_val * paced_val = yyjson_obj_get(root, "paced");\n    req.paced              = yyjson_is_str(paced_val) ? yyjson_get_str(paced_val) : "";\n',
  ],
  [
    '    std::function<bool(const std::string & wav, bool spk_only, std::string & spk, std::string & rvq, int & T, std::string & err)> extract_voice;\n',
    '    std::function<bool(const std::string & wav, bool spk_only, std::string & spk, std::string & rvq, int & T, std::string & err)> extract_voice;\n    // JustTalk: more text, the end of the text, or how much audio the listener wants now, for a paced utterance.\n    // Answers false when no such utterance runs.\n    std::function<bool(const std::string & id, const std::string & text, bool final, int allow, bool stop, int & step, int & nxt, int & eos)> paced_feed;\n',
  ],
  [
    '    bool        xvec_only = false; // JustTalk: ignore in-context codes, keep only the embedding\n',
    '    bool        xvec_only = false; // JustTalk: ignore in-context codes, keep only the embedding\n    std::string paced;             // JustTalk: id of a paced utterance, whose text keeps arriving (POST /v1/audio/paced/<id>)\n',
  ],
]);
edit('tools/tts-server.cpp', [
  [
    '        qt_tts_default_params(&p);\n',
    '        qt_tts_default_params(&p);\n        std::shared_ptr<paced_session> paced;  // JustTalk\n        struct paced_unregister {\n            std::string id;\n            ~paced_unregister() {\n                if (!id.empty()) {\n                    std::lock_guard<std::mutex> lock(g_paced_mutex);\n                    g_paced.erase(id);\n                }\n            }\n        } paced_reg;\n        if (!req.paced.empty()) {\n            paced = std::make_shared<paced_session>();\n            paced_place(q, *paced, req.input, 0);\n            {\n                std::lock_guard<std::mutex> lock(g_paced_mutex);\n                g_paced[req.paced] = paced;\n            }\n            paced_reg.id      = req.paced;\n            p.paced           = paced_cb;\n            p.paced_user_data = paced.get();\n        }\n',
  ],
  [
    '    // voiceless.\n',
    '    // voiceless.\n    be.paced_feed = [q](const std::string & id, const std::string & text, bool final, int allow, bool stop, int & step, int & nxt, int & eos) {\n        std::shared_ptr<paced_session> ps;\n        {\n            std::lock_guard<std::mutex> lock(g_paced_mutex);\n            auto                        it = g_paced.find(id);\n            if (it == g_paced.end()) {\n                return false;\n            }\n            ps = it->second;\n        }\n        std::lock_guard<std::mutex> lk(ps->mu);\n        if (!text.empty() && ps->eos < 0) {\n            paced_place(q, *ps, text, ps->step + 2);\n        }\n        if (final && ps->eos < 0) {\n            ps->eos = std::max(ps->nxt, ps->step + 2);\n            if ((int) ps->plan.size() <= ps->eos) {\n                ps->plan.resize((size_t) ps->eos + 1, -1);\n            }\n            ps->plan[(size_t) ps->eos] = -2;\n        }\n        if (allow >= 0) {\n            ps->allow = allow;\n        }\n        if (stop) {\n            ps->stop = true;\n        }\n        step = ps->step;\n        nxt  = ps->nxt;\n        eos  = ps->eos;\n        ps->cv.notify_all();\n        return true;\n    };\n\n',
  ],
  [
    'static std::unordered_map<std::string, voice_entry> g_voices;\n',
    'static std::unordered_map<std::string, voice_entry> g_voices;\n\n// JustTalk: paced utterances. The text arrives in pieces while the voice speaks (simultaneous interpretation); each\n// piece is placed from the frame after next on, never before the previous one. The voice generates only as far as\n// the listener asked for (allow), so it does not run past text that is still coming.\nstruct paced_session {\n    std::mutex              mu;\n    std::condition_variable cv;\n    std::vector<int32_t>    plan;  // text token per frame position, -1 none, -2 tts_eos\n    int                     nxt   = 0;\n    int                     step  = 0;\n    int                     eos   = -1;\n    int                     allow = 8;\n    bool                    stop  = false;\n};\nstatic std::mutex                                                     g_paced_mutex;\nstatic std::unordered_map<std::string, std::shared_ptr<paced_session>> g_paced;\nstatic void paced_place(qt_context * q, paced_session & ps, const std::string & text, int at) {\n    std::vector<int32_t> ids(text.size() * 2 + 8);\n    int                  n = qt_tokenize(q, text.c_str(), ids.data(), (int) ids.size());\n    if (n > (int) ids.size()) {\n        ids.resize((size_t) n);\n        n = qt_tokenize(q, text.c_str(), ids.data(), n);\n    }\n    for (int i = 0; i < n; i++) {\n        const int f = std::max(ps.nxt, at);\n        if ((int) ps.plan.size() <= f) {\n            ps.plan.resize((size_t) f + 64, -1);\n        }\n        ps.plan[(size_t) f] = ids[(size_t) i];\n        ps.nxt              = f + 1;\n    }\n}\nstatic int paced_cb(void * u, int op, int pos) {\n    paced_session &              ps = *static_cast<paced_session *>(u);\n    std::unique_lock<std::mutex> lk(ps.mu);\n    if (op == QT_PACED_TOKEN) {\n        return pos < (int) ps.plan.size() ? ps.plan[(size_t) pos] : -1;\n    }\n    if (op == QT_PACED_MAY_END) {\n        return ps.eos >= 0 && pos >= ps.eos;\n    }\n    ps.step       = pos;\n    auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(30);  // a listener that went away\n    while (!ps.stop && pos >= ps.allow) {\n        if (ps.cv.wait_until(lk, deadline) == std::cv_status::timeout) {\n            return 1;\n        }\n    }\n    return ps.stop ? 1 : 0;\n}\n',
  ],
  [
    '#include <unordered_map>\n',
    '#include <unordered_map>\n#include <algorithm>\n#include <chrono>\n#include <condition_variable>\n#include <memory>\n#include <mutex>\n',
  ],
]);
console.log('paced text patched', root);
