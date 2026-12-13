// صفحة تجربة «سمّعي والبرنامج ينبّهكِ» — التحليل كله داخل الجهاز، والصوت لا يُرسل لأي مكان
import { pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

let asr = null;
let loaded = "";

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === "load") {
      if (loaded !== m.model) {
        asr = null;
        asr = await pipeline("automatic-speech-recognition", m.model, {
          dtype: "q8",
          progress_callback: (p) => self.postMessage({ type: "progress", p }),
        });
        loaded = m.model;
      }
      self.postMessage({ type: "ready" });
    }
    if (m.type === "run") {
      const t0 = performance.now();
      const long = m.audio.length > 16000 * 29;
      const base = long ? { chunk_length_s: 30, stride_length_s: 5 } : {};
      let out;
      try {
        out = await asr(m.audio, { ...base, language: "arabic", task: "transcribe" });
      } catch (_) {
        // بعض النماذج المدرَّبة على العربية فقط لا تقبل تحديد اللغة
        out = await asr(m.audio, base);
      }
      self.postMessage({ type: "result", text: out.text || "", ms: Math.round(performance.now() - t0) });
    }
  } catch (err) {
    self.postMessage({ type: "error", message: String((err && err.message) || err) });
  }
};
