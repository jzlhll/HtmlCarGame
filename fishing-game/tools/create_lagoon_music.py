"""合成《浅湾慢潮》循环配乐。制作时使用 NumPy 和带 libvorbis 的 FFmpeg。"""
from pathlib import Path
import math
import subprocess

import numpy as np


RATE = 32000
PULSE = 60 / 48 / 3  # 6/8 拍，每分钟 48 个附点四分音符
BAR = 6 * PULSE
# 低音与四音和弦。每八小节各有一次转折，末小节悬停在属和弦。
CHORDS = [
    (38, (57, 61, 64, 66)), (38, (57, 59, 62, 66)),
    (43, (55, 59, 62, 66)), (45, (57, 59, 64, 66)),
    (47, (54, 57, 61, 62)), (42, (57, 61, 64, 69)),
    (43, (55, 59, 62, 69)), (45, (55, 59, 62, 64)),
    (38, (54, 57, 61, 64)), (42, (54, 57, 62, 66)),
    (43, (55, 59, 62, 69)), (40, (55, 59, 62, 66)),
    (47, (54, 57, 61, 62)), (45, (57, 61, 64, 71)),
    (43, (55, 59, 62, 66)), (45, (55, 61, 64, 69)),
    (43, (55, 59, 62, 66)), (42, (54, 57, 62, 69)),
    (40, (55, 59, 62, 66)), (45, (57, 59, 62, 64)),
    (38, (57, 61, 64, 66)), (47, (54, 57, 61, 62)),
    (43, (55, 59, 62, 69)), (45, (55, 57, 62, 64)),
]
# 每个旋律音按小节、八分拍位置、音高、持续拍数记录，空小节留给弦声。
MELODY = [
    (0, 2, 69, 2.5), (0, 5, 66, 1), (1, 0.5, 64, 3),
    (2, 1, 62, 2), (2, 4, 66, 2), (3, 0.5, 69, 4),
    (4, 2, 71, 2.5), (4, 5, 69, 1), (5, 0.5, 66, 3),
    (6, 2, 64, 2), (6, 4.5, 62, 3),
    (8, 1, 66, 2), (8, 3.5, 69, 1.5), (9, 0, 73, 3.5),
    (10, 1, 71, 2.5), (10, 4, 69, 2), (11, 1, 66, 3.5),
    (12, 2, 74, 2), (12, 4.5, 73, 1.5), (13, 0.5, 69, 4),
    (14, 1, 67, 2), (14, 3.5, 66, 2), (15, 0, 64, 4),
    (16, 2, 71, 3), (17, 0.5, 69, 2.5), (17, 4, 66, 2),
    (18, 1, 64, 2), (18, 4, 62, 3.5),
    (20, 2, 69, 2.5), (20, 5, 66, 1), (21, 0.5, 64, 3),
    (22, 0.5, 62, 3), (23, 1, 64, 3.5),
]


def note(pitch, seconds, voice):
    t = np.arange(round(RATE * seconds)) / RATE
    phase = math.tau * 440 * 2 ** ((pitch - 69) / 12) * t
    if voice == "strings":
        tone = np.zeros_like(t)
        for partial, level in enumerate((1, .43, .19, .12, .07, .025), 1):
            tone += level * np.sin(partial * phase) * np.exp(-t * (.9 + .74 * partial))
        attack, release = .014, .22
    elif voice == "keys":
        tone = np.sin(phase + .63 * np.exp(-3.1 * t) * np.sin(phase * 2))
        tone += .22 * np.sin(phase * 2.001) * np.exp(-1.7 * t)
        tone *= np.exp(-.95 * t)
        attack, release = .025, .38
    elif voice == "pad":
        tone = .52 * np.sin(phase * .999) + .48 * np.sin(phase * 1.0013)
        tone += .12 * np.sin(phase * 2)
        attack, release = .62, .77
    else:
        tone = (np.sin(phase) + .22 * np.sin(2 * phase)) * np.exp(-.86 * t)
        attack, release = .055, .35
    return tone * (1 - np.exp(-t / attack)) * np.minimum(1, (seconds - t) / release) ** 2


def mix_note(track, when, samples, level, pan):
    stereo = samples[:, None] * level * np.sqrt([(1 - pan) / 2, (1 + pan) / 2])
    start = round(when * RATE) % len(track)
    first = min(len(samples), len(track) - start)
    track[start:start + first] += stereo[:first]
    track[:len(samples) - first] += stereo[first:]


def render():
    length = round(len(CHORDS) * BAR * RATE)
    mix = np.zeros((length, 2))
    rng = np.random.default_rng(2417)
    for bar, (bass, chord) in enumerate(CHORDS):
        start = bar * BAR
        mix_note(mix, start, note(bass, BAR * .91, "bass"), .13, -.04)
        for i, pitch in enumerate(chord):
            mix_note(mix, start + i * .03, note(pitch, BAR + .68, "pad"), .024, -.48 + .32 * i)
        pattern = [(0, 0), (1.5, 1), (3, 3), (4, 2)] if bar % 2 == 0 else [(0, 0), (2, 2), (3.5, 1)]
        for beat, degree in pattern:
            when = start + beat * PULSE + rng.uniform(.015, .05)
            mix_note(mix, when, note(chord[degree], 2.1, "strings"), rng.uniform(.09, .122), -.32)
    for bar, beat, pitch, beats in MELODY:
        mix_note(mix, bar * BAR + beat * PULSE, note(pitch, beats * PULSE + .58, "keys"), .16, .19)

    # 环绕延迟与周期噪声都跨接首尾，换段时保留尾音和潮声。
    room = np.zeros_like(mix)
    for delay, gain in [(.071, .12), (.137, .085), (.263, .065), (.397, .048), (.641, .027)]:
        room += gain * np.roll(mix[:, ::-1], round(RATE * delay), axis=0)
    mix += room
    hz = np.fft.rfftfreq(length, 1 / RATE)
    shore_band = (1 - np.exp(-(hz / 130) ** 2)) / (1 + (hz / 1100) ** 2)
    phase = math.tau * np.arange(length) / length
    for side in range(2):
        surf = np.fft.irfft(np.fft.rfft(rng.standard_normal(length)) * shore_band, n=length)
        tide = (.5 + .5 * np.sin(phase * 7 + side * .32 + .52 * np.sin(phase * 2))) ** 2
        mix[:, side] += surf / surf.std() * (.0015 + .006 * tide)
    return (mix * (.78 * 32767 / np.max(np.abs(mix)))).astype("<i2")


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "assets/audio/lagoon_tide.ogg"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(RATE), "-ac", "2",
                    "-i", "pipe:0", "-c:a", "libvorbis", "-q:a", "5", str(target)],
                   input=render().tobytes(), check=True)
