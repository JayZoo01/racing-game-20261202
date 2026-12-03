// Golden Hour Grand Prix — keyboard (+mouse position) state.
// Original code, written from scratch. Import-safe in node: no top-level
// window/document access; attach() is a no-op outside a browser.

const KEY_MAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'handbrake',
  ShiftLeft: 'boost',
  ShiftRight: 'boost',
  KeyB: 'boost',
};

const PREVENT_DEFAULT = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

export const input = {
  up: false,
  down: false,
  left: false,
  right: false,
  handbrake: false,
  boost: false,
  mouse: { x: 0, y: 0, clicked: false },
  // Optional canvas element for canvas-relative mouse coords; the game
  // sets this (input.canvas = canvasEl) when it has one.
  canvas: null,
  _down: new Set(),
  _pressed: new Set(),
  _attached: false,
  _onKeyDown: null,
  _onKeyUp: null,
  _onMouseMove: null,
  _onMouseDown: null,

  attach() {
    if (this._attached) return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    this._onKeyDown = (e) => {
      const field = KEY_MAP[e.code];
      if (!field) return;
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      if (!e.repeat) this._pressed.add(e.code);
      this._down.add(e.code);
      this._sync();
    };
    this._onKeyUp = (e) => {
      const field = KEY_MAP[e.code];
      if (!field) return;
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      this._down.delete(e.code);
      this._sync();
    };
    this._onMouseMove = (e) => {
      if (this.canvas && typeof this.canvas.getBoundingClientRect === 'function') {
        const r = this.canvas.getBoundingClientRect();
        this.mouse.x = e.clientX - r.left;
        this.mouse.y = e.clientY - r.top;
      } else {
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
      }
    };
    this._onMouseDown = (e) => {
      this._onMouseMove(e);
      this.mouse.clicked = true;
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    this._attached = true;
  },

  _sync() {
    // Recompute each boolean from the whole down-set (ShiftLeft/Right and
    // KeyB all map to boost, etc.).
    this.up = this._down.has('ArrowUp') || this._down.has('KeyW');
    this.down = this._down.has('ArrowDown') || this._down.has('KeyS');
    this.left = this._down.has('ArrowLeft') || this._down.has('KeyA');
    this.right = this._down.has('ArrowRight') || this._down.has('KeyD');
    this.handbrake = this._down.has('Space');
    this.boost =
      this._down.has('ShiftLeft') ||
      this._down.has('ShiftRight') ||
      this._down.has('KeyB');
  },

  wasPressed(code) {
    if (this._pressed.has(code)) {
      this._pressed.delete(code);
      return true;
    }
    return false;
  },

  consumeClick() {
    const was = this.mouse.clicked;
    this.mouse.clicked = false;
    return was;
  },

  reset() {
    this.up = false;
    this.down = false;
    this.left = false;
    this.right = false;
    this.handbrake = false;
    this.boost = false;
    this.mouse.x = 0;
    this.mouse.y = 0;
    this.mouse.clicked = false;
    this._down.clear();
    this._pressed.clear();
  },
};
