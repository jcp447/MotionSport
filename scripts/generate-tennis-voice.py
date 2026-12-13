"""Build the offline English announcer with piper-tts, numpy and FFmpeg.

Usage: python scripts/generate-tennis-voice.py path/to/joe.onnx [--keep-existing] [--volleyball | --bowling | --baseball]
Place the matching .onnx.json alongside the model. See THIRD_PARTY_NOTICES.
"""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import wave

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

ROOT = Path(__file__).resolve().parent.parent
SPRITE = ROOT/'public/audio/tennis-en.mp3'
TIMINGS = ROOT/'src/audio/tennisVoiceClips.json'
PROCESSING = 'highpass=f=82,acompressor=threshold=0.16:ratio=2:attack=4:release=70:makeup=1.35'
CALLS = {
    'start': 'Play!', 'out': 'Out!', 'fault': 'Fault!', 'doubleFault': 'Double fault!',
    'let': 'Let. Replay the serve.', 'net': 'Net!', 'deuce': 'Deuce.',
    'advServer': 'Advantage, server.', 'advReceiver': 'Advantage, receiver.',
    'game': 'Game!', 'matchPoint': 'Match point!', 'win': 'You win!', 'lose': 'You lose!',
    'versus': 'to', 'all': 'all',
}
REGULAR = ['love', 'fifteen', 'thirty', 'forty']


def phrases():
    result = CALLS.copy()
    for first, a in enumerate(REGULAR):
        for second, b in enumerate(REGULAR):
            if [first, second] == [3, 3]:
                continue
            pair = f'{a} all' if a == b else f'{a}, {b}'
            result[f'score-{first}-{second}'] = pair.capitalize() + '.'
    result.update({f'number-{n}': f'{n}.' for n in range(101)})
    return result


def generate(model, folder, preserve, sprite=SPRITE, timings=TIMINGS, clips=None):
    voice = PiperVoice.load(model)
    config = SynthesisConfig(length_scale=.94, noise_scale=.45, noise_w_scale=.32)
    rate = voice.config.sample_rate
    pcm_format = ['-f', 's16le', '-ar', str(rate), '-ac', '1']
    previous = {}
    if preserve:
        previous = json.loads(timings.read_text())
        previous = previous.get('en', previous)
        sound = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(sprite), *pcm_format, '-'])
    gap = bytes(round(rate*.12)*2)
    offset = 0
    timing = {}
    wav = folder/'tennis.wav'
    with wave.open(str(wav), 'wb') as output:
        output.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        for key, text in (clips or phrases()).items():
            if key in previous:
                start, length = (round(value*rate)*2 for value in previous[key])
                pcm = sound[start:start+length]
            else:
                samples = np.concatenate([chunk.audio_float_array for chunk in voice.synthesize(text, config)])
                active = np.flatnonzero(np.abs(samples) > .018)
                if not len(active):
                    raise ValueError(f'No speech generated for {key}')
                samples = samples[max(0, active[0]-round(rate*.028)):active[-1]+round(rate*.045)]
                fade = min(round(rate*.012), len(samples)//2)
                samples[-fade:] *= np.linspace(1, 0, fade)
                pcm = np.rint(samples*23500).clip(-32767, 32767).astype('<i2').tobytes()
                pcm = subprocess.run(['ffmpeg', '-v', 'error', *pcm_format, '-i', '-', '-af', PROCESSING,
                                      *pcm_format, '-'], input=pcm, capture_output=True, check=True).stdout
            timing[key] = [round(offset/(rate*2), 5), round(len(pcm)/(rate*2), 5)]
            output.writeframes(pcm)
            output.writeframes(gap)
            offset += len(pcm)+len(gap)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(wav),
                    '-c:a', 'libmp3lame', '-b:a', '80k', str(sprite)], check=True)
    timings.write_text(json.dumps(timing, indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path)
    parser.add_argument('--keep-existing', action='store_true')
    sports = parser.add_mutually_exclusive_group()
    sports.add_argument('--volleyball', action='store_true')
    sports.add_argument('--bowling', action='store_true')
    sports.add_argument('--baseball', action='store_true')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as scratch:
        if args.baseball:
            generate(args.model, Path(scratch), args.keep_existing,
                     ROOT/'public/audio/baseball-en.mp3', ROOT/'src/audio/baseballVoiceClips.json',
                     {'strike':'Strike!', 'foul':'Foul ball!', 'ball':'Ball!', 'walk':'Ball four!',
                      'out':'Out!', 'doublePlay':'Double play!', 'single':'Single!', 'double':'Double!',
                      'triple':'Triple!', 'homeRun':'Home run!', 'grandSlam':'Grand slam!',
                      'sacrifice':'Sacrifice fly!', 'win':'You win!', 'lose':'You lose!'})
        elif args.bowling:
            generate(args.model, Path(scratch), args.keep_existing,
                     ROOT/'public/audio/bowling-en.mp3', ROOT/'src/audio/bowlingVoiceClips.json',
                     {'strike':'Strike!', 'spare':'Spare!', 'turkey':'Turkey!', 'gutter':'Gutter ball.',
                      'win':'You win!', 'lose':'You lose!'})
        elif args.volleyball:
            generate(args.model, Path(scratch), args.keep_existing,
                     ROOT/'public/audio/volleyball-en.mp3', ROOT/'src/audio/volleyballVoiceClips.json',
                     {'ace': 'Ace!', 'fourHits': 'Four hits!', 'doubleContact': 'Double contact!', 'netFault': 'Net fault!'})
        else:
            generate(args.model, Path(scratch), args.keep_existing)
