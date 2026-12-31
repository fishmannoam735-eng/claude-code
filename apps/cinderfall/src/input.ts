import { isTouchDevice } from './quality';
import type { Press } from './combat';

// Keyboard and mouse on a computer; on a phone, a joystick under the left
// thumb and drag-to-look on the right half of the screen.

export class Input {
  /** Movement wanted, -1..1 each: x right, y forward. */
  move = { x: 0, y: 0 };
  run = false;
  /** Look change since the last frame, in pixels. */
  look = { x: 0, y: 0 };
  readonly touch = isTouchDevice();
  /** A menu is open: the keys are its own. */
  asleep = false;
  /** An attack button pressed since the last frame. */
  private press: Press = null;
  /** Draw/sheathe pressed since the last frame. */
  private toggle = false;
  /** Lock-on pressed since the last frame. */
  private lock = false;
  /** Drink pressed since the last frame. */
  private drink = false;
  /** Use (rest, light, walk through) pressed since the last frame. */
  private use = false;
  private downAt = { x: 0, y: 0, t: 0, moved: 0, locking: false };

  private keys = new Set<string>();
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private stickVec = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private dragging = false;
  private stickEl: HTMLElement;
  private knobEl: HTMLElement;

  constructor(private canvas: HTMLCanvasElement) {
    this.stickEl = document.getElementById('stick')!;
    this.knobEl = document.getElementById('stick-knob')!;

    addEventListener('keydown', (e) => {
      if (this.asleep) return;
      if (!e.repeat && e.code === 'KeyJ') this.press = 'light';
      if (!e.repeat && e.code === 'KeyK') this.press = 'heavy';
      if (!e.repeat && e.code === 'KeyF') this.press = 'parry';
      if (!e.repeat && e.code === 'KeyC') this.press = 'kick';
      if (!e.repeat && e.code === 'KeyX') this.press = 'jump';
      if (!e.repeat && e.code === 'KeyR') this.toggle = true;
      if (!e.repeat && e.code === 'KeyE') this.drink = true;
      if (!e.repeat && e.code === 'KeyG') this.use = true;
      if (!e.repeat && e.code === 'Space') this.press = 'roll';
      if (!e.repeat && (e.code === 'KeyQ' || e.code === 'Tab')) this.lock = true;
      // Kept in the order pressed, newest last (see axis).
      if (!e.repeat) this.keys.delete(e.code);
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // Mouse: pointer lock where allowed; otherwise hold the button and drag.
    // Left button: light attack. Right button: heavy attack.
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      const locked = document.pointerLockElement === canvas;
      if (e.button === 1) {
        // Middle button (the wheel): lock on.
        e.preventDefault();
        this.lock = true;
        return;
      }
      if (e.button === 2) {
        this.press = 'heavy';
        return;
      }
      if (e.button !== 0) return;
      if (locked) {
        this.press = 'light';
        return;
      }
      // Not locked yet: this click may be the one that locks the mouse
      // (then it is not an attack), or, where locking is not allowed, a drag
      // to look; a short click without a drag still attacks.
      this.dragging = true;
      this.downAt = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, locking: false };
      if (!this.touch) {
        this.downAt.locking = true;
        canvas.requestPointerLock?.()?.catch?.(() => (this.downAt.locking = false));
      }
    });
    addEventListener('mouseup', (e) => {
      if (this.dragging && e.button === 0) {
        const quick = performance.now() - this.downAt.t < 350 && this.downAt.moved < 8;
        const lockedNow = document.pointerLockElement === canvas;
        if (quick && !lockedNow) this.press = 'light';
      }
      this.dragging = false;
    });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || this.dragging) {
        this.look.x += e.movementX;
        this.look.y += e.movementY;
        if (this.dragging) this.downAt.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      }
    });

    // Phone: two buttons under the right thumb.
    for (const [id, kind] of [
      ['atk-light', 'light'],
      ['atk-heavy', 'heavy'],
      ['atk-roll', 'roll'],
      ['atk-parry', 'parry'],
      ['atk-kick', 'kick'],
      ['atk-jump', 'jump'],
    ] as const) {
      const el = document.getElementById(id);
      el?.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.press = kind;
        el.classList.add('down');
      });
      const up = () => el?.classList.remove('down');
      el?.addEventListener('pointerup', up);
      el?.addEventListener('pointercancel', up);
      el?.addEventListener('pointerleave', up);
    }

    const sheathe = document.getElementById('atk-sheathe');
    sheathe?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggle = true;
    });

    const lockBtn = document.getElementById('atk-lock');
    lockBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.lock = true;
    });

    document.getElementById('atk-flask')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.drink = true;
    });

    document.getElementById('use')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.use = true;
    });

    if (this.touch) this.bindTouch();
  }

  private bindTouch() {
    const opts = { passive: false } as AddEventListenerOptions;
    const half = () => this.canvas.clientWidth * 0.45;
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        for (const t of Array.from(e.changedTouches)) {
          if (t.clientX < half() && this.stickId === null) {
            this.stickId = t.identifier;
            this.stickOrigin = { x: t.clientX, y: t.clientY };
            this.stickVec = { x: 0, y: 0 };
            this.stickEl.style.left = `${t.clientX}px`;
            this.stickEl.style.top = `${t.clientY}px`;
            this.stickEl.classList.add('active');
            this.knobEl.style.transform = 'translate(-50%, -50%)';
          } else if (this.lookId === null) {
            this.lookId = t.identifier;
            this.lookLast = { x: t.clientX, y: t.clientY };
          }
        }
      },
      opts,
    );
    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.stickId) {
            const R = 60;
            let dx = t.clientX - this.stickOrigin.x;
            let dy = t.clientY - this.stickOrigin.y;
            const d = Math.hypot(dx, dy);
            if (d > R) {
              dx = (dx / d) * R;
              dy = (dy / d) * R;
            }
            this.stickVec = { x: dx / R, y: -dy / R };
            this.knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
          } else if (t.identifier === this.lookId) {
            // Touch looks a bit faster than a mouse.
            this.look.x += (t.clientX - this.lookLast.x) * 1.6;
            this.look.y += (t.clientY - this.lookLast.y) * 1.6;
            this.lookLast = { x: t.clientX, y: t.clientY };
          }
        }
      },
      opts,
    );
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) {
          this.stickId = null;
          this.stickVec = { x: 0, y: 0 };
          this.stickEl.classList.remove('active');
        } else if (t.identifier === this.lookId) {
          this.lookId = null;
        }
      }
    };
    this.canvas.addEventListener('touchend', end, opts);
    this.canvas.addEventListener('touchcancel', end, opts);
  }

  /**
   * -1, 0 or 1 from two opposite sets of keys. With both held the newest
   * wins: changing from forward to back, the fingers overlap for a moment.
   */
  private axis(plus: string[], minus: string[]) {
    let v = 0;
    for (const k of this.keys) {
      if (plus.includes(k)) v = 1;
      else if (minus.includes(k)) v = -1;
    }
    return v;
  }

  /** Read the devices into move/run. Call once per frame, before use. */
  poll() {
    const k = this.keys;
    let x = this.axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
    let y = this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    let run = k.has('ShiftLeft') || k.has('ShiftRight');
    if (this.stickId !== null) {
      x = this.stickVec.x;
      y = this.stickVec.y;
      // Push the stick to the edge to run.
      run = Math.hypot(x, y) > 0.92;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.move.x = x;
    this.move.y = y;
    this.run = run;
  }

  /** A menu opens or closes. */
  sleep(on: boolean) {
    this.asleep = on;
    this.dragging = false;
    this.forget();
    // (A key let go meanwhile is taken out as it is; one held on through it, too.)
    if (on) this.keys.clear();
  }

  /** Whatever was pressed and not yet used is dropped. */
  forget() {
    this.press = null;
    this.toggle = this.lock = this.drink = this.use = false;
    this.look = { x: 0, y: 0 };
  }

  consumeAttack() {
    const p = this.press;
    this.press = null;
    return p;
  }

  consumeDrink() {
    const d = this.drink;
    this.drink = false;
    return d;
  }

  consumeUse() {
    const u = this.use;
    this.use = false;
    return u;
  }

  consumeToggle() {
    const t = this.toggle;
    this.toggle = false;
    return t;
  }

  consumeLock() {
    const l = this.lock;
    this.lock = false;
    return l;
  }

  consumeLook() {
    const l = { ...this.look };
    this.look.x = 0;
    this.look.y = 0;
    return l;
  }
}
