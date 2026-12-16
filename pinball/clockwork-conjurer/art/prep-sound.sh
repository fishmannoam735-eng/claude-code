#!/bin/bash
# Turn the chosen recordings into the game's sound files (src/sound): voices at -16 LUFS and
# sound effects at -18 LUFS (mono, silence trimmed), music as seamless loops (music/loop.py).
# Noam's choices, Stage D: the urgent re-takes below, sound-effect takes, music takes.
set -e
cd "$(dirname "$0")"
OUT=../src/sound
rm -rf $OUT; mkdir -p $OUT/voice $OUT/sfx $OUT/music
URGENT="ch4start ch8start lastBall wing overload hurry tenSec oneMore strikeNow"
SFX="chapterStart:a pageReturn:b windKey:b furnace:b ice:b quill:b potion:b lanterns:b heartbeat:b storm:b stormBreak:a snort:a growl:b roar:a"
MUSIC="workshop:a chapter:a hurry:a lightsOut:b storm:a ending:b"
trim='silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-55dB,areverse'
keys=$(python3 -I -c "import json; print(' '.join(l['k'] for l in json.load(open('voice/script.json'))))")
for k in $keys hurry tenSec oneMore strikeNow; do
  src=voice/lines/$k.mp3; [[ " $URGENT " == *" $k "* ]] && src=voice/urgent/$k.mp3
  ffmpeg -v error -y -i $src -af "$trim,loudnorm=I=-16:TP=-1.5:LRA=11" -ac 1 -ar 44100 -b:a 48k $OUT/voice/$k.mp3 &
done
wait
for p in $SFX; do k=${p%:*}; t=${p#*:}
  ffmpeg -v error -y -i sfx/takes/${k}_$t.mp3 -af "silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-18:TP=-1.5:LRA=11" -ac 1 -ar 44100 -b:a 64k $OUT/sfx/$k.mp3 &
done
wait
for p in $MUSIC; do k=${p%:*}; t=${p#*:}; x=1.5; [ $k = ending ] && x=0
  python3 -I music/loop.py music/takes/${k}_$t.m4a $OUT/music/$k.mp3 $x
done
python3 -I - "$OUT" <<'E'
import os, sys
out = sys.argv[1]
lines = ['// Made by art/prep-sound.sh: every recorded voice line, sound effect and music track.']
for d in ('voice', 'sfx', 'music'):
    ks = sorted(f[:-4] for f in os.listdir(f'{out}/{d}'))
    lines += [f"import {d}_{k} from './{d}/{k}.mp3';" for k in ks]
    lines.append(f"export const {d.upper()} = {{ {', '.join(f'{k}: {d}_{k}' for k in ks)} }};")
open(f'{out}/index.js', 'w').write('\n'.join(lines) + '\n')
E
du -sh $OUT/voice $OUT/sfx $OUT/music
