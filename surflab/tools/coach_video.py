#!/usr/bin/env python3
"""coach_video: turn a coach's video analysis into text + evidence stills.

Everything runs locally; nothing is uploaded.
  1. metadata (ffprobe)
  2. audio: lossless copy of the soundtrack + 16 kHz mono WAV for transcription
  3. transcript with word timings (faster-whisper), as JSON, SRT and timestamped text
  4. freeze-frames (where the coach pauses the clip to talk or draw) and scene cuts (ffmpeg)
     -> a still at the start and end of each freeze, and just after each cut
  5. the Studio video-stills kit (vidstills.py) for sharp, distinct stills across the video
  6. TIMELINE.md: transcript segments interleaved with the stills that fall in them

Usage: coach_video.py VIDEO OUT [--vidstills PATH/TO/vidstills.py] [--model large-v3-turbo]
"""
import argparse, json, re, subprocess, sys, time
from pathlib import Path


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kw)


def fmt(t):
    t = max(0.0, float(t)); m, s = divmod(t, 60)
    return f"{int(m):02d}:{s:05.2f}"


def probe(video):
    r = run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(video)])
    return json.loads(r.stdout)


def extract_audio(video, out, meta):
    a = [s for s in meta["streams"] if s.get("codec_type") == "audio"]
    if not a:
        print("no audio stream", flush=True); return None
    codec = a[0].get("codec_name")
    ext = {"aac": "m4a", "alac": "m4a", "mp3": "mp3", "opus": "opus", "vorbis": "ogg"}.get(codec, "mka")
    orig = out / f"audio_original.{ext}"
    run(["ffmpeg", "-y", "-v", "error", "-i", str(video), "-vn", "-map", "0:a:0", "-c:a", "copy", str(orig)])
    wav = out / "audio_16k_mono.wav"
    run(["ffmpeg", "-y", "-v", "error", "-i", str(video), "-vn", "-map", "0:a:0", "-ac", "1", "-ar", "16000", str(wav)])
    return wav


def transcribe(wav, out, model_name, language):
    from faster_whisper import WhisperModel
    t0 = time.time()
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segs, info = model.transcribe(str(wav), language=language, beam_size=5, word_timestamps=True,
                                  vad_filter=True, condition_on_previous_text=False)
    rows = []
    for s in segs:
        rows.append(dict(start=round(s.start, 2), end=round(s.end, 2), text=s.text.strip(),
                         avg_logprob=round(s.avg_logprob, 3), no_speech_prob=round(s.no_speech_prob, 3),
                         words=[dict(w=w.word, s=round(w.start, 2), e=round(w.end, 2), p=round(w.probability, 3)) for w in (s.words or [])]))
        print(f"  [{fmt(s.start)}] {s.text.strip()}", flush=True)
    (out / "transcript.json").write_text(json.dumps(dict(model=model_name, language=info.language,
        language_probability=round(info.language_probability, 3), duration=info.duration, segments=rows), indent=1))
    with open(out / "transcript.txt", "w") as f:
        for r in rows:
            low = " [unclear]" if r["avg_logprob"] < -1.0 else ""
            f.write(f"[{fmt(r['start'])}–{fmt(r['end'])}]{low} {r['text']}\n")
    with open(out / "transcript.srt", "w") as f:
        for i, r in enumerate(rows, 1):
            ts = lambda t: f"{int(t//3600):02d}:{int(t%3600//60):02d}:{int(t%60):02d},{int(round(t%1*1000)) % 1000:03d}"
            f.write(f"{i}\n{ts(r['start'])} --> {ts(r['end'])}\n{r['text']}\n\n")
    print(f"transcribed {len(rows)} segments in {time.time()-t0:.0f}s", flush=True)
    return rows


def detect_events(video):
    """Freeze segments and scene cuts, from ffmpeg filters."""
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", str(video), "-map", "0:v:0", "-vf",
                        "freezedetect=n=0.003:d=0.7,select='gt(scene,0.30)',showinfo", "-f", "null", "-"],
                       text=True, capture_output=True)
    log = r.stderr
    starts = [float(x) for x in re.findall(r"freeze_start: ([\d.]+)", log)]
    ends = [float(x) for x in re.findall(r"freeze_end: ([\d.]+)", log)]
    freezes = [dict(start=s, end=(ends[i] if i < len(ends) else None)) for i, s in enumerate(starts)]
    cuts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", log)]
    return freezes, cuts


def grab(video, t, path):
    run(["ffmpeg", "-y", "-v", "error", "-ss", f"{max(0, t):.3f}", "-i", str(video), "-frames:v", "1", "-q:v", "2", str(path)])


def event_stills(video, out, freezes, cuts, duration):
    d = out / "event_stills"; d.mkdir(exist_ok=True)
    stills = []
    for i, f in enumerate(freezes, 1):
        end = f["end"] if f["end"] is not None else duration
        for tag, t in (("freeze-start", f["start"] + 0.15), ("freeze-end", end - 0.15)):
            p = d / f"{tag}_{i:02d}_{fmt(t).replace(':', 'm')}s.jpg"; grab(video, t, p)
            stills.append(dict(t=round(t, 2), kind=tag, freeze=i, file=str(p.relative_to(out))))
    for i, c in enumerate(cuts, 1):
        t = min(c + 0.5, duration - 0.1)
        p = d / f"cut_{i:02d}_{fmt(t).replace(':', 'm')}s.jpg"; grab(video, t, p)
        stills.append(dict(t=round(t, 2), kind="cut", file=str(p.relative_to(out))))
    return stills


def run_vidstills(vidstills, video, out):
    vs_out = out / "vidstills"
    src = out / "_src"; src.mkdir(exist_ok=True)
    link = src / video.name
    if not link.exists():
        link.symlink_to(video.resolve())
    r = subprocess.run([sys.executable, str(vidstills), "run", str(src), str(vs_out), "--allow-internal"],
                       text=True, capture_output=True)
    print(r.stdout[-1500:], r.stderr[-1500:], flush=True)
    stills = []
    for j in (vs_out / "index").glob("*.jsonl"):
        for line in j.read_text().splitlines():
            try: rec = json.loads(line)
            except ValueError: continue
            t = rec.get("timestamp_s")
            f = rec.get("filename")
            if t is not None and f:
                stills.append(dict(t=float(t), kind="vidstills", file=str(Path("vidstills/stills") / rec.get("video_id", "") / f)))
    return stills


def timeline(out, rows, stills, duration):
    stills = sorted(stills, key=lambda s: s["t"])
    lines = ["# Timeline: what is said, and what is on screen", ""]
    used = set()
    bounds = [(r["start"], r["end"], r["text"]) for r in rows] or [(0, duration, "(no speech found)")]
    prev_end = 0.0
    for s0, s1, text in bounds:
        gap = [s for s in stills if prev_end <= s["t"] < s0 and s["file"] not in used]
        for s in gap:
            lines.append(f"- _{fmt(s['t'])} {s['kind']}_: `{s['file']}`"); used.add(s["file"])
        lines.append(f"\n**[{fmt(s0)}–{fmt(s1)}]** {text}")
        inside = [s for s in stills if s0 <= s["t"] <= s1 and s["file"] not in used]
        for s in inside:
            lines.append(f"- _{fmt(s['t'])} {s['kind']}_: `{s['file']}`"); used.add(s["file"])
        prev_end = s1
    for s in stills:
        if s["file"] not in used:
            lines.append(f"- _{fmt(s['t'])} {s['kind']}_: `{s['file']}`")
    (out / "TIMELINE.md").write_text("\n".join(lines) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video"); ap.add_argument("out")
    ap.add_argument("--vidstills", default=str(Path.home() / "Studio/library/kits/video-stills/vidstills.py"))
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--language", default="en")
    ap.add_argument("--skip", nargs="*", default=[], choices=["transcribe", "events", "vidstills"])
    a = ap.parse_args()
    video, out = Path(a.video), Path(a.out); out.mkdir(parents=True, exist_ok=True)
    meta = probe(video); (out / "meta.json").write_text(json.dumps(meta, indent=1))
    duration = float(meta["format"]["duration"])
    print(f"{video.name}: {fmt(duration)}", flush=True)
    wav = extract_audio(video, out, meta)
    rows = transcribe(wav, out, a.model, a.language) if wav and "transcribe" not in a.skip else []
    stills = []
    if "events" not in a.skip:
        freezes, cuts = detect_events(video)
        (out / "events.json").write_text(json.dumps(dict(freezes=freezes, cuts=cuts), indent=1))
        print(f"{len(freezes)} freeze(s), {len(cuts)} cut(s)", flush=True)
        stills += event_stills(video, out, freezes, cuts, duration)
    if "vidstills" not in a.skip and Path(a.vidstills).exists():
        stills += run_vidstills(Path(a.vidstills), video, out)
    (out / "stills.json").write_text(json.dumps(stills, indent=1))
    timeline(out, rows, stills, duration)
    print(f"done: {out}/TIMELINE.md ({len(rows)} segments, {len(stills)} stills)", flush=True)


if __name__ == "__main__":
    main()
