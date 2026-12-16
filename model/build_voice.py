"""
Record the cockpit voices for the sim and pack them into one audio sprite.

Two voices, both generated with OpenAI's gpt-audio through OpenRouter (AI-generated voices, not recordings of
real people, and not copies of any manufacturer's recordings):
  - "aircraft": the automatic aural alerts (terrain warnings, radio-altitude callouts), calm and flat, filtered
    like a flight-deck speaker;
  - "crew": the pilot-monitoring callouts (thrust set, V-speeds, positive rate...), brisk and human, filtered
    like a headset intercom.

Usage:  OPENROUTER_API_KEY=... python3 build_voice.py      (the key is read from the environment, never stored)
Raw takes are cached in model/voice/raw/ (git-ignored); delete one to re-record it. Needs ffmpeg.
Output: ../voice.mp3 (mono 22.05 kHz) and ../voice.json {"clips": {phrase: [start_s, dur_s]}}; main.js plays a
phrase from the sprite when present and falls back to the browser's speech synthesis otherwise.
"""
import array, base64, json, math, os, subprocess, sys, urllib.request, wave

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "voice", "raw"); os.makedirs(RAW, exist_ok=True)
TMP = os.path.join(HERE, "voice", "fx"); os.makedirs(TMP, exist_ok=True)
MODEL = "openai/gpt-audio"
VOICES = {
    "aircraft": ("onyx", "Voice: a recorded aircraft cockpit warning. A calm, flat, clipped, very clear adult male voice; "
                         "even pace, no emotion, crisp consonants, short pauses only."),
    "crew": ("cedar", "Voice: an airline first officer making a standard callout to the captain on the flight deck: "
                      "clear, brisk, matter-of-fact and confident, slightly quick, no emotion."),
}
# phrase as the sim says it -> (voice, text sent to the speech model)
PHRASES = {
    # automatic alerts and callouts
    "Sink rate": ("aircraft", "Sink rate."), "Pull up": ("aircraft", "Pull up!"),
    "Too low, gear": ("aircraft", "Too low, gear."), "Too low, flaps": ("aircraft", "Too low, flaps."),
    "Glideslope": ("aircraft", "Glideslope."), "Bank angle": ("aircraft", "Bank angle."),
    "No takeoff configuration": ("aircraft", "No takeoff configuration."),
    "Approaching minimums": ("aircraft", "Approaching minimums."), "Minimums": ("aircraft", "Minimums."),
    "One thousand": ("aircraft", "One thousand."), "Five hundred": ("aircraft", "Five hundred."),
    "One hundred": ("aircraft", "One hundred."), "Fifty": ("aircraft", "Fifty."), "Forty": ("aircraft", "Forty."),
    "Thirty": ("aircraft", "Thirty."), "Twenty": ("aircraft", "Twenty."), "Ten": ("aircraft", "Ten."),
    # pilot monitoring
    "Thrust set": ("crew", "Thrust set."), "Eighty knots": ("crew", "Eighty knots."), "Sixty knots": ("crew", "Sixty knots."),
    "V one": ("crew", "Vee one."), "Rotate": ("crew", "Rotate."), "V two": ("crew", "Vee two."),
    "Positive rate": ("crew", "Positive rate."), "Glideslope alive": ("crew", "Glideslope alive."),
    "Stable": ("crew", "Stable."), "Not stable": ("crew", "Not stable."),
    "Spoilers deployed": ("crew", "Spoilers deployed."), "Two reversers": ("crew", "Two reversers."),
    "Go around, flaps": ("crew", "Go around, flaps!"),
}
FX = {   # speaker / intercom colouring, then loudness
    "aircraft": "highpass=f=320,lowpass=f=3600,acompressor=threshold=0.1:ratio=6:attack=3:release=60,asoftclip=type=tanh,volume=1.4",
    "crew": "highpass=f=260,lowpass=f=4200,acompressor=threshold=0.15:ratio=4:attack=5:release=80",
}
GAP, SR = 0.3, 22050


def slug(p): return "".join(c if c.isalnum() else "_" for c in p.lower()).strip("_")


def record(voice, style, text, out):
    key = os.environ["OPENROUTER_API_KEY"]
    body = {"model": MODEL, "modalities": ["text", "audio"], "stream": True, "audio": {"voice": voice, "format": "pcm16"},
            "messages": [{"role": "system", "content": "You are a text-to-speech engine for a flight simulator. Read the user's text aloud exactly as written, once, adding nothing before or after. " + style},
                         {"role": "user", "content": text}]}
    req = urllib.request.Request("https://openrouter.ai/api/v1/chat/completions", json.dumps(body).encode(),
                                 {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    pcm, said = bytearray(), ""
    with urllib.request.urlopen(req, timeout=120) as r:
        for line in r:
            line = line.decode().strip()
            if not line.startswith("data:") or line == "data: [DONE]": continue
            for ch in json.loads(line[5:]).get("choices", []):
                a = (ch.get("delta") or {}).get("audio") or {}
                if a.get("data"): pcm += base64.b64decode(a["data"])
                if a.get("transcript"): said += a["transcript"]
    w = wave.open(out, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(bytes(pcm)); w.close()
    return said


def norm(s): return "".join(c for c in s.lower() if c.isalnum())


def speech(path):
    """(samples, rate, pieces): the spoken parts of a take as sample ranges. 20 ms frames above 2.5% of the
    loudest count as speech; pieces closer than 0.3 s are joined; lone clicks under 60 ms are dropped."""
    w = wave.open(path); sr = w.getframerate(); a = array.array("h", w.readframes(w.getnframes())); w.close()
    win = sr // 50
    env = [math.sqrt(sum(x * x for x in a[i:i + win]) / win) for i in range(0, max(0, len(a) - win), win)]
    peak = max(env, default=0)
    if peak < 500: return a, sr, []
    segs = []
    for i, e in enumerate(env):
        if e < 0.025 * peak: continue
        if segs and i - segs[-1][1] <= 15: segs[-1][1] = i
        else: segs.append([i, i])
    segs = [g for g in segs if g[1] - g[0] >= 3 or max(env[g[0]:g[1] + 1]) > 0.3 * peak]
    return a, sr, [(max(0, g[0] * win - int(0.03 * sr)), min(len(a), (g[1] + 1) * win + int(0.08 * sr))) for g in segs]


def joined(a, sr, pieces, gap=0.12):
    """the pieces back to back, pauses between them shortened to `gap` s"""
    out = array.array("h")
    for k, (p0, p1) in enumerate(pieces):
        if k: out.extend([0] * int(gap * sr))
        out.extend(a[p0:p1])
    return out


# 1. record what is missing, retrying when the model says something else
for phrase, (who, text) in PHRASES.items():
    out = os.path.join(RAW, slug(phrase) + ".wav")
    if os.path.exists(out): continue
    for attempt in range(3):
        said = record(*VOICES[who], text, out)
        ok = norm(said) == norm(text) and bool(speech(out)[2])
        print(f"{'ok ' if ok else 'BAD'} {phrase!r:30} said={said!r}")
        if ok: break
    else: sys.exit(f"could not record {phrase!r}")

# 2. trim, colour and resample each take, then join them with gaps into one sprite
clips, parts, t = {}, [], 0.0
for phrase, (who, _) in PHRASES.items():
    src, dst = os.path.join(RAW, slug(phrase) + ".wav"), os.path.join(TMP, slug(phrase) + ".wav")
    a, sr, pieces = speech(src)
    if not pieces: sys.exit(f"silent take: {src}")
    cut = os.path.join(TMP, "cut.wav")
    w = wave.open(cut, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(joined(a, sr, pieces).tobytes()); w.close()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", cut, "-af", f"{FX[who]},apad=pad_dur={GAP}",
                    "-ar", str(SR), "-ac", "1", dst], check=True)
    w = wave.open(dst); n = w.getnframes(); w.close()
    dur = n / SR
    clips[phrase] = [round(max(0, t - 0.02), 3), round(dur - GAP + 0.19, 3)]   # lead-in and tail cover MP3 timing slack
    parts.append(dst); t += dur
lst = os.path.join(TMP, "list.txt")
open(lst, "w").write("".join(f"file '{p}'\n" for p in parts))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-af", "loudnorm=I=-16:TP=-1.5",
                "-ar", str(SR), "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", os.path.join(HERE, "..", "voice.mp3")], check=True)
json.dump({"source": "AI-generated voices (OpenAI gpt-audio via OpenRouter), made for this sim",
           "clips": clips}, open(os.path.join(HERE, "..", "voice.json"), "w"), indent=0)
print(f"{len(clips)} clips, {t:.1f} s, voice.mp3 {os.path.getsize(os.path.join(HERE, '..', 'voice.mp3')) // 1024} KB")
