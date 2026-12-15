"""Render the leather pop, pocket resonance and short field reflections."""
from pathlib import Path
import wave
import numpy as np

rate = 44100
t = np.arange(int(rate*.41))/rate
noise = np.random.default_rng(14).standard_normal(t.size)
# Pocket closes, followed by the laces snapping tight.
x = .84*np.sin(2*np.pi*(164*t-1.9*np.exp(-t*130))) * np.exp(-t*68)
x += .49*np.sin(2*np.pi*387*t) * np.exp(-t*96)
x += .4*noise * np.exp(-t*205)
x += 1.55*np.convolve(noise, np.ones(9)/9, 'same') * np.exp(-t*52)
x += .58*np.roll(noise,39)*np.exp(-np.maximum(0,t-.009)*165)*(t>.009)
x *= np.minimum(1,t/.0005)
dry = x.copy()
for delay, level in [(.007, .34),(.051,.14),(.089,.08),(.142,.045),(.195,.031)]:
    x += level * np.roll(dry, round(delay*rate))
x = np.tanh(x*.93)
with wave.open(str(Path(__file__).absolute().parents[1]/'src/features/simulation/audio/mitt.wav'), 'wb') as f:
    f.setparams((1,2,rate,0,'NONE','NONE'))
    f.writeframes((x*30000).astype('<i2').tobytes())
