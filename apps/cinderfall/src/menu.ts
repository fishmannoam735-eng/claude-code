import { GIFTS, MOST, levelOf, priceOf, unproven, type Gift, type Growth } from './growth';
import { OPTIONS, type Options } from './store';

// The menu over the game: paused, or sitting at a bonfire (then he can grow
// stronger). The game waits while it is open. The first screen opens it too,
// for the controls and the settings.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
type Pane = 'knight' | 'settings' | 'controls';
type At = 'pause' | 'fire' | 'title';

export interface MenuSide {
  options: Options;
  /** What he carries and has become, and where he would rise again. */
  knight(): { embers: number; growth: Growth; place: string; lost: number };
  /** Spend `price` embers on a point, or take that point back (`price` below nothing). */
  grow(gift: Gift, by: 1 | -1, price: number): void;
  /** An option was changed; `sample`: let it be heard. */
  changed(key: keyof Options, sample: boolean): void;
  /** Closed again, and play goes on. */
  closed(): void;
  quit(): void;
  /** Whether the game could be kept on this device. */
  kept(): boolean;
}

export class Menu {
  open = false;
  private at: At = 'pause';
  private since = 0;
  /** Points bought since he sat down: these can still be taken back. */
  private fresh = unproven();
  private el = $('menu');
  private rows = new Map<Gift, { row: HTMLElement; n: HTMLElement; now: HTMLElement; next: HTMLElement; less: HTMLButtonElement; more: HTMLButtonElement }>();

  constructor(private side: MenuSide) {
    $('menu-back').addEventListener('click', () => this.close());
    $('menu-quit').addEventListener('click', () => side.quit());
    this.el.querySelectorAll<HTMLButtonElement>('[data-pane]').forEach((b) => b.addEventListener('click', () => this.show(b.dataset.pane as Pane)));

    for (const g of GIFTS) {
      const row = document.createElement('li');
      row.innerHTML = `<b>${g.name}</b><span class="n"></span><span class="of">${g.of} <span class="now"></span><span class="next"></span></span>
        <button type="button" class="less" aria-label="Take back a point of ${g.name}">−</button>
        <button type="button" class="more" aria-label="Raise ${g.name}">+</button>`;
      const one = <T extends HTMLElement>(c: string) => row.querySelector<T>(`.${c}`)!;
      const r = { row, n: one('n'), now: one('now'), next: one('next'), less: one<HTMLButtonElement>('less'), more: one<HTMLButtonElement>('more') };
      r.more.addEventListener('click', () => {
        const { embers, growth } = side.knight();
        const price = priceOf(levelOf(growth));
        if (embers < price || growth[g.key] >= MOST) return;
        this.fresh[g.key]++;
        side.grow(g.key, 1, price);
        this.draw();
      });
      r.less.addEventListener('click', () => {
        if (!this.fresh[g.key]) return;
        this.fresh[g.key]--;
        side.grow(g.key, -1, -priceOf(levelOf(side.knight().growth) - 1));
        this.draw();
      });
      $('gifts').append(row);
      this.rows.set(g.key, r);
    }

    const o = side.options;
    for (const key of ['effects', 'air', 'music', 'look'] as const) {
      const bar = $<HTMLInputElement>(`opt-${key}`);
      const out = $(`opt-${key}-out`);
      const say = () => (out.textContent = bar.value);
      bar.value = String(o[key]);
      say();
      bar.addEventListener('input', () => {
        o[key] = +bar.value;
        say();
        side.changed(key, false);
      });
      bar.addEventListener('change', () => side.changed(key, true));
      // Twice: back to how it was made.
      bar.addEventListener('dblclick', () => {
        bar.value = String((o[key] = OPTIONS[key]));
        say();
        side.changed(key, true);
      });
    }
    for (const key of ['flip', 'shake', 'fps'] as const) {
      const box = $<HTMLInputElement>(`opt-${key}`);
      box.checked = o[key];
      box.addEventListener('change', () => {
        o[key] = box.checked;
        side.changed(key, false);
      });
    }
  }

  show(pane: Pane) {
    for (const p of ['knight', 'settings', 'controls'] as const) $(`pane-${p}`).hidden = p !== pane;
    this.el.querySelectorAll<HTMLButtonElement>('[data-pane]').forEach((b) => {
      if (b.dataset.pane === pane) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    $('menu-body').scrollTop = 0;
  }

  enter(at: At, pane: Pane = 'knight') {
    if (this.open) return;
    this.open = true;
    this.at = at;
    this.since = performance.now();
    this.fresh = unproven();
    this.el.classList.toggle('fire', at === 'fire');
    const title = at === 'title';
    this.el.classList.toggle('front', title);
    $('menu-title').textContent = title ? 'Cinderfall' : at === 'fire' ? 'Bonfire' : 'Paused';
    $('menu-back').textContent = title ? 'Back' : at === 'fire' ? 'Leave' : 'Resume';
    // (Nothing of the knight before there is one; the camera is set while looking through it.)
    for (const id of ['menu-knight', 'menu-quit', 'cam-open']) $(id).hidden = title;
    $('quality-note').textContent = title ? 'Changing this loads the game again.' : 'Changing this saves and restarts the game.';
    $('menu-knight').textContent = at === 'fire' ? 'Level up' : 'Knight';
    if (!title) this.draw();
    this.show(pane);
    this.el.hidden = false;
    document.body.classList.add('in-menu');
    $('menu-back').focus({ preventScroll: true });
  }

  /** Escape: closes it, unless that very press is what opened it. */
  escape() {
    if (performance.now() - this.since > 300) this.close();
  }

  close(quietly = false) {
    if (!this.open) return;
    this.open = false;
    this.el.hidden = true;
    document.body.classList.remove('in-menu');
    (document.activeElement as HTMLElement | null)?.blur();
    if (!quietly) this.side.closed();
  }

  private draw() {
    const { embers, growth, place, lost } = this.side.knight();
    const fire = this.at === 'fire';
    const level = levelOf(growth);
    const price = priceOf(level);
    const full = GIFTS.every((g) => growth[g.key] >= MOST);
    $('knight-level').textContent = String(level);
    $('knight-embers').textContent = String(embers);
    $('knight-price').textContent = full ? '–' : String(price);
    $('knight-price').classList.toggle('short', embers < price);
    for (const g of GIFTS) {
      const r = this.rows.get(g.key)!;
      const n = growth[g.key];
      const more = fire && n < MOST;
      r.n.textContent = String(n);
      r.now.textContent = `${g.at(n)}${g.unit}`;
      r.next.textContent = more ? ` → ${g.at(n + 1)}${g.unit}` : '';
      r.row.classList.toggle('grown', this.fresh[g.key] > 0);
      r.more.hidden = r.less.hidden = !fire;
      r.more.disabled = !more || embers < price;
      r.less.disabled = !this.fresh[g.key];
    }
    const notes: string[] = [];
    if (fire) notes.push(embers < price && !full ? `${price - embers} more embers for the next level.` : 'You can take a point back until you leave.');
    else notes.push('Rest at a bonfire to level up.', `You rise again at ${place}.`);
    if (lost) notes.push(`${lost} embers lie where you fell.`);
    notes.push(this.side.kept() ? 'Progress is saved on this device.' : 'This browser is not letting the game save.');
    $('knight-note').textContent = notes.join(' ');
  }
}
