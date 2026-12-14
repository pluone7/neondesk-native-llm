#include <jni.h>
#include <android/log.h>
#include <llama.h>
#include <string>
#include <vector>
#include <mutex>
#include <algorithm>
#include <cstring>

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "NeonLLM", __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "NeonLLM", __VA_ARGS__)

static std::mutex g_mtx;
static bool g_backend_ready = false;
static llama_model * g_model = nullptr;
static std::string g_model_path;

static void ensure_backend() {
    if (!g_backend_ready) {
        llama_backend_init();
        g_backend_ready = true;
    }
}

static std::string format_prompt(const llama_model * model, const std::string & sys, const std::string & usr) {
    // Prefer model's embedded GGUF chat template; fall back to Qwen ChatML
    const char * tmpl = llama_model_chat_template(model, nullptr);
    if (tmpl && tmpl[0] != '\0') {
        llama_chat_message msgs[2];
        msgs[0].role = "system";
        msgs[0].content = sys.c_str();
        msgs[1].role = "user";
        msgs[1].content = usr.c_str();
        int32_t need = llama_chat_apply_template(tmpl, msgs, 2, true, nullptr, 0);
        if (need > 0 && need < 16384) {
            std::string out(need + 1, '\0');
            int32_t got = llama_chat_apply_template(tmpl, msgs, 2, true, &out[0], (int32_t)out.size());
            if (got > 0) {
                out.resize(got);
                return out;
            }
        }
    }
    return "<|im_start|>system\n" + sys + "<|im_end|>\n<|im_start|>user\n" + usr + "<|im_end|>\n<|im_start|>assistant\n";
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_chartdesk_lite_LocalLlmBridge_nativeLoad(JNIEnv * env, jclass, jstring jpath) {
    std::lock_guard<std::mutex> lock(g_mtx);
    ensure_backend();
    const char * cpath = env->GetStringUTFChars(jpath, nullptr);
    std::string path(cpath ? cpath : "");
    if (cpath) env->ReleaseStringUTFChars(jpath, cpath);

    if (g_model) {
        llama_model_free(g_model);
        g_model = nullptr;
        g_model_path.clear();
    }

    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;   // default load_mode already uses mmap in 2026 llama.cpp

    LOGI("Loading GGUF model: %s", path.c_str());
    g_model = llama_model_load_from_file(path.c_str(), mp);
    if (!g_model) {
        LOGE("Failed to load GGUF model: %s", path.c_str());
        return JNI_FALSE;
    }
    g_model_path = path;
    LOGI("GGUF model loaded successfully");
    return JNI_TRUE;
}

extern "C" JNIEXPORT void JNICALL
Java_com_chartdesk_lite_LocalLlmBridge_nativeUnload(JNIEnv *, jclass) {
    std::lock_guard<std::mutex> lock(g_mtx);
    if (g_model) {
        llama_model_free(g_model);
        g_model = nullptr;
        g_model_path.clear();
        LOGI("GGUF model unloaded");
    }
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_chartdesk_lite_LocalLlmBridge_nativeIsLoaded(JNIEnv *, jclass) {
    std::lock_guard<std::mutex> lock(g_mtx);
    return g_model != nullptr ? JNI_TRUE : JNI_FALSE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_chartdesk_lite_LocalLlmBridge_nativeComplete(
    JNIEnv * env, jclass, jstring jsys, jstring jusr, jint maxTokens, jint nThreads
) {
    std::lock_guard<std::mutex> lock(g_mtx);
    if (!g_model) {
        return env->NewStringUTF("ERR:no model loaded");
    }

    const char * csys = env->GetStringUTFChars(jsys, nullptr);
    const char * cusr = env->GetStringUTFChars(jusr, nullptr);
    std::string sys(csys ? csys : "");
    std::string usr(cusr ? cusr : "");
    if (csys) env->ReleaseStringUTFChars(jsys, csys);
    if (cusr) env->ReleaseStringUTFChars(jusr, cusr);

    std::string prompt = format_prompt(g_model, sys, usr);
    const llama_vocab * vocab = llama_model_get_vocab(g_model);

    int32_t n_prompt = -llama_tokenize(vocab, prompt.c_str(), (int32_t)prompt.size(), nullptr, 0, true, true);
    if (n_prompt <= 0) {
        return env->NewStringUTF("ERR:tokenization failed");
    }
    std::vector<llama_token> tokens(n_prompt);
    if (llama_tokenize(vocab, prompt.c_str(), (int32_t)prompt.size(), tokens.data(), n_prompt, true, true) < 0) {
        return env->NewStringUTF("ERR:tokenization overflow");
    }

    int32_t gen_max = std::max(32, std::min(256, (int32_t)maxTokens));
    int32_t threads = std::max(2, std::min(6, (int32_t)nThreads));

    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t)std::max(1024, n_prompt + gen_max + 64);
    cp.n_batch = (uint32_t)std::max(512, n_prompt);
    cp.n_ubatch = 512;
    cp.n_threads = threads;
    cp.n_threads_batch = threads;
    cp.no_perf = true;

    llama_context * ctx = llama_init_from_model(g_model, cp);
    if (!ctx) {
        return env->NewStringUTF("ERR:context allocation failed");
    }

    llama_sampler * smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(smpl, llama_sampler_init_greedy());

    std::string result;
    llama_batch batch = llama_batch_get_one(tokens.data(), (int32_t)tokens.size());
    if (llama_decode(ctx, batch) != 0) {
        llama_sampler_free(smpl);
        llama_free(ctx);
        return env->NewStringUTF("ERR:prompt decode failed");
    }

    for (int32_t i = 0; i < gen_max; i++) {
        llama_token tok = llama_sampler_sample(smpl, ctx, -1);
        if (llama_vocab_is_eog(vocab, tok)) break;

        char piece[256];
        int32_t n = llama_token_to_piece(vocab, tok, piece, sizeof(piece), 0, true);
        if (n > 0) {
            result.append(piece, n);
            // Fast stop once a balanced top-level JSON object completes
            if (result.find('{') != std::string::npos && result.back() == '}') {
                int depth = 0;
                bool in_str = false, esc = false;
                for (char ch : result) {
                    if (esc) { esc = false; continue; }
                    if (ch == '\\' && in_str) { esc = true; continue; }
                    if (ch == '"') { in_str = !in_str; continue; }
                    if (!in_str) {
                        if (ch == '{') depth++;
                        else if (ch == '}') depth--;
                    }
                }
                if (depth == 0) break;
            }
        }

        batch = llama_batch_get_one(&tok, 1);
        if (llama_decode(ctx, batch) != 0) break;
    }

    llama_sampler_free(smpl);
    llama_free(ctx);
    return env->NewStringUTF(result.c_str());
}
