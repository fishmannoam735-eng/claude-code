import { isTouchDevice } from './quality';

// Keyboard and mouse on a computer; on a phone, a joystick under the left
// thumb and drag-to-look on the right half of the screen.

export class Input {
  /** Movement wanted, -1..1 each: x right, y forward. */
  move = { x: 0, y: 0 };
  run = false;
  /** Look change since the last frame, in pixels. */
  look = { x: 0, y: 0 };
  readonly touch = isTouchDevice();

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
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // Mouse: pointer lock where allowed; otherwise hold the button and drag.
    canvas.addEventListener('mousedown', () => {
      this.dragging = true;
      if (!this.touch && document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.()?.catch?.(() => {});
      }
    });
    addEventListener('mouseup', () => (this.dragging = false));
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || this.dragging) {
        this.look.x += e.movementX;
        this.look.y += e.movementY;
      }
    });

    if (this.touch) this.bindTouch();
  }

  private bindTouch() {
    const opts = { passive: false } as AddEventListenerOptions;
    const half = () => innerWidth * 0.45;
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

  /** Read the devices into move/run. Call once per frame, before use. */
  poll() {
    const k = this.keys;
    let x = 0;
    let y = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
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

  consumeLook() {
    const l = { ...this.look };
    this.look.x = 0;
    this.look.y = 0;
    return l;
  }
}
