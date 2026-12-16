import voice from '../art/snd/voice.mp3';
import crowd from '../art/snd/crowd.mp3';
import cheer from '../art/snd/cheer.mp3';
import groan from '../art/snd/groan.mp3';
import gasp from '../art/snd/gasp.mp3';
import roar from '../art/snd/roar.mp3';
export const SAMPLES = { voice, crowd, cheer, groan, gasp, roar };
// race caller lines cut from one recording (seconds): 0 off, 1 here we go, 2-4 behind, 5 last, 6-8 ahead,
// 9-10 neck and neck, 11 gallop, 12 hot streak, 13 missed again, 14 home stretch, 15 one more hole, 16 win, 17 lose
export const VOICE_SEGS = [[0, 1.16], [2.03, 4.29], [4.77, 6.97], [7.49, 9.72], [10.43, 12.25], [12.84, 17.2], [17.88, 19.88], [20.28, 22.86], [23.49, 25.71],
  [26.2, 27.6], [27.5, 29.02], [29.76, 32.02], [32.76, 34.87], [35.98, 37.78], [38.73, 40.29], [40.7, 42.65], [43.45, 46.96], [48.02, 51.87]];
