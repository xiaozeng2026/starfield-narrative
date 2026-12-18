"""Qwen3-TTS-12Hz-1.7B-VoiceDesign 定妆样片合成（RTX 5060 / sm_120）。

只做一件事：用 VoiceDesign 的纯文本音色指令，按 .cache/voice-manifest.json 的真源文本
合成 4 版「漂泊老者」定妆样片（同读 a1-01-wake）+ 1 版无线电通告（a1-03-alarm），
原始 24 kHz WAV 写到 .cache/tts-raw/qwen-audition/。不写 public/，不改产品代码。

依赖（全部装在 .venv-tts，不进 package.json）：
  torch 2.11.0+cu128 / qwen-tts 0.1.1 / soundfile / modelscope

用法：
  .venv-tts\\Scripts\\python.exe scripts/qwen_tts_synth.py
  .venv-tts\\Scripts\\python.exe scripts/qwen_tts_synth.py --takes take-A-captain,radio-01
"""

import argparse
import gc
import json
import sys
import time
import wave
from pathlib import Path

import numpy as np
import torch
from safetensors import safe_open
from transformers import AutoConfig, AutoModel, AutoProcessor
from qwen_tts import Qwen3TTSTokenizer, Qwen3TTSModel
from qwen_tts.core.models import Qwen3TTSConfig, Qwen3TTSForConditionalGeneration, Qwen3TTSProcessor

ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = ROOT / ".cache" / "models" / "Qwen3-TTS-12Hz-1.7B-VoiceDesign"
# 阶段 2 起改用 0.6B-Base 做声线锁定（1.7B-VoiceDesign 的 4.3 GB 权重已按低资源策略删除）。
MODEL_DIR_BASE = ROOT / ".cache" / "models" / "Qwen3-TTS-12Hz-0.6B-Base"
REF_WAV = ROOT / ".cache" / "tts-raw" / "qwen-audition" / "take-A-captain.wav"
WEIGHTS = MODEL_DIR / "model.safetensors"
TOKENIZER_DIR = MODEL_DIR / "speech_tokenizer"
MANIFEST = ROOT / ".cache" / "voice-manifest.json"
OUT_DIR = ROOT / ".cache" / "tts-raw" / "qwen-audition"
REPORT = ROOT / ".cache" / "tts-raw" / "qwen-audition" / "synth-report.json"
LOCKED_DIR = ROOT / ".cache" / "tts-raw" / "locked"
LOCKED_REPORT = LOCKED_DIR / "clone-report.json"

DEVICE = "cuda:0"
DTYPE = torch.bfloat16

# 固定随机种子：同一提示词 + 同一文本在本机可复现（同 torch 版本、同 GPU）。
SEED = 20261217

# 5 条样片的音色指令逐字来自本轮任务的定妆要求，不得改写。
TAKES = [
    {
        "id": "take-A-captain",
        "clip": "a1-01-wake",
        "instruct": (
            "七十岁独自漂泊深空多年的中国年迈男船长，声音极度低沉浑厚、沙哑苍凉，"
            "声带带有明显颗粒感与疲惫气声，胸腔共鸣扎实，语速缓慢沉稳，"
            "句号之间有真实的思索停顿，像科幻电影开场独白平静陈述沉重往事，毫无播音腔。"
        ),
    },
    {
        "id": "take-B-narrator",
        "clip": "a1-01-wake",
        "instruct": (
            "六十五岁饱经风霜的中国老年男性，声音低沉温暖带烟嗓磁性，贴近话筒轻声娓娓道来，"
            "气包声自然克制，语速松弛从容，句尾略带疲惫下沉与沧桑回甘，"
            "像老电影里的经典画外音旁白。"
        ),
    },
    {
        "id": "take-C-survivor",
        "clip": "a1-01-wake",
        "instruct": (
            "七十五岁极度年迈、体力耗尽的孤船老者，男声苍老干涩、声带轻微沙哑颤抖，"
            "夹杂克制的呼气感与低沉叹息，语速极慢、一字一句仿佛隔着漫长岁月，"
            "冷静中透出深沉的荒凉与宿命感。"
        ),
    },
    {
        "id": "take-D-ranger",
        "clip": "a1-01-wake",
        "instruct": (
            "六十八岁中国老年男性，嗓音粗粝如砂纸、基频极低沉稳，不煽情不喊叫，"
            "用最冷静克制、略带倦意和沙哑的陈述语气讲出残酷事实，"
            "富有纪录片与硬核科幻电影独白的压迫力与分量感。"
        ),
    },
    {
        "id": "radio-01",
        "clip": "a1-03-alarm",
        "instruct": (
            "冰冷、克制、毫无感情色彩的星际官方管理局男性自动播报员，"
            "发音标准清晰，语速平稳机械，带有冷漠的公文通告压迫感。"
        ),
    },
]


SAFETENSORS_DTYPES = {
    "F64": torch.float64,
    "F32": torch.float32,
    "F16": torch.float16,
    "BF16": torch.bfloat16,
    "I64": torch.int64,
    "I32": torch.int32,
    "I16": torch.int16,
    "I8": torch.int8,
    "U8": torch.uint8,
    "BOOL": torch.bool,
}


def iter_safetensors(path: Path):
    """逐 tensor 流式读取 safetensors，完全不 mmap 整个文件。

    本机 C 盘只剩约 3 GB 余量、页面文件无法扩展，`safe_open` 一次性映射 3.66 GB
    会间歇性报 `OSError: 页面文件太小 (os error 1455)`。按 safetensors 头部记录的
    data_offsets 逐块 seek+read，CPU 峰值只有一个张量。
    """
    with open(path, "rb") as handle:
        header_len = int.from_bytes(handle.read(8), "little")
        header = json.loads(handle.read(header_len).decode("utf8"))
        data_start = 8 + header_len
        for name, meta in header.items():
            if name == "__metadata__":
                continue
            begin, end = meta["data_offsets"]
            handle.seek(data_start + begin)
            raw = bytearray(handle.read(end - begin))
            dtype = SAFETENSORS_DTYPES[meta["dtype"]]
            tensor = torch.frombuffer(raw, dtype=torch.uint8).view(dtype)
            yield name, tensor.reshape(meta["shape"])


def load_model() -> Qwen3TTSModel:
    """低内存加载：meta 建骨架 → GPU 上空分配 → 逐 tensor 从 safetensors 拷入。

    本机 16 GB 物理内存、C 盘仅剩约 3 GB 页面文件余量，transformers 默认的
    `from_pretrained` 会把 3.66 GB 权重整片读进 CPU 内存，实测两次都以
    `OSError: 页面文件太小 (os error 1455)` / `0xC0000005` 崩溃。
    逐 tensor 拷贝把 CPU 峰值压到单个张量（最大约 620 MB），可稳定加载。
    """
    if not WEIGHTS.exists():
        raise SystemExit(f"[FAIL] 权重文件不存在: {WEIGHTS}")

    AutoConfig.register("qwen3_tts", Qwen3TTSConfig)
    AutoModel.register(Qwen3TTSConfig, Qwen3TTSForConditionalGeneration)
    AutoProcessor.register(Qwen3TTSConfig, Qwen3TTSProcessor)

    t0 = time.perf_counter()
    config = AutoConfig.from_pretrained(str(MODEL_DIR), local_files_only=True)
    config._attn_implementation = "sdpa"

    with torch.device("meta"):
        model = Qwen3TTSForConditionalGeneration(config)
    # config.json 未写 torch_dtype，meta 骨架默认 float32；先转 bf16 再在 GPU 上分配，
    # 否则会按 float32 占掉约 7.3 GiB 显存并 OOM。
    model.to(dtype=DTYPE)
    model.to_empty(device=DEVICE)

    named = {**dict(model.named_parameters()), **dict(model.named_buffers())}
    file_keys = []
    with torch.no_grad():
        try:
            with safe_open(str(WEIGHTS), framework="pt") as handle:
                file_keys = list(handle.keys())
                for key in file_keys:
                    named[key].copy_(handle.get_tensor(key).to(DEVICE))
        except OSError as err:
            # 本机 C 盘仅剩约 3 GB、页面文件无法扩展，一次性 mmap 3.66 GB 会间歇报
            # `os error 1455`；此时退回逐 tensor 流式读取（CPU 峰值只有一个张量）。
            print(f"[warn] mmap 读取失败（{err}），改用流式逐 tensor 读取")
            file_keys = []
            for key, tensor in iter_safetensors(WEIGHTS):
                file_keys.append(key)
                named[key].copy_(tensor.to(DEVICE))

    missing = [k for k in dict(model.named_parameters()) if k not in set(file_keys)]
    if missing:
        raise SystemExit(f"[FAIL] 权重缺参数 key: {missing[:5]}")
    # 两个 RoPE 的 inv_freq 是非持久 buffer，权重文件里本来就没有；meta 初始化后 to_empty
    # 得到的是未初始化内存，必须按各自 config 重新计算，否则生成音频会直接崩坏。
    reinit = 0
    for module in model.modules():
        if hasattr(module, "rope_init_fn") and hasattr(module, "config"):
            inv_freq, attention_scaling = module.rope_init_fn(module.config, torch.device(DEVICE))
            module.register_buffer("inv_freq", inv_freq, persistent=False)
            module.original_inv_freq = module.inv_freq
            module.attention_scaling = attention_scaling
            reinit += 1
    print(f"已按 config 重建 RoPE inv_freq: {reinit} 处")
    model.eval()

    tokenizer = Qwen3TTSTokenizer.from_pretrained(
        str(TOKENIZER_DIR), device_map=DEVICE, dtype=DTYPE, local_files_only=True
    )
    model.load_speech_tokenizer(tokenizer)

    generate_defaults = json.loads((MODEL_DIR / "generation_config.json").read_text("utf8"))
    model.load_generate_config(generate_defaults)
    processor = AutoProcessor.from_pretrained(
        str(MODEL_DIR), fix_mistral_regex=True, local_files_only=True
    )

    torch.cuda.synchronize()
    print(f"模型加载: {time.perf_counter() - t0:.1f}s（流式逐 tensor，{len(file_keys)} 个权重）")
    print(f"显存占用: {torch.cuda.memory_allocated() / 1024**2:.0f} MiB")
    print(f"supported_languages: {model.get_supported_languages()}")
    return Qwen3TTSModel(model=model, processor=processor, generate_defaults=generate_defaults)


def write_wav(path: Path, samples: np.ndarray, sample_rate: int) -> None:
    pcm = np.clip(np.asarray(samples, dtype=np.float32), -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(sample_rate)
        f.writeframes(pcm16.tobytes())


def load_base_model() -> Qwen3TTSModel:
    """0.6B-Base：常规 from_pretrained。权重约 1.3 GB，内存不再需要流式加载。"""
    if not (MODEL_DIR_BASE / "model.safetensors").exists():
        raise SystemExit(f"[FAIL] 0.6B-Base 权重不存在: {MODEL_DIR_BASE}")
    t0 = time.perf_counter()
    model = Qwen3TTSModel.from_pretrained(
        str(MODEL_DIR_BASE),
        device_map=DEVICE,
        dtype=DTYPE,
        low_cpu_mem_usage=True,
        attn_implementation="sdpa",
        local_files_only=True,
    )
    torch.cuda.synchronize()
    print(
        f"0.6B-Base 加载: {time.perf_counter() - t0:.1f}s，"
        f"显存 {torch.cuda.memory_allocated() / 1024**2:.0f} MiB"
    )
    return model


def cmd_clone(argv: list[str]) -> None:
    """用 take-A-captain 母音锁声线，合成指定 clip 的 WAV（0.6B-Base + voice clone）。"""
    parser = argparse.ArgumentParser(prog="qwen_tts_synth.py clone")
    parser.add_argument("--ids", default="a1-01-wake,b2-05b-silence,ending-third")
    parser.add_argument("--ref-id", default="a1-01-wake", help="母音对应的真源 clip id（提供 ref_text）")
    parser.add_argument("--ref-wav", default=str(REF_WAV))
    parser.add_argument("--out-dir", default=str(LOCKED_DIR))
    parser.add_argument("--temperature", type=float, default=0.9)
    parser.add_argument("--top-k", type=int, default=50)
    parser.add_argument("--top-p", type=float, default=1.0)
    parser.add_argument("--repetition-penalty", type=float, default=1.05)
    parser.add_argument("--max-new-tokens", type=int, default=4096)
    args = parser.parse_args(argv)

    ref_wav = Path(args.ref_wav)
    if not ref_wav.exists():
        raise SystemExit(f"[FAIL] 母音不存在: {ref_wav}")

    manifest = json.loads(MANIFEST.read_text("utf8"))
    by_id = {clip["id"]: clip for clip in manifest["clips"]}
    ref_clip = by_id[args.ref_id]

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    model = load_base_model()

    t_prompt = time.perf_counter()
    prompt = model.create_voice_clone_prompt(
        ref_audio=str(ref_wav),
        ref_text=ref_clip["text"],
        x_vector_only_mode=False,
    )
    print(
        f"声线锁定: {ref_wav.name} + {args.ref_id} 原文 {ref_clip['chars']} 字符，"
        f"耗时 {time.perf_counter() - t_prompt:.1f}s"
    )

    rows = []
    for clip_id in args.ids.split(","):
        clip = by_id[clip_id]
        text = clip.get("spokenText") or clip["text"]

        torch.manual_seed(SEED)
        torch.cuda.manual_seed_all(SEED)
        torch.cuda.reset_peak_memory_stats()

        t0 = time.perf_counter()
        wavs, sample_rate = model.generate_voice_clone(
            text=text,
            language="chinese",
            voice_clone_prompt=prompt,
            do_sample=True,
            temperature=args.temperature,
            top_k=args.top_k,
            top_p=args.top_p,
            repetition_penalty=args.repetition_penalty,
            max_new_tokens=args.max_new_tokens,
        )
        torch.cuda.synchronize()
        elapsed = time.perf_counter() - t0

        samples = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
        duration = len(samples) / sample_rate
        peak_mib = torch.cuda.max_memory_allocated() / 1024**2
        path = out_dir / f"{clip_id}.wav"
        write_wav(path, samples, sample_rate)

        rows.append(
            {
                "id": clip_id,
                "chars": clip["chars"],
                "sample_rate": sample_rate,
                "duration_s": round(duration, 2),
                "synth_s": round(elapsed, 2),
                "rtf": round(elapsed / duration, 3) if duration else None,
                "peak_cuda_mem_mib": round(peak_mib, 1),
                "wav": str(path),
            }
        )
        print(
            f"{clip_id:<18} {duration:5.2f}s @ {sample_rate} Hz  合成 {elapsed:5.2f}s  "
            f"RTF {elapsed / duration if duration else 0:.3f}  峰值显存 {peak_mib:.0f} MiB"
        )

        gc.collect()
        torch.cuda.empty_cache()

    (out_dir / "clone-report.json").write_text(
        json.dumps(
            {
                "model": str(MODEL_DIR_BASE),
                "ref_wav": str(ref_wav),
                "ref_id": args.ref_id,
                "ref_chars": ref_clip["chars"],
                "x_vector_only_mode": False,
                "seed": SEED,
                "torch": torch.__version__,
                "device": torch.cuda.get_device_name(0),
                "generation": {
                    "language": "chinese",
                    "do_sample": True,
                    "temperature": args.temperature,
                    "top_k": args.top_k,
                    "top_p": args.top_p,
                    "repetition_penalty": args.repetition_penalty,
                    "max_new_tokens": args.max_new_tokens,
                },
                "rows": rows,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        "utf8",
    )
    print(f"\n报告: {out_dir / 'clone-report.json'}")


def main() -> None:
    if sys.argv[1:2] == ["clone"]:
        cmd_clone(sys.argv[2:])
        return

    parser = argparse.ArgumentParser(description="Qwen3-TTS VoiceDesign 定妆样片合成")
    parser.add_argument("--takes", default="", help="逗号分隔的 take id，默认全部 5 条")
    parser.add_argument("--temperature", type=float, default=0.9)
    parser.add_argument("--top-k", type=int, default=50)
    parser.add_argument("--top-p", type=float, default=1.0)
    parser.add_argument("--repetition-penalty", type=float, default=1.05)
    parser.add_argument("--max-new-tokens", type=int, default=4096)
    args = parser.parse_args()

    manifest = json.loads(MANIFEST.read_text("utf8"))
    by_id = {clip["id"]: clip for clip in manifest["clips"]}

    wanted = [t for t in TAKES if not args.takes or t["id"] in args.takes.split(",")]
    if not wanted:
        raise SystemExit(f"[FAIL] 没有匹配的 take: {args.takes}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    model = load_model()

    rows = []
    for take in wanted:
        clip = by_id[take["clip"]]
        text = clip.get("spokenText") or clip["text"]

        torch.manual_seed(SEED)
        torch.cuda.manual_seed_all(SEED)
        torch.cuda.reset_peak_memory_stats()

        t0 = time.perf_counter()
        wavs, sample_rate = model.generate_voice_design(
            text=text,
            instruct=take["instruct"],
            language="chinese",
            do_sample=True,
            temperature=args.temperature,
            top_k=args.top_k,
            top_p=args.top_p,
            repetition_penalty=args.repetition_penalty,
            max_new_tokens=args.max_new_tokens,
        )
        torch.cuda.synchronize()
        elapsed = time.perf_counter() - t0

        samples = np.asarray(wavs[0], dtype=np.float32).reshape(-1)
        duration = len(samples) / sample_rate
        peak_mib = torch.cuda.max_memory_allocated() / 1024**2
        path = OUT_DIR / f"{take['id']}.wav"
        write_wav(path, samples, sample_rate)

        rows.append(
            {
                "id": take["id"],
                "clip": take["clip"],
                "chars": clip["chars"],
                "sample_rate": sample_rate,
                "duration_s": round(duration, 2),
                "synth_s": round(elapsed, 2),
                "rtf": round(elapsed / duration, 3) if duration else None,
                "peak_cuda_mem_mib": round(peak_mib, 1),
                "wav": str(path),
            }
        )
        print(
            f"{take['id']:<16} {duration:5.2f}s @ {sample_rate} Hz  合成 {elapsed:5.2f}s  "
            f"RTF {elapsed / duration if duration else 0:.3f}  峰值显存 {peak_mib:.0f} MiB"
        )

    total_peak = torch.cuda.max_memory_allocated() / 1024**2
    REPORT.write_text(
        json.dumps(
            {
                "model": str(MODEL_DIR),
                "seed": SEED,
                "torch": torch.__version__,
                "device": torch.cuda.get_device_name(0),
                "generation": {
                    "language": "chinese",
                    "do_sample": True,
                    "temperature": args.temperature,
                    "top_k": args.top_k,
                    "top_p": args.top_p,
                    "repetition_penalty": args.repetition_penalty,
                    "max_new_tokens": args.max_new_tokens,
                },
                "rows": rows,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        "utf8",
    )
    print(f"\n峰值显存（最后一次）: {total_peak:.0f} MiB")
    print(f"报告: {REPORT}")


if __name__ == "__main__":
    main()
