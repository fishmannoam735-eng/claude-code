// The music (public/sound/music-*.json, written and recorded by
// tools/bake-music.py): which piece belongs to the moment, and how one gives
// way to another. Each is fetched when it may soon be wanted, unpacked when it
// is, and let go when it will not be: unpacked, a minute of music takes a phone
// some twenty megabytes.

/** What is going on, as far as the music cares. */
export type Mood = 'ruins' | 'fight' | 'queen' | 'dead' | 'quiet';
type Piece = 'ruins' | 'fight' | 'queen' | 'queen2' | 'won';

interface Part {
  buf: AudioBuffer;
  period: number;
}
interface Playing {
  gain: GainNode;
  stop(after: number): void;
}

/** How loud each is, under the blows and voices. */
const LEVEL: Record<Piece, number> = { ruins: 0.5, fight: 0.54, queen: 0.5, queen2: 0.42, won: 0.6 };
/** Seconds of only wind between two rounds of the ruins' music. */
const SILENCE = 40;
/** The fight's music stays this long after the last blow threatens. */
const LINGER = 3.5;

export class Music {
  private files = new Map<Piece, Promise<{ period: number; mp3: string }>>();
  private parts = new Map<Piece, Promise<Part | null>>();
  private on = new Map<Piece, Playing>();
  private mood: Mood = 'quiet';
  private calmFor = 0;
  /** Until the ruins' music comes in (again). */
  private wait = 2;
  private roused = false;
  private called = false;

  constructor(private ctx: BaseAudioContext, private out: AudioNode, private base: string) {
    void this.part('ruins').then(() => this.part('fight'));
  }

  /** The pieces heard now. */
  get playing() {
    return [...this.on.keys()];
  }

  private part(name: Piece) {
    let p = this.parts.get(name);
    if (!p) {
      p = this.unpack(name).catch((e) => {
        console.warn('No music.', e);
        // (Asked again the next time it is wanted.)
        this.parts.delete(name);
        return null;
      });
      this.parts.set(name, p);
    }
    return p;
  }

  private file(name: Piece) {
    let f = this.files.get(name);
    if (!f) {
      f = fetch(`${this.base}sound/music-${name}.json`).then((r) => {
        if (!r.ok) throw new Error(`music: ${r.status}`);
        return r.json() as Promise<{ period: number; mp3: string }>;
      });
      f.catch(() => this.files.delete(name));
      this.files.set(name, f);
    }
    return f;
  }

  private async unpack(name: Piece): Promise<Part> {
    const { period, mp3 } = await this.file(name);
    const raw = Uint8Array.from(atob(mp3), (c) => c.charCodeAt(0));
    return { buf: await this.ctx.decodeAudioData(raw.buffer), period };
  }

  /** Starts `names` together, bar for bar; `wanted` says whether they still are, once they are in. */
  private async start(names: Piece[], rise: number, once: boolean, wanted: () => boolean) {
    const parts = await Promise.all(names.map((n) => this.part(n)));
    if (!wanted() || names.some((n) => this.on.has(n))) return;
    const t = this.ctx.currentTime + 0.05;
    names.forEach((name, i) => {
      const p = parts[i];
      if (!p) return;
      const src = this.ctx.createBufferSource();
      src.buffer = p.buf;
      if (!once) {
        // (MP3 puts a little silence in front: the seam is kept clear of it.)
        src.loop = true;
        src.loopStart = 0.2;
        src.loopEnd = 0.2 + p.period;
      }
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      const level = name === 'queen2' && !this.roused ? 0 : LEVEL[name];
      gain.gain.linearRampToValueAtTime(level, t + rise);
      src.connect(gain).connect(this.out);
      src.start(t, 0.03);
      const me: Playing = {
        gain,
        stop: (after) => {
          if (this.on.get(name) === me) this.on.delete(name);
          const now = this.ctx.currentTime;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setTargetAtTime(0, now, after / 4);
          src.stop(now + after * 1.5);
        },
      };
      src.onended = () => {
        if (this.on.get(name) === me) this.on.delete(name);
        gain.disconnect();
      };
      this.on.set(name, me);
    });
  }

  private end(after: number, ...keep: Piece[]) {
    for (const [n, p] of [...this.on]) if (!keep.includes(n)) p.stop(after);
  }

  /** Called every frame. `roused`: her fire has burst out. */
  update(dt: number, mood: Mood, roused: boolean) {
    // A fight is over only when it has been over for a while.
    if (this.mood === 'fight' && (mood === 'ruins' || mood === 'quiet')) {
      this.calmFor += dt;
      if (this.calmFor < LINGER) mood = 'fight';
    } else this.calmFor = 0;
    if (roused !== this.roused) {
      this.roused = roused;
      const g = this.on.get('queen2')?.gain.gain;
      g?.cancelScheduledValues(this.ctx.currentTime);
      g?.setTargetAtTime(roused ? LEVEL.queen2 : 0, this.ctx.currentTime, 0.5);
    }
    if (mood !== this.mood) {
      const was = this.mood;
      this.mood = mood;
      if (mood === 'fight') {
        this.end(1.5);
        void this.start(['fight'], 0.25, false, () => this.mood === 'fight');
      } else if (mood === 'queen') {
        this.end(1.5);
        // (Nothing else will be wanted in there.)
        this.parts.delete('ruins');
        this.parts.delete('fight');
        void this.start(['queen', 'queen2'], 1.2, false, () => this.mood === 'queen');
      } else {
        this.end(mood === 'dead' ? 1.2 : 4, 'won');
        this.wait = mood === 'dead' ? 4 : was === 'fight' ? 14 : was === 'queen' ? 30 : 4;
      }
      if (was === 'queen') {
        this.parts.delete('queen');
        this.parts.delete('queen2');
      }
    }
    if (mood !== 'ruins' || this.on.size) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = SILENCE;
    void this.start(['ruins'], 2, true, () => this.mood === 'ruins');
    void this.part('fight');
  }

  /** She may soon be met: have her music at hand. */
  near() {
    if (this.called) return;
    this.called = true;
    for (const n of ['queen', 'queen2', 'won'] as const) this.file(n).catch(() => {});
  }

  /** She is dead. */
  won() {
    this.end(1.5);
    void this.start(['won'], 0.02, true, () => true);
  }
}
