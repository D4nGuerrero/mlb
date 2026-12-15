"""Rebuild the game audio with Python, NumPy and ffmpeg: python scripts/stadium-sound.py sound.mp4"""
from pathlib import Path
import subprocess
import sys

import numpy as np

out = Path(__file__).absolute().parents[1] / "src/features/simulation/audio"
out.mkdir(exist_ok=True)
rate = 44100
raw = ["-ar", str(rate), "-ac", "2", "-f", "f32le"]
ff = ["ffmpeg", "-loglevel", "error"]
source = np.frombuffer(subprocess.check_output(
    ff + ["-i", sys.argv[1], "-vn", *raw, "-"]), "<f4").reshape(-1, 2)


def sample(start, end):
    return source[round(start * rate):round(end * rate)].astype(float)


def save(name, data, attack, release, peak):
    for signal, duration in ((data, attack), (data[::-1], release)):
        n = round(duration * rate)
        signal[:n] *= np.sin(np.linspace(0, np.pi / 2, n))[:, None] ** 2
    data *= peak / np.abs(data).max()
    codec = ["-c:a", "pcm_s16le"] if name.endswith(".wav") else ["-b:a", "128k"]
    subprocess.run(ff + [*raw, "-i", "-", *codec, "-y", str(out / name)],
                   input=data.astype("<f4").tobytes(), check=True)


# Keep the first transient intact. End the stadium reflections before the cheer.
save("barrel.wav", sample(.838, 1.243), .002, .202, .94)
# A shorter, less bright version until separate contact recordings are available.
soft = sample(.838, 1.01)
for ch in soft.T:
    ch[:] = np.convolve(ch, np.hanning(11) / 5, mode="same")
save("contact.wav", soft, .002, .11, .76)
save("clutch-hr.mp3", sample(1.29, 7.06), .18, 1.65, .84)
# Start with the loudest section, then blend both ends into a continuous roar.
cheer = sample(10.92, 19.59)
length = rate
blend = np.linspace(0, np.pi / 2, length)[:, None]
cheer[:length] = cheer[-length:] * np.cos(blend) + cheer[:length] * np.sin(blend)
cheer = np.roll(cheer[:-length], rate * 2, axis=0)
# Smooth the level across the splice without flattening individual claps.
power = np.mean(cheer ** 2, axis=1)
energy = np.cumsum(np.pad(power, (rate // 2, rate // 2), mode="wrap"))
rms = np.sqrt((energy[rate:] - energy[:-rate]) / rate)
cheer *= (np.median(rms) / rms[:, None]) ** .8
save("clutch-hr-sustain.mp3", cheer, 0, 0, .81)

# Overlap short stereo grains from the pre-pitch murmur at different rates.
# Wrap each grain around the loop boundary to avoid a periodic dip or click.
rng = np.random.default_rng(17)
n = 20 * rate
bed = np.zeros((n, 2))
quiet = sample(.012, .748)
for i in range(540):
    length = int(rng.uniform(.18, .53) * rate)
    speed = rng.uniform(.76, 1.14)
    pos = rng.uniform(0, len(quiet) - length * speed) + speed * np.arange(length)
    grain = np.stack([np.interp(pos, np.arange(len(ch)), ch) for ch in quiet.T], axis=1)
    if rng.random() < .5:
        grain = grain[:, ::-1]
    indices = (int(i * n / 540) + np.arange(length)) % n
    bed[indices] += grain * np.hanning(length)[:, None]

# Soften rumble and any repeating narrow whistle, add distant pockets of applause.
freq = np.fft.rfftfreq(n, 1 / rate)
spectrum = np.fft.rfft(bed, axis=0)
spectrum *= (np.minimum(1, freq / 420) ** 1.5 / (1 + (freq / 6400) ** 2))[:, None]
bed = np.fft.irfft(spectrum, axis=0)
for i in range(13):
    start = rng.uniform(10.9, 13.7) if i % 2 else rng.uniform(3.2, 3.9)
    swell = sample(start, start + 3.2)
    indices = (int(i * n / 13) + np.arange(len(swell))) % n
    bed[indices] += rng.uniform(.4, .94) * np.hanning(len(swell))[:, None] * swell
save("postseason-stands.mp3", bed, 0, 0, .46)
