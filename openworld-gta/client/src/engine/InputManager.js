export class InputManager {
  constructor() {
    this.keys = {};
    this.mouseButtons = { 0: false, 2: false };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.isPointerLocked = false;
    this.lastMouseMove = 0;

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

    this.onPointerLockChange = () => {
      this.isPointerLocked = !!document.pointerLockElement;
      if (!this.isPointerLocked) {
        this.mouseButtons[0] = false;
        this.mouseButtons[2] = false;
      }
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  consumeMouseDelta() {
    const dx = this.mouseDX;
    const dy = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  }

  isPressed(code) {
    return !!this.keys[code];
  }

  isMouseDown(button) {
    return !!this.mouseButtons[button];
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