# NeonDesk 19.0 — True In-App Local LLM (Zero Termux)

Builds a standalone, signed ARM64 Android APK (`com.neondesk.lite`) with **`llama.cpp` compiled natively (`libneondesk_llama.so`)** inside NeonDesk's own foreground `LiveService`. No Termux, no localhost daemon, no CORS, and no second process for Android to kill.

## How to Build the APK Free on GitHub Actions (3 Minutes)

1. Create a new **private** GitHub repository (e.g., `neondesk-native-llm`).
2. Extract this ZIP and upload/push all files to the `main` branch (preserving `.github/workflows/build-neondesk.yml`).
3. Open the **Actions** tab on GitHub — the **Build NeonDesk Native LLM APK (ARM64)** workflow runs automatically (~4–5 min).
4. Once green, download the **`NeonDesk-19.0-native-llm-arm64`** artifact ZIP and install **`NeonDesk-19.0-native-llm-arm64.apk`** on your Android phone.

## Loading a Model Inside NeonDesk (Zero Termux)

1. Open **NeonDesk 19.0 → Quant → Setup**.
2. In the **In-App Native LLM (Zero Termux)** card at the top, either:
   - Tap **Download GGUF inside app** (`Qwen 2.5 0.5B` ~400 MB or `Qwen 2.5 1.5B` ~1.0 GB) — downloads directly from Hugging Face and loads into RAM automatically, **or**
   - Tap **Pick .gguf file** to select any `.gguf` model already on your phone.
3. Once loaded, NeonDesk remembers the model path and auto-loads it on every launch while keeping it alive inside `LiveService`.
4. All four Local LLM roles (**Pre-Trade Veto**, **Arena Structure Selector**, **News Classifier**, **Post-Mortem Coach**) run offline via JNI with badge `in-app:<model>.gguf`.
