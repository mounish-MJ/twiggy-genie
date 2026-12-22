"""Generate short, synthetic speech fixtures using macOS voices for microphone.js."""
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

output = Path(sys.argv[1])
output.mkdir(exist_ok=True, parents=True)
samples = {
    'english': [('Aman', 'I would like to order a masala dosa')],
    'tamil': [('Vani', 'எனக்கு ஒரு மசாலா தோசை வேண்டும்')],
    'mixed': [('Vani', 'எனக்கு ஒரு'), ('Aman', 'masala dosa'), ('Vani', 'ஆர்டர் பண்ணுங்க')],
}

with tempfile.TemporaryDirectory() as directory:
    part = Path(directory)
    for name, words in samples.items():
        with wave.open(str(output / (name + '.wav')), 'wb') as out:
            out.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
            out.writeframes(bytes(96000))
            for index, (voice, phrase) in enumerate(words):
                source = str(part / f'{name}{index}.aiff')
                audio = source + '.wav'
                subprocess.run(['say', '-v', voice, '-o', source, phrase], check=True)
                subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16@48000', source, audio], check=True)
                with wave.open(audio) as segment:
                    if not segment.getnframes() or segment.getnchannels() != 1:
                        raise RuntimeError(f'Check that the {voice} voice is installed')
                    out.writeframes(segment.readframes(segment.getnframes()))
            out.writeframes(bytes(192000))
