#!/usr/bin/env python3
"""
ClippaClippa v2 — Multi-Engine Local Transcription & Speaker Diarization Worker
Supports:
  - faster-whisper (large-v3-turbo / large-v3) + Silero VAD + word timestamps
  - litagin/anime-whisper (Hugging Face transformers, optimized for JP VTuber/anime speech)
  - insanely-fast-whisper (legacy batched transformers runner)
  - Speaker Diarization:
      * pyannote.audio (community-1 / 3.1) when HF token is provided or cached
      * Local zero-token acoustic embedding clustering (MFCC/Mel + cosine Ward/avg clustering)
"""

import argparse
import json
import math
import os
import sys
import wave
import struct


def load_wav_mono_f32(wav_path):
    with wave.open(wav_path, "rb") as wf:
        sr = wf.getframerate()
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)
    if sw != 2:
        raise RuntimeError(f"Expected 16-bit PCM WAV, got {sw * 8}-bit")
    total = nframes * ch
    samples = struct.unpack(f"<{total}h", raw)
    if ch > 1:
        mono = [samples[i] / 32768.0 for i in range(0, total, ch)]
    else:
        mono = [s / 32768.0 for s in samples]
    return mono, sr


def format_srt_time(sec):
    ms = max(0, int(round(sec * 1000.0)))
    h = ms // 3600000
    ms %= 3600000
    m = ms // 60000
    ms %= 60000
    s = ms // 1000
    ms %= 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_srt(chunks, srt_path):
    lines = []
    for idx, ch in enumerate(chunks, 1):
        ts = ch.get("timestamp") or [0.0, 1.0]
        t0 = float(ts[0] or 0.0)
        t1 = float(ts[1] if len(ts) > 1 and ts[1] is not None else t0 + 1.5)
        txt = (ch.get("text") or "").strip()
        if not txt:
            continue
        spk = ch.get("speaker")
        if spk:
            txt = f"[{spk}] {txt}"
        lines.append(f"{idx}\n{format_srt_time(t0)} --> {format_srt_time(t1)}\n{txt}\n")
    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


def split_words_into_chunks(words, max_words=8, max_gap=0.85, max_dur=4.8):
    if not words:
        return []
    if max_words <= 0:
        max_words = 999
    out = []
    cur = []
    for w in words:
        txt = (w.get("text") or "").strip()
        if not txt:
            continue
        if cur:
            prev = cur[-1]
            gap = float(w["start"]) - float(prev["end"])
            dur = float(w["end"]) - float(cur[0]["start"])
            prev_txt = (prev.get("text") or "").strip()
            sentence_end = prev_txt.endswith((".", "!", "?", "。", "！", "？"))
            spk_change = w.get("speaker") and prev.get("speaker") and w["speaker"] != prev["speaker"]
            if len(cur) >= max_words or gap > max_gap or dur > max_dur or sentence_end or spk_change:
                out.append({
                    "timestamp": [round(float(cur[0]["start"]), 3), round(float(cur[-1]["end"]), 3)],
                    "text": " ".join(x["text"].strip() for x in cur).replace("  ", " ").strip(),
                    **({"speaker": cur[0]["speaker"]} if cur[0].get("speaker") else {}),
                })
                cur = []
        cur.append(w)
    if cur:
        out.append({
            "timestamp": [round(float(cur[0]["start"]), 3), round(float(cur[-1]["end"]), 3)],
            "text": " ".join(x["text"].strip() for x in cur).replace("  ", " ").strip(),
            **({"speaker": cur[0]["speaker"]} if cur[0].get("speaker") else {}),
        })
    return out


def transcribe_faster_whisper(wav_path, model_name, opts):
    from faster_whisper import WhisperModel

    dev_req = str(opts.get("device", "0")).strip().lower()
    use_cuda = dev_req != "cpu"
    device = "cuda" if use_cuda else "cpu"
    compute_type = "float16" if use_cuda else "int8"

    try:
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
    except Exception:
        if use_cuda:
            model = WhisperModel(model_name, device="cuda", compute_type="int8_float16")
        else:
            model = WhisperModel(model_name, device="cpu", compute_type="int8")

    lang = (opts.get("lang") or "").strip().lower()
    if not lang or lang == "auto":
        lang = None
    task = "translate" if opts.get("translate") else "transcribe"
    vad = bool(opts.get("vad_filter", True))
    want_words = bool(opts.get("word_timestamps", True))
    prompt = (opts.get("initial_prompt") or "").strip() or None

    kwargs = {
        "language": lang,
        "task": task,
        "beam_size": 5,
        "vad_filter": vad,
        "word_timestamps": want_words,
        "condition_on_previous_text": True,
    }
    if vad:
        kwargs["vad_parameters"] = {"min_silence_duration_ms": 380, "speech_pad_ms": 180}
    if prompt:
        kwargs["initial_prompt"] = prompt

    seg_iter, _info = model.transcribe(wav_path, **kwargs)
    chunks = []
    words = []
    for seg in seg_iter:
        t = (seg.text or "").strip()
        if not t:
            continue
        chunks.append({
            "timestamp": [round(float(seg.start), 3), round(float(seg.end), 3)],
            "text": t,
        })
        if want_words and getattr(seg, "words", None):
            for w in seg.words:
                wt = (w.word or "").strip()
                if not wt:
                    continue
                words.append({
                    "start": round(float(w.start), 3),
                    "end": round(float(w.end), 3),
                    "text": wt,
                })
    return chunks, words


def transcribe_transformers_whisper(wav_path, model_id, opts):
    import torch
    from transformers import pipeline

    dev_req = str(opts.get("device", "0")).strip().lower()
    use_cuda = dev_req != "cpu" and torch.cuda.is_available()
    device = 0 if use_cuda else -1
    dtype = torch.float16 if use_cuda else torch.float32

    pipe = pipeline(
        "automatic-speech-recognition",
        model=model_id,
        torch_dtype=dtype,
        device=device,
    )

    lang = (opts.get("lang") or "").strip().lower()
    gen_kwargs = {}
    if "anime-whisper" in model_id.lower():
        # Anime-whisper performs best with clean Japanese decoding and no forced initial prompt
        gen_kwargs["language"] = "ja"
        gen_kwargs["task"] = "transcribe"
        gen_kwargs["no_repeat_ngram_size"] = 5
    else:
        if lang and lang != "auto":
            gen_kwargs["language"] = lang
        gen_kwargs["task"] = "translate" if opts.get("translate") else "transcribe"

    res = pipe(
        wav_path,
        chunk_length_s=28,
        batch_size=max(1, min(16, int(opts.get("batch_size", 8)))),
        return_timestamps=True,
        generate_kwargs=gen_kwargs,
    )

    chunks = []
    for ch in res.get("chunks") or []:
        t = (ch.get("text") or "").strip()
        if not t:
            continue
        ts = ch.get("timestamp") or (0.0, 2.0)
        t0 = float(ts[0] if ts[0] is not None else 0.0)
        t1 = float(ts[1] if len(ts) > 1 and ts[1] is not None else t0 + 2.0)
        chunks.append({"timestamp": [round(t0, 3), round(t1, 3)], "text": t})
    return chunks, []


def run_pyannote_diarization(wav_path, opts):
    import torch
    from pyannote.audio import Pipeline

    token = (opts.get("hf_token") or os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_HUB_TOKEN") or "").strip()
    if not token:
        return None

    pipeline_obj = None
    for model_id in ("pyannote/speaker-diarization-community-1", "pyannote/speaker-diarization-3.1"):
        try:
            try:
                pipeline_obj = Pipeline.from_pretrained(model_id, token=token)
            except TypeError:
                pipeline_obj = Pipeline.from_pretrained(model_id, use_auth_token=token)
            if pipeline_obj is not None:
                break
        except Exception:
            continue
    if pipeline_obj is None:
        return None

    dev_req = str(opts.get("device", "0")).strip().lower()
    if dev_req != "cpu" and torch.cuda.is_available():
        pipeline_obj.to(torch.device("cuda"))

    call_kw = {}
    min_spk = int(opts.get("min_speakers") or 0)
    max_spk = int(opts.get("max_speakers") or 0)
    if min_spk > 0:
        call_kw["min_speakers"] = min_spk
    if max_spk > 0:
        call_kw["max_speakers"] = max_spk

    diar = pipeline_obj(wav_path, **call_kw)
    annotation = getattr(diar, "speaker_diarization", diar)
    turns = []
    for turn, _, spk in annotation.itertracks(yield_label=True):
        turns.append((float(turn.start), float(turn.end), str(spk)))
    return turns


def run_local_acoustic_clustering(wav_path, chunks, opts):
    """
    Zero-token local multi-speaker voice clustering using PyTorch spectral log-Mel + pitch/energy
    embeddings and cosine agglomerative clustering.
    """
    if len(chunks) < 2:
        return [(0.0, 1e9, "SPEAKER_00")]

    import torch

    mono, sr = load_wav_mono_f32(wav_path)
    if not mono:
        return []
    sig = torch.tensor(mono, dtype=torch.float32)

    # Build 24 triangular Mel-like log-frequency bands over rfft(512)
    n_fft = 512
    hop = 160
    win = torch.hann_window(n_fft)
    n_bins = n_fft // 2 + 1
    n_bands = 24
    # Log-spaced bin edges from 85 Hz to 7600 Hz
    f_min, f_max = 85.0, min(7600.0, sr * 0.48)
    edges_hz = [f_min * ((f_max / f_min) ** (i / n_bands)) for i in range(n_bands + 1)]
    edges_bin = [max(1, min(n_bins - 1, int(round(f * n_fft / sr)))) for f in edges_hz]

    feats = []
    valid_indices = []
    for idx, ch in enumerate(chunks):
        ts = ch.get("timestamp") or [0.0, 0.0]
        s0 = max(0, int(float(ts[0] or 0.0) * sr))
        s1 = min(len(sig), int(float(ts[1] or (float(ts[0] or 0.0) + 0.5)) * sr))
        seg = sig[s0:s1]
        if seg.numel() < n_fft:
            continue
        spec = torch.stft(seg, n_fft=n_fft, hop_length=hop, window=win, return_complex=True).abs().pow(2.0)
        # Filter to voiced frames (top 65% frame energy)
        frame_e = spec.sum(dim=0)
        thresh = torch.quantile(frame_e, 0.35)
        voiced = spec[:, frame_e >= thresh]
        if voiced.shape[1] < 2:
            voiced = spec
        band_vals = []
        for b in range(n_bands):
            b0 = edges_bin[b]
            b1 = max(b0 + 1, edges_bin[b + 1])
            band_vals.append(torch.log1p(voiced[b0:b1, :].mean(dim=0)))
        mat = torch.stack(band_vals, dim=0)  # [24, T]
        mean_v = mat.mean(dim=1)
        std_v = mat.std(dim=1, unbiased=False)
        # Spectral centroid & pitch proxy (low vs mid energy ratio)
        centroid = (torch.arange(n_bins, dtype=torch.float32).unsqueeze(1) * voiced).sum(dim=0) / (voiced.sum(dim=0) + 1e-6)
        c_mean = centroid.mean().unsqueeze(0) / n_bins
        c_std = centroid.std(unbiased=False).unsqueeze(0) / n_bins
        vec = torch.cat([mean_v, std_v * 0.5, c_mean * 2.5, c_std * 1.5], dim=0)
        vec = vec - vec.mean()
        norm = vec.norm() + 1e-8
        feats.append(vec / norm)
        valid_indices.append(idx)

    if len(feats) < 2:
        return [(0.0, 1e9, "SPEAKER_00")]

    X = torch.stack(feats, dim=0)  # [N, D]
    sim = torch.matmul(X, X.T).clamp(-1.0, 1.0)
    dist = 1.0 - sim

    min_k = max(1, int(opts.get("min_speakers") or 1))
    max_k = int(opts.get("max_speakers") or 6)
    max_k = max(min_k, min(max_k, len(feats)))

    # Agglomerative average-linkage clustering tracking merge distances
    clusters = [[i] for i in range(len(feats))]
    history = []  # (k, labels)
    while len(clusters) > 1:
        k = len(clusters)
        if min_k <= k <= max_k:
            labels = [0] * len(feats)
            for ci, members in enumerate(clusters):
                for m in members:
                    labels[m] = ci
            history.append((k, labels))
        best_d = 1e9
        best_pair = (0, 1)
        for i in range(len(clusters)):
            ci = clusters[i]
            for j in range(i + 1, len(clusters)):
                cj = clusters[j]
                d = float(dist[ci][:, cj].mean().item())
                if d < best_d:
                    best_d = d
                    best_pair = (i, j)
        if best_d > 0.42 and len(clusters) <= max_k and len(clusters) >= min_k:
            # Stop merging clearly distinct voices unless forced by min_k
            pass
        i, j = best_pair
        clusters[i] = clusters[i] + clusters[j]
        clusters.pop(j)

    if min_k <= 1:
        history.append((1, [0] * len(feats)))

    # Pick k maximizing silhouette score (prefer k=2+ only if voices are clearly distinct)
    best_labels = history[-1][1]
    best_score = -1.0
    for k, labels in history:
        if k == 1:
            score = 0.14  # Threshold: multi-speaker must beat 0.14 silhouette to split
        else:
            s_vals = []
            for idx_i in range(len(feats)):
                li = labels[idx_i]
                same = [j for j in range(len(feats)) if j != idx_i and labels[j] == li]
                a = float(dist[idx_i, same].mean().item()) if same else 0.0
                b = 1e9
                for other_c in range(k):
                    if other_c == li:
                        continue
                    others = [j for j in range(len(feats)) if labels[j] == other_c]
                    if others:
                        d_oc = float(dist[idx_i, others].mean().item())
                        if d_oc < b:
                            b = d_oc
                denom = max(a, b, 1e-6)
                s_vals.append((b - a) / denom)
            score = sum(s_vals) / max(1, len(s_vals))
        if score > best_score:
            best_score = score
            best_labels = labels

    # Relabel speakers in order of first appearance -> SPEAKER_00, SPEAKER_01, ...
    remap = {}
    next_id = 0
    turns = []
    for pos, ch_idx in enumerate(valid_indices):
        raw_c = best_labels[pos]
        if raw_c not in remap:
            remap[raw_c] = f"SPEAKER_{next_id:02d}"
            next_id += 1
        ts = chunks[ch_idx].get("timestamp") or [0.0, 0.0]
        turns.append((float(ts[0] or 0.0), float(ts[1] or 0.0), remap[raw_c]))
    return turns


def assign_speakers(items, turns, key_start="start", key_end="end"):
    if not turns:
        return set()
    seen = set()
    for it in items:
        if "timestamp" in it:
            t0 = float(it["timestamp"][0] or 0.0)
            t1 = float(it["timestamp"][1] if len(it["timestamp"]) > 1 and it["timestamp"][1] is not None else t0 + 0.5)
        else:
            t0 = float(it.get(key_start, 0.0))
            t1 = float(it.get(key_end, t0 + 0.2))
        best_spk = None
        best_ov = 0.0
        for s0, s1, spk in turns:
            ov = min(t1, s1) - max(t0, s0)
            if ov > best_ov:
                best_ov = ov
                best_spk = spk
        if best_spk is None:
            # Nearest turn fallback
            mid = 0.5 * (t0 + t1)
            best_dist = 1e9
            for s0, s1, spk in turns:
                d = 0.0 if s0 <= mid <= s1 else min(abs(mid - s0), abs(mid - s1))
                if d < best_dist:
                    best_dist = d
                    best_spk = spk
        if best_spk:
            it["speaker"] = best_spk
            seen.add(best_spk)
    return seen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wav", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--options", required=True)
    args = ap.parse_args()

    with open(args.options, "r", encoding="utf-8") as f:
        opts = json.load(f)

    engine = (opts.get("engine") or "faster_whisper_turbo").strip().lower()
    range_offset_sec = max(0.0, float(opts.get("range_start_ms") or 0) / 1000.0)

    if engine == "faster_whisper_turbo":
        chunks, words = transcribe_faster_whisper(args.wav, "large-v3-turbo", opts)
    elif engine == "faster_whisper_v3":
        chunks, words = transcribe_faster_whisper(args.wav, "large-v3", opts)
    elif engine == "anime_whisper":
        chunks, words = transcribe_transformers_whisper(args.wav, "litagin/anime-whisper", opts)
    elif engine == "insanely_fast_whisper":
        chunks, words = transcribe_transformers_whisper(args.wav, "openai/whisper-large-v3", opts)
    else:
        chunks, words = transcribe_faster_whisper(args.wav, "large-v3-turbo", opts)

    diarizer_used = "none"
    seen_speakers = set()
    if opts.get("diarize", True) and chunks:
        mode = (opts.get("diarize_mode") or "auto").strip().lower()
        turns = None
        if mode in ("auto", "pyannote"):
            try:
                turns = run_pyannote_diarization(args.wav, opts)
                if turns:
                    diarizer_used = "pyannote"
            except Exception:
                turns = None
        if not turns and mode in ("auto", "local_cluster"):
            try:
                turns = run_local_acoustic_clustering(args.wav, chunks, opts)
                if turns:
                    diarizer_used = "local_cluster"
            except Exception:
                turns = None
        if turns:
            if words:
                seen_speakers |= assign_speakers(words, turns)
            seen_speakers |= assign_speakers(chunks, turns)

    # Re-chunk using word timestamps & speaker boundaries for punchy VTuber captions
    max_words = int(opts.get("max_words_per_line") or 0)
    if words and max_words > 0:
        chunks = split_words_into_chunks(words, max_words=max_words)

    # Apply loop/range start offset back to timeline time
    if range_offset_sec > 0.0:
        for ch in chunks:
            ts = ch.get("timestamp") or [0.0, 0.0]
            ch["timestamp"] = [round(float(ts[0] or 0.0) + range_offset_sec, 3), round(float(ts[1] or 0.0) + range_offset_sec, 3)]
        for w in words:
            w["start"] = round(float(w["start"]) + range_offset_sec, 3)
            w["end"] = round(float(w["end"]) + range_offset_sec, 3)

    # Normalize speaker IDs in order of appearance
    remap = {}
    for ch in chunks:
        sp = ch.get("speaker")
        if sp:
            if sp not in remap:
                remap[sp] = f"SPEAKER_{len(remap):02d}"
            ch["speaker"] = remap[sp]
    for w in words:
        sp = w.get("speaker")
        if sp and sp in remap:
            w["speaker"] = remap[sp]

    export_srt_path = (opts.get("export_srt_path") or "").strip()
    if export_srt_path:
        write_srt(chunks, export_srt_path)

    payload = {
        "engine": engine,
        "diarizer": diarizer_used,
        "speaker_count": len(remap),
        "chunks": chunks,
        "words": words,
    }
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.stderr.write(f"Transcription error: {exc}\n")
        sys.exit(1)
