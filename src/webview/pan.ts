// The pan of a viewport that scrolls and the count of a Ctrl+wheel turn, which the map and the picture of an image share,
// so that the picture pans and zooms as the map does (m5 design 5.4, m5 image Call 8).

// A notch of a mouse wheel comes as one Ctrl+wheel event of about 100 px, a trackpad pinch as many of a few px.
const WHEEL_STEP = 50;

// viewport scrolls, and gets the classes space while Space is held and panning while a pan goes on, which its cursors
// follow. shown is false while the owner's tab or body is hidden, where Space holds nothing. takesSpace says that a
// Space on the target would scroll the viewport. changed is told when Space goes down or up and when a pan begins or
// ends.
export interface PanOwner {
  viewport: HTMLElement;
  shown(): boolean;
  takesSpace(target: EventTarget | null): boolean;
  changed(): void;
}

// A pan keeps the picture under the pointer, from where the pointer and the scroll were at its start.
interface Start { x: number; y: number; left: number; top: number }

// A drag of the middle button, or of the left one with Space held, pans the viewport. The owner hands it each press, move
// and release of the pointer on the viewport, and goes on with those it does not take.
export class Pan {
  private start: Start | undefined;
  private held = false;
  // Whether a pan has overlapped the Space press under way, from its first keydown to its keyup.
  private spacePanned = false;
  private readonly onSpace = (event: KeyboardEvent) => this.space(event);
  private readonly onBlur = () => this.holdSpace(false);

  constructor(private readonly owner: PanOwner) {
    // A press of the middle button would start Chromium's autoscroll.
    owner.viewport.addEventListener('mousedown', event => {
      if (event.button === 1) event.preventDefault();
    });
    document.addEventListener('keydown', this.onSpace);
    document.addEventListener('keyup', this.onSpace);
    window.addEventListener('blur', this.onBlur);
  }

  get spaceHeld(): boolean {
    return this.held;
  }

  get panning(): boolean {
    return this.start !== undefined;
  }

  // A press of the middle button, or of the left one with Space held, begins a pan.
  press(event: PointerEvent): boolean {
    if (this.start || !(event.button === 1 || (event.button === 0 && this.held))) return false;
    const viewport = this.owner.viewport;
    viewport.setPointerCapture(event.pointerId);
    this.start = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    if (this.held) this.spacePanned = true;
    viewport.classList.add('panning');
    this.owner.changed();
    return true;
  }

  // A release that the viewport did not see, outside the webview, shows as a move with no button down.
  move(event: PointerEvent): boolean {
    const start = this.start;
    if (!start) return false;
    if (event.buttons === 0) {
      this.release();
    } else {
      this.owner.viewport.scrollLeft = start.left - (event.clientX - start.x);
      this.owner.viewport.scrollTop = start.top - (event.clientY - start.y);
    }
    return true;
  }

  release(): boolean {
    if (!this.start) return false;
    this.start = undefined;
    this.owner.viewport.classList.remove('panning');
    this.owner.changed();
    return true;
  }

  dispose(): void {
    document.removeEventListener('keydown', this.onSpace);
    document.removeEventListener('keyup', this.onSpace);
    window.removeEventListener('blur', this.onBlur);
  }

  // Space held turns a left drag into a pan. The browser presses a focused button when Space comes up, and a middle drag
  // pans without taking the focus from it. So from the moment a Space press and a pan overlap, the keydowns of the press
  // and its keyup are cancelled. Before that, a keydown is cancelled only where it would scroll the viewport, as on the
  // viewport that has the focus, since a press without a pan presses the focused button.
  private space(event: KeyboardEvent): void {
    if (event.key !== ' ') return;
    if (event.type === 'keyup') {
      if (this.spacePanned) event.preventDefault();
      this.spacePanned = false;
      this.holdSpace(false);
      return;
    }
    if (!event.repeat) this.spacePanned = false;
    if (!this.owner.shown()) return;
    this.holdSpace(true);
    if (this.start) this.spacePanned = true;
    if (this.spacePanned || this.owner.takesSpace(event.target)) event.preventDefault();
  }

  private holdSpace(held: boolean): void {
    if (this.held === held) return;
    this.held = held;
    this.owner.viewport.classList.toggle('space', held);
    this.owner.changed();
  }
}

// The steps that a Ctrl+wheel turn has made, 1 to zoom in and -1 to zoom out, counted across events: each WHEEL_STEP of
// turn one way makes a step, and a turn the other way starts the count again.
export function wheelSteps(): (event: WheelEvent) => -1 | 0 | 1 {
  let turn = 0;
  return event => {
    turn = Math.sign(event.deltaY) === Math.sign(turn) ? turn + event.deltaY : event.deltaY;
    if (Math.abs(turn) < WHEEL_STEP) return 0;
    const step = turn < 0 ? 1 : -1;
    turn = 0;
    return step;
  };
}
