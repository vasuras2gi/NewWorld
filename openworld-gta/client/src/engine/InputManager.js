export class InputManager {
  constructor() {
    this.keys = {};
    this.mouseButtons = { 0: false, 2: false };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.isPointerLocked = false;
    this.lastMouseMove = 0;
    this.script = null; // a set of keys: the director walks the hero himself
    this.blocked = false; // a cutscene has the stage: the player's keys do nothing

    this.onKeyDown = (e) => { this.keys[e.code] = true; };
    this.onKeyUp = (e) => { this.keys[e.code] = false; };

    this.onMouseDown = (e) => {
      this.mouseButtons[e.button] = true;
    };
    this.onMouseUp = (e) => {
      this.mouseButtons[e.button] = false;
    };

    this.onKeyDown = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      this.keys[e.code] = true;
    };
    this.onKeyUp = (e) => {
      this.keys[e.code] = false;
    };

    this.onContextMenu = (e) => e.preventDefault();

    this.onMouseMove = (e) => {
      if (!this.isPointerLocked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
      this.lastMouseMove = performance.now();
    };

    this.touchMode = false; // phone / tablet: on-screen controls drive the keys, no pointer lock needed
    this.onPointerLockChange = () => {
      if (this.touchMode) { this.isPointerLocked = true; return; }
      this.isPointerLocked = !!document.pointerLockElement;
      if (!this.isPointerLocked) {
        this.mouseButtons[0] = false;
        this.mouseButtons[2] = false;
      }
    };

    window.__INPUT__ = this;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  setTouchMode(v) {
    this.touchMode = v;
    if (v) this.isPointerLocked = true;
  }

  addLook(dx, dy) {
    this.mouseDX += dx;
    this.mouseDY += dy;
    this.lastMouseMove = performance.now();
  }

  consumeMouseDelta() {
    const dx = this.mouseDX;
    const dy = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return this.blocked || this.script ? { dx: 0, dy: 0 } : { dx, dy };
  }

  isPressed(code) {
    if (this.script) return this.script.has(code);
    return !this.blocked && !!this.keys[code];
  }

  isMouseDown(button) {
    return !this.blocked && !this.script && !!this.mouseButtons[button];
  }
  

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}