import type { ControlInput, SteeringMode } from '../types';

export interface InputActionHandlers {
  onToggleIgnition: () => void;
  onCycleCamera: () => void;
  onCycleHeadlights: () => void;
  onReset: () => void;
  onToggleFullscreen: () => void;
  onToggleMenu: () => void;
  onToggleSport: () => void;
}

/**
 * Unified keyboard + multi-touch Pointer Events input manager.
 * Supports desktop driving keys, shortcut actions (I/C/L/R/F/M/T),
 * and mobile landscape pedals + switchable steering modes (arrows, touch wheel, slider).
 */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly actions: InputActionHandlers;
  private isMenuOpenCheck: () => boolean;

  // Touch state
  private touchGas = false;
  private touchBrake = false;
  private touchHandbrake = false;
  private touchArrowLeft = false;
  private touchArrowRight = false;
  private touchAnalogSteer = 0; // -1 (right) .. +1 (left)
  private wheelPointerId: number | null = null;
  private wheelAngleRad = 0;
  private wheelLastPointerAngle = 0;
  private sliderPointerId: number | null = null;

  private steeringMode: SteeringMode = 'arrows';

  // Smoothed desktop steering state
  private smoothedSteer = 0;

  private readonly steerWheelEl: HTMLElement | null;
  private readonly steerSliderTrack: HTMLElement | null;
  private readonly steerSliderKnob: HTMLElement | null;

  constructor(actions: InputActionHandlers, isMenuOpenCheck: () => boolean) {
    this.actions = actions;
    this.isMenuOpenCheck = isMenuOpenCheck;

    this.steerWheelEl = document.getElementById('steerWheel');
    this.steerSliderTrack = document.getElementById('steerSliderTrack');
    this.steerSliderKnob = document.getElementById('steerSliderKnob');

    this.bindKeyboard();
    this.bindTouchControls();
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat && ['KeyI', 'KeyC', 'KeyL', 'KeyR', 'KeyF', 'KeyM', 'KeyT'].includes(e.code)) {
        return;
      }

      // Allow Escape/M to close menu, block driving keys while menu modal is open
      if (e.code === 'KeyM') {
        e.preventDefault();
        this.actions.onToggleMenu();
        return;
      }

      if (this.isMenuOpenCheck()) {
        return;
      }

      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
      ) {
        e.preventDefault();
      }

      this.keys.add(e.code);

      switch (e.code) {
        case 'KeyI':
          this.actions.onToggleIgnition();
          break;
        case 'KeyC':
          this.actions.onCycleCamera();
          break;
        case 'KeyL':
          this.actions.onCycleHeadlights();
          break;
        case 'KeyR':
          this.actions.onReset();
          break;
        case 'KeyF':
          this.actions.onToggleFullscreen();
          break;
        case 'KeyT':
          this.actions.onToggleSport();
          break;
        default:
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchGas = false;
      this.touchBrake = false;
      this.touchHandbrake = false;
      this.touchArrowLeft = false;
      this.touchArrowRight = false;
      this.touchAnalogSteer = 0;
    });
  }

  private bindHoldButton(id: string, onChange: (pressed: boolean) => void): void {
    const el = document.getElementById(id);
    if (!el) return;

    const release = (): void => {
      el.classList.remove('pressed');
      onChange(false);
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('pressed');
      onChange(true);
    });
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  private bindTouchControls(): void {
    // Pedals
    this.bindHoldButton('gasPedal', (v) => {
      this.touchGas = v;
    });
    this.bindHoldButton('brakePedal', (v) => {
      this.touchBrake = v;
    });
    this.bindHoldButton('handPedal', (v) => {
      this.touchHandbrake = v;
    });

    // Arrow steering buttons
    this.bindHoldButton('btnSteerLeft', (v) => {
      this.touchArrowLeft = v;
    });
    this.bindHoldButton('btnSteerRight', (v) => {
      this.touchArrowRight = v;
    });

    // Interactive rotatable touch steering wheel
    if (this.steerWheelEl) {
      const wheel = this.steerWheelEl;
      const getAngle = (e: PointerEvent): number => {
        const rect = wheel.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        return Math.atan2(e.clientY - cy, e.clientX - cx);
      };

      wheel.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.wheelPointerId = e.pointerId;
        wheel.setPointerCapture(e.pointerId);
        this.wheelLastPointerAngle = getAngle(e);
      });

      wheel.addEventListener('pointermove', (e) => {
        if (this.wheelPointerId !== e.pointerId) return;
        const angle = getAngle(e);
        let delta = angle - this.wheelLastPointerAngle;
        if (delta > Math.PI) delta -= Math.PI * 2;
        if (delta < -Math.PI) delta += Math.PI * 2;
        this.wheelLastPointerAngle = angle;

        const maxTurn = Math.PI * 0.85;
        this.wheelAngleRad = Math.max(-maxTurn, Math.min(maxTurn, this.wheelAngleRad + delta));
        // Positive CSS rotation = clockwise = right turn -> steer negative
        this.touchAnalogSteer = -this.wheelAngleRad / maxTurn;
        wheel.style.transform = `rotate(${this.wheelAngleRad}rad)`;
        wheel.setAttribute('aria-valuenow', String(Math.round(-this.touchAnalogSteer * 100)));
      });

      const releaseWheel = (e: PointerEvent): void => {
        if (this.wheelPointerId !== e.pointerId) return;
        this.wheelPointerId = null;
      };
      wheel.addEventListener('pointerup', releaseWheel);
      wheel.addEventListener('pointercancel', releaseWheel);
    }

    // Horizontal self-centering steering slider
    if (this.steerSliderTrack) {
      const track = this.steerSliderTrack;
      const updateSlider = (clientX: number): void => {
        const rect = track.getBoundingClientRect();
        const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1; // -1 left .. +1 right
        const clamped = Math.max(-1, Math.min(1, norm));
        this.touchAnalogSteer = -clamped; // left = +1, right = -1
        this.updateSliderVisual(clamped);
      };

      track.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.sliderPointerId = e.pointerId;
        track.setPointerCapture(e.pointerId);
        updateSlider(e.clientX);
      });

      track.addEventListener('pointermove', (e) => {
        if (this.sliderPointerId !== e.pointerId) return;
        updateSlider(e.clientX);
      });

      const releaseSlider = (e: PointerEvent): void => {
        if (this.sliderPointerId !== e.pointerId) return;
        this.sliderPointerId = null;
      };
      track.addEventListener('pointerup', releaseSlider);
      track.addEventListener('pointercancel', releaseSlider);
    }
  }

  private updateSliderVisual(normRight: number): void {
    if (!this.steerSliderKnob || !this.steerSliderTrack) return;
    const pct = 50 + normRight * 38;
    this.steerSliderKnob.style.left = `${pct}%`;
    this.steerSliderTrack.setAttribute('aria-valuenow', String(Math.round(normRight * 100)));
  }

  public setSteeringMode(mode: SteeringMode): void {
    this.steeringMode = mode;
    this.touchAnalogSteer = 0;
    this.wheelAngleRad = 0;
    if (this.steerWheelEl) {
      this.steerWheelEl.style.transform = 'rotate(0rad)';
    }
    this.updateSliderVisual(0);
  }

  public sample(dt: number): ControlInput {
    // Smooth self-centering for wheel & slider when finger is lifted
    if (this.steeringMode === 'wheel' && this.wheelPointerId === null && Math.abs(this.wheelAngleRad) > 0.002) {
      this.wheelAngleRad *= Math.exp(-12 * dt);
      const maxTurn = Math.PI * 0.85;
      this.touchAnalogSteer = -this.wheelAngleRad / maxTurn;
      if (this.steerWheelEl) {
        this.steerWheelEl.style.transform = `rotate(${this.wheelAngleRad}rad)`;
      }
    } else if (this.steeringMode === 'slider' && this.sliderPointerId === null && Math.abs(this.touchAnalogSteer) > 0.002) {
      this.touchAnalogSteer *= Math.exp(-14 * dt);
      this.updateSliderVisual(-this.touchAnalogSteer);
    }

    const kbThrottle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const kbBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const kbLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const kbRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const kbHandbrake = this.keys.has('Space');

    const rawKbSteer = kbLeft - kbRight;
    const arrowSteer = (this.touchArrowLeft ? 1 : 0) - (this.touchArrowRight ? 1 : 0);

    let targetSteer = rawKbSteer;
    if (this.steeringMode === 'arrows' && arrowSteer !== 0) {
      targetSteer = arrowSteer;
    } else if (this.steeringMode !== 'arrows' && Math.abs(this.touchAnalogSteer) > 0.015) {
      targetSteer = this.touchAnalogSteer;
    }

    const steerResponse = Math.abs(targetSteer) > Math.abs(this.smoothedSteer) ? 10.5 : 13.5;
    this.smoothedSteer += (targetSteer - this.smoothedSteer) * Math.min(1, dt * steerResponse);
    if (Math.abs(this.smoothedSteer) < 0.002 && targetSteer === 0) {
      this.smoothedSteer = 0;
    }

    return {
      throttle: Math.max(kbThrottle, this.touchGas ? 1 : 0),
      brake: Math.max(kbBrake, this.touchBrake ? 1 : 0),
      steer: Math.max(-1, Math.min(1, this.smoothedSteer)),
      handbrake: kbHandbrake || this.touchHandbrake,
    };
  }
}
