// Applies JustTalk's changes to a pinned qwentts.cpp checkout:
//  * GGML_MAX_NAME 64, so the server can share ggml backends with the llama.cpp release
//  * per-request speaker embedding ("spk_b64", "spk_blend", "xvec_only") => expression follows the current utterance
//  * POST /v1/audio/voices/extract => returns the latents so they can be stored / shared without raw audio
//  * no permissive CORS; optional bearer token (JUSTTALK_TOKEN) on every route except /health
//  * once the weights are on the device, the model files' pages leave the working set (gf_release): the views stay, rows read later come back one by one
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2];
if (!root) throw new Error('usage: node patch-qwentts.mjs <qwentts.cpp dir>');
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
edit(
  'CMakeLists.txt',
  [['add_compile_definitions(GGML_MAX_NAME=128)', 'add_compile_definitions(GGML_MAX_NAME=64)']].filter(() =>
    fs.readFileSync(path.join(root, 'CMakeLists.txt'), 'utf8').includes('GGML_MAX_NAME=128'),
  ),
);
edit('src/tts-server.h', [
  [
    '    float       speed;         // OAI speed, parsed then ignored (no time stretch in the ABI)\n',
    '    float       speed;         // OAI speed, parsed then ignored (no time stretch in the ABI)\n    std::string spk;           // JustTalk: raw f32 speaker embedding of the current utterance\n    float       spk_blend = 1.0f;  // JustTalk: 0 = registered voice, 1 = current utterance\n    bool        xvec_only = false; // JustTalk: ignore in-context codes, keep only the embedding\n',
  ],
  [
    '    // Optional sampling overrides. A missing field keeps its unset\n',
    '    yyjson_val * spk_val = yyjson_obj_get(root, "spk_b64");\n    if (yyjson_is_str(spk_val) && !tts_b64_decode(yyjson_get_str(spk_val), req.spk)) {\n        err = "invalid spk_b64";\n        yyjson_doc_free(doc);\n        return false;\n    }\n    yyjson_val * blend_val = yyjson_obj_get(root, "spk_blend");\n    req.spk_blend          = yyjson_is_num(blend_val) ? (float) yyjson_get_num(blend_val) : 1.0f;\n    req.xvec_only          = yyjson_is_true(yyjson_obj_get(root, "xvec_only"));\n\n    // Optional sampling overrides. A missing field keeps its unset\n',
  ],
  [
    '// Parse the OAI body into req. Returns false and fills err on bad input.\n',
    'static bool tts_b64_decode(const std::string & in, std::string & out);\n\n// Parse the OAI body into req. Returns false and fills err on bad input.\n',
  ],
  [
    '    std::function<std::vector<std::string>()>                                             registered_voices;\n',
    '    std::function<std::vector<std::string>()>                                             registered_voices;\n    // JustTalk: latents of a WAV, without registering it.\n    std::function<bool(const std::string & wav, bool spk_only, std::string & spk, std::string & rvq, int & T, std::string & err)> extract_voice;\n',
  ],
  [
    'static void tts_handle_voice_delete(',
    'static std::string tts_b64_encode(const std::string & in) {\n    static const char * a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";\n    std::string         out;\n    out.reserve((in.size() + 2) / 3 * 4);\n    for (size_t i = 0; i < in.size(); i += 3) {\n        uint32_t v = (uint32_t) (uint8_t) in[i] << 16;\n        if (i + 1 < in.size()) v |= (uint32_t) (uint8_t) in[i + 1] << 8;\n        if (i + 2 < in.size()) v |= (uint32_t) (uint8_t) in[i + 2];\n        out.push_back(a[(v >> 18) & 63]);\n        out.push_back(a[(v >> 12) & 63]);\n        out.push_back(i + 1 < in.size() ? a[(v >> 6) & 63] : \'=\');\n        out.push_back(i + 2 < in.size() ? a[v & 63] : \'=\');\n    }\n    return out;\n}\n\nstatic void tts_handle_voice_extract(const tts_backend & be, const httplib::Request & http_req, httplib::Response & res) {\n    yyjson_doc * doc = yyjson_read(http_req.body.c_str(), http_req.body.size(), 0);\n    yyjson_val * v   = doc ? yyjson_obj_get(yyjson_doc_get_root(doc), "wav_b64") : NULL;\n    std::string  wav, spk, rvq, err;\n    const bool   ok = yyjson_is_str(v) && tts_b64_decode(yyjson_get_str(v), wav);\n    const bool spk_only = doc && yyjson_is_true(yyjson_obj_get(yyjson_doc_get_root(doc), "spk_only"));\n    yyjson_doc_free(doc);\n    int T = 0;\n    if (!ok || !be.extract_voice || !be.extract_voice(wav, spk_only, spk, rvq, T, err)) {\n        tts_json_error(res, 400, "invalid_request_error", err.empty() ? "wav_b64 is required" : err.c_str());\n        return;\n    }\n    res.set_content("{\\"frames\\":" + std::to_string(T) + ",\\"spk_b64\\":\\"" + tts_b64_encode(spk) + "\\",\\"rvq_b64\\":\\"" + tts_b64_encode(rvq) + "\\"}", "application/json");\n}\n\nstatic void tts_handle_voice_delete(',
  ],
  [
    '    // permissive CORS so a browser client can call the API directly.\n    svr.set_default_headers({\n        { "Access-Control-Allow-Origin", "*" }\n    });\n    svr.Options("/.*", [](const httplib::Request &, httplib::Response & res) {\n        res.set_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");\n        res.set_header("Access-Control-Allow-Headers", "Content-Type");\n    });\n',
    '    // JustTalk: no CORS. Web pages must not reach a local voice cloning API.\n    const char * token_env = std::getenv("JUSTTALK_TOKEN");\n    const std::string token = token_env ? std::string("Bearer ") + token_env : std::string();\n    svr.set_pre_routing_handler([token](const httplib::Request & req, httplib::Response & res) {\n        if (!token.empty() && req.path != "/health" && req.get_header_value("Authorization") != token) {\n            tts_json_error(res, 401, "unauthorized", "bad token");\n            return httplib::Server::HandlerResponse::Handled;\n        }\n        return httplib::Server::HandlerResponse::Unhandled;\n    });\n    svr.Post("/v1/audio/voices/extract",\n             [&be](const httplib::Request & req, httplib::Response & res) { tts_handle_voice_extract(be, req, res); });\n',
  ],
]);
edit('tools/tts-server.cpp', [
  [
    '    be.remove_voice = [](const std::string & name) -> bool {\n',
    `    be.extract_voice = [q](const std::string & wav, bool spk_only, std::string & spk, std::string & rvq, int & T, std::string & err) -> bool {
        int     n   = 0;
        float * pcm = audio_read_mono_buf((const uint8_t *) wav.data(), wav.size(), 24000, &n);
        if (!pcm) {
            err = "cannot decode the WAV payload";
            return false;
        }
        struct qt_voice_ref ref = {};
        ref.ref_T               = spk_only ? -1 : 0;
        enum qt_status      rc  = qt_extract_voice_ref(q, pcm, n, &ref);
        free(pcm);
        if (rc != QT_STATUS_OK) {
            err = qt_last_error();
            return false;
        }
        spk.assign((const char *) ref.ref_spk_emb, (size_t) ref.ref_spk_dim * sizeof(float));
        T = ref.ref_T;
        std::vector<int32_t> flat;
        if (ref.ref_codes) {
            flat.assign(ref.ref_codes, ref.ref_codes + (size_t) ref.num_codebooks * (size_t) ref.ref_T);
        }
        const std::vector<uint8_t> packed = rvq_pack_codes(flat, RVQ_CODE_BITS);
        rvq.assign((const char *) packed.data(), packed.size());
        qt_voice_ref_free(&ref);
        return true;
    };

    be.remove_voice = [](const std::string & name) -> bool {
`,
  ],
  [
    '        if (have_voice) {\n            p.ref_spk_emb = voice_spk.data();',
    `        // JustTalk: steer the voice towards the utterance being translated, so pitch,
        // loudness and mood follow the speaker. The blend keeps the registered norm.
        if (!req.spk.empty() && req.spk.size() % sizeof(float) == 0) {
            std::vector<float> cur(req.spk.size() / sizeof(float));
            std::memcpy(cur.data(), req.spk.data(), req.spk.size());
            if (!have_voice) {
                voice_spk  = cur;
                have_voice = true;
            } else if (cur.size() == voice_spk.size()) {
                const float a  = req.spk_blend < 0.0f ? 0.0f : (req.spk_blend > 1.0f ? 1.0f : req.spk_blend);
                double      n0 = 0, nc = 0, n1 = 0;
                for (size_t i = 0; i < cur.size(); i++) {
                    n0 += (double) voice_spk[i] * voice_spk[i];
                    nc += (double) cur[i] * cur[i];
                }
                for (size_t i = 0; i < cur.size(); i++) {
                    voice_spk[i] = (1.0f - a) * voice_spk[i] + a * cur[i];
                    n1 += (double) voice_spk[i] * voice_spk[i];
                }
                const double want  = (1.0 - a) * std::sqrt(n0) + a * std::sqrt(nc);
                const float  scale = n1 > 0 ? (float) (want / std::sqrt(n1)) : 1.0f;
                for (float & v : voice_spk) {
                    v *= scale;
                }
            }
        }
        if (req.xvec_only) {
            voice_codes.clear();
        }
        if (have_voice) {
            p.ref_spk_emb = voice_spk.data();`,
  ],
]);
edit('src/qwen.cpp', [
  [
    '    qt_status             status;\n    std::string           error;\n    bool                  done;\n};\n\n// Internal definition',
    '    qt_status             status;\n    std::string           error;\n    bool                  done;\n    bool                  spk_only = false;  // JustTalk: skip the codec encode\n};\n\n// Internal definition',
  ],
  [
    '        const int            aligned_n = (job->n_samples',
    '        if (job->spk_only) {\n            float * only = (float *) std::malloc(emb.size() * sizeof(float));\n            if (!only) {\n                qt_set_error("qt_extract_voice_ref: out of memory");\n                return QT_STATUS_OOM;\n            }\n            std::memcpy(only, emb.data(), emb.size() * sizeof(float));\n            job->out->ref_spk_emb = only;\n            job->out->ref_spk_dim = (int) emb.size();\n            return QT_STATUS_OK;\n        }\n\n        const int            aligned_n = (job->n_samples',
  ],
  [
    '                                    struct qt_voice_ref * out) {\n    if (out) {',
    '                                    struct qt_voice_ref * out) {\n    const bool spk_only = out && out->ref_T == -1;  // JustTalk: embedding only request\n    if (spk_only) {\n        out->ref_T = 0;\n    }\n    if (out) {',
  ],
  ['    job.out       = out;\n', '    job.out       = out;\n    job.spk_only  = spk_only;\n'],
]);
edit('src/pipeline-tts.cpp', [
  [
    'pt->talker.head_dim, 4096, pt->max_batch',
    'pt->talker.head_dim, 1024 /* JustTalk: one spoken clause, not a chapter; saves 2 GB */, pt->max_batch',
  ],
]);
// The talker and the codec keep their files mapped for the rows read during generation and for the encoders loaded on first use. After loading, every
// page of both files was in main memory, about 1.3 GB that the program never needed again. Release them; the views and all pointers stay.
edit('src/gguf-weights.h', [
  [
    '// Get raw pointer to tensor data in the mmapped file.\n',
    `// JustTalk: the pages that loading read leave this process's working set (on Windows VirtualUnlock does that to a range that is not locked);
// the view stays, so every pointer into it stays valid and a row that is read again comes back from the file cache.
static void gf_release(GGUFModel * gf) {
    if (!gf->mapping || !gf->file_size) {
        return;
    }
#ifdef _WIN32
    VirtualUnlock(gf->mapping, gf->file_size);
#else
    madvise(gf->mapping, gf->file_size, MADV_DONTNEED);
#endif
}

// Get raw pointer to tensor data in the mmapped file.
`,
  ],
]);
edit('src/pipeline-tts.cpp', [
  [
    '    qt_log(QT_LOG_INFO,\n           "[Pipeline] Loaded: arch=%s',
    '    gf_release(&pt->gguf_talker);  // JustTalk\n    gf_release(&pt->codec.gguf);\n    qt_log(QT_LOG_INFO,\n           "[Pipeline] Loaded: arch=%s',
  ],
  [
    '            pt->spk_enc_loaded = true;\n',
    '            pt->spk_enc_loaded = true;\n            gf_release(&pt->gguf_talker);  // JustTalk\n',
  ],
]);
edit('src/pipeline-codec.cpp', [
  ['    pc->enc_loaded = true;\n', '    pc->enc_loaded = true;\n    gf_release(&pc->gguf);  // JustTalk\n'],
]);
console.log('patched', root);
