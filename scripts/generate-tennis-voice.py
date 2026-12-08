"""Build the offline announcer sprites with piper-tts, numpy and FFmpeg.

Usage: python scripts/generate-tennis-voice.py path/to/davefx.onnx path/to/joe.onnx
Place each matching .onnx.json alongside its model. See THIRD_PARTY_NOTICES.
"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

ROOT = Path(__file__).resolve().parent.parent
CALLS = {
    'start': ('¡Comienza el partido!', 'Play!'),
    'out': ('¡Fuera!', 'Out!'),
    'doubleBounce': ('¡Segundo bote!', 'Second bounce!'),
    'fault': ('¡Falta!', 'Fault!'),
    'doubleFault': ('¡Doble falta!', 'Double fault!'),
    'let': ('Let. Se repite el saque.', 'Let. Replay the serve.'),
    'net': ('¡Red!', 'Net!'),
    'deuce': ('Iguales.', 'Deuce.'),
    'advServer': ('Ventaja al saque.', 'Advantage, server.'),
    'advReceiver': ('Ventaja al resto.', 'Advantage, receiver.'),
    'game': ('¡Juego!', 'Game!'),
    'matchPoint': ('¡Punto de partido!', 'Match point!'),
    'match': ('¡Juego, set y partido!', 'Game, set and match!'),
    'victory': ('¡Victoria!', 'Victory!'),
    'defeat': ('Derrota.', 'Defeat.'),
    'versus': ('a', 'to'),
    'all': ('iguales', 'all'),
}
REGULAR = (
    ['cero', 'quince', 'treinta', 'cuarenta'],
    ['love', 'fifteen', 'thirty', 'forty'],
)


def phrases(language):
    result = {key: pair[language] for key, pair in CALLS.items()}
    for first, a in enumerate(REGULAR[language]):
        for second, b in enumerate(REGULAR[language]):
            if [first, second] == [3, 3]:
                continue
            pair = f'{a} {CALLS["all"][language]}' if a == b else f'{a}, {b}'
            result[f'score-{first}-{second}'] = pair.capitalize() + '.'
    result.update({f'number-{n}': f'{n}.' for n in range(101)})
    return result


def generate(model, locale, language, folder):
    voice = PiperVoice.load(model)
    config = SynthesisConfig(length_scale=.94, noise_scale=.45, noise_w_scale=.32)
    rate = voice.config.sample_rate
    gap = np.zeros(round(rate*.12), dtype=np.int16)
    offset = 0
    timing = {}
    wav = folder / f'{locale}.wav'
    with wave.open(str(wav), 'wb') as output:
        output.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        for key, text in phrases(language).items():
            samples = np.concatenate([chunk.audio_float_array for chunk in voice.synthesize(text, config)])
            active = np.flatnonzero(np.abs(samples) > .018)
            if not len(active):
                raise ValueError(f'No speech generated for {locale}/{key}')
            samples = samples[max(0, active[0]-round(rate*.028)):active[-1]+round(rate*.045)]
            fade = min(round(rate*.012), len(samples)//2)
            samples[-fade:] *= np.linspace(1, 0, fade)
            pcm = np.rint(samples*23500).clip(-32767, 32767).astype('<i2')
            timing[key] = [round(offset/rate, 5), round(len(pcm)/rate, 5)]
            output.writeframes(pcm.tobytes())
            output.writeframes(gap.tobytes())
            offset += len(pcm)+len(gap)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(wav), '-af',
                    'highpass=f=82,acompressor=threshold=0.16:ratio=2:attack=4:release=70:makeup=1.35',
                    '-c:a', 'libmp3lame', '-b:a', '56k', str(ROOT/'public/audio'/f'tennis-{locale}.mp3')], check=True)
    return timing


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as scratch:
        timings = {locale: generate(Path(model), locale, i, Path(scratch))
                   for i, (locale, model) in enumerate(zip(('es', 'en'), sys.argv[1:], strict=True))}
    (ROOT/'src/audio/tennisVoiceClips.json').write_text(json.dumps(timings, ensure_ascii=False, indent=2)+'\n')
