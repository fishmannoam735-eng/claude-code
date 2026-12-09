# Make a seamless loop from a music take: the last X seconds fade into the first X seconds,
# so playback can jump from the end straight back to the start.
#   python3 -I loop.py <in> <out.mp3> [crossfade seconds, default 1.5]
import subprocess, sys
import numpy as np

src, dst = sys.argv[1], sys.argv[2]
X = float(sys.argv[3]) if len(sys.argv) > 3 else 1.5
SR = 44100
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                     check=True, capture_output=True).stdout
y = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
n = int(X * SR)
if n == 0: out = y  # (a piece that does not loop, such as the ending)
else:
  t = np.linspace(0, np.pi / 2, n, dtype=np.float32)[:, None]
  seam = y[-n:] * np.cos(t) + y[:n] * np.sin(t)      # equal-power crossfade, tail out and head in
  out = np.concatenate([y[n:-n], seam]).astype(np.float32)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-',
                '-af', 'volume=-4dB', '-ar', str(SR), '-b:a', '80k', dst],
               input=out.tobytes(), check=True)
print(dst, round(len(out) / SR, 2), 's')
