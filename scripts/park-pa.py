"""Bake short, local PA calls from a supplied recording with sherpa-onnx 1.13.8.
Use Python + numpy and FFmpeg: python scripts/park-pa.py pa.m4a path/to/model
Pocket TTS by Kyutai (CC BY 4.0), ONNX conversion by KevinAHM,
sherpa-onnx-pocket-tts-int8-2026-01-26. No model or raw reference shipped.
"""
from pathlib import Path
import json
import subprocess
import sys
import unicodedata
import numpy as np
import sherpa_onnx as sherpa

ROOT = Path(__file__).absolute().parents[1]
OUT = ROOT / 'public' / 'pa'
RATE = 24000


def reference(path):
    # Mid channel reduces off-axis chatter. Estimate the noise spectrum
    # from the applause immediately before each announcement.
    data = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', path,
        '-af', 'highpass=f=135,lowpass=f=7000', '-ar', str(RATE), '-ac', '1', '-f', 'f32le', '-'])
    samples = np.frombuffer(data, dtype='<f4')
    def clean(start, stop):
        n, hop = 1024, 256
        win = np.hanning(n)
        clip = samples[round((start-1)*RATE):round(stop*RATE)]
        frames = np.lib.stride_tricks.sliding_window_view(clip, n)[::hop]
        spec = np.fft.rfft(frames * win)
        # Delayed linear prediction removes the long ballpark echo tail.
        X = np.stack([np.roll(spec, i, axis=0) for i in range(3, 20)], axis=2).transpose(1,0,2)
        X[:,:19] = 0
        Y = spec.T
        e = Y
        for _ in range(3):
            w = 1/(np.abs(e)**2 + .001)
            XH = (X.conj()*w[:,:,None]).transpose(0,2,1)
            coeff = np.linalg.solve(XH @ X + .01*np.eye(X.shape[2]), XH @ Y[:,:,None])
            e = Y - (X @ coeff)[:,:,0]
        spec = e.T
        mag = np.abs(spec)
        noise = np.median(mag[:80], axis=0)
        gain = np.clip(1 - 1.3 * noise / (mag + 1e-6), 0.08, 1)
        gain = (gain*2 + np.roll(gain, 1, 0) + np.roll(gain, -1, 0))/4
        result = np.zeros(len(clip))
        for i, frame in enumerate(np.fft.irfft(spec * gain)):
            result[i*hop:i*hop+n] += frame * win
        result = result[RATE:]
        return result / np.max(np.abs(result)) * .9
    return np.concatenate([clean(47.09, 51.06)]).astype('float32')


def save(name, samples):
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', str(RATE),
        '-ac', '1', '-i', '-', '-af', 'asetrate=22000,aresample=24000,atempo=0.91,highpass=f=155,lowpass=f=5800,acompressor=threshold=0.1:ratio=3:attack=5:release=80,aecho=0.85:0.85:86|154|250:0.23|0.13|0.08,loudnorm=I=-17:TP=-2:LRA=7',
        '-ar', str(RATE), '-b:a', '56k', str(OUT / (str(name)+'.mp3'))],
        input=np.asarray(samples, dtype='<f4').tobytes(), check=True)


def main():
    src, model = sys.argv[1:3]
    files = ['lm_flow.int8.onnx','lm_main.int8.onnx','encoder.onnx','decoder.int8.onnx',
             'text_conditioner.onnx','vocab.json','token_scores.json']
    pocket = sherpa.OfflineTtsPocketModelConfig(*(str(Path(model)/f) for f in files))
    tts = sherpa.OfflineTts(sherpa.OfflineTtsConfig(
        model=sherpa.OfflineTtsModelConfig(pocket=pocket, num_threads=1)))
    config = sherpa.GenerationConfig()
    if '--retake' in sys.argv:
        # Recondition on the clearest short calls from the first pass to
        # stabilize the cadence for names with very long or repeated syllables.
        config.reference_audio = np.concatenate([np.frombuffer(subprocess.check_output([
            'ffmpeg', '-loglevel', 'error', '-i', str(OUT/(key+'.mp3')),
            '-ar', str(RATE), '-f', 'f32le', '-']), dtype='<f4')
            for key in ('608369', '457759', '592450')])
    else:
        config.reference_audio = reference(src)
    config.num_steps = 3
    config.reference_sample_rate = RATE
    config.extra = {"temperature": "0.7"}
    OUT.mkdir(exist_ok=True)
    teams = json.loads((ROOT/'engine/league.json').read_text(encoding='utf8'))['teams']
    names = {}
    teams.sort(key=lambda t: t['code'] not in ('TEX','NYY','BOS'))
    for team in teams:
        for player in team['bats']:
            names[str(player['id'])] = 'Now batting, ' + player['name'].replace(' Jr.', ' Junior') + '!'
    for key, text in names.items():
        text = unicodedata.normalize('NFKD',text).encode('ascii','ignore').decode()
        if '--retake' in sys.argv:
            path = OUT/(key+'.mp3')
            if path.exists() and path.stat().st_size < 24600:
                continue
            if not path.exists() and '--all' not in sys.argv:
                continue
        elif sys.argv[3:] and key not in sys.argv[3:]:
            continue
        if not sys.argv[3:] and (OUT/(key+'.mp3')).exists():
            continue
        for _ in range(2):
            frames = 0
            def limit(samples, progress):
                nonlocal frames
                frames += len(samples)
                return int(frames < RATE * 3.9)
            audio = tts.generate(text, config, limit)
            x = np.asarray(audio.samples)
            if len(x)>RATE*3.85:
                continue
            if len(x) < RATE//3:
                continue
            level = np.max(np.abs(x))
            active = np.flatnonzero(np.abs(x) > level*.025)
            if not len(active):
                continue
            x = x[max(0,active[0]-1200):active[-1]+3000]
            if RATE < len(x) < RATE * 2.82:
                break
        print(key, ascii(text), len(x)/RATE, flush=True)
        if RATE < len(x) < RATE * 2.82:
            save(key, x)


if __name__ == '__main__':
    main()
