import * as THREE from 'three';
import type { AppScreen, CameraMode } from '../types';
import type { CarPhysics } from '../physics/CarPhysics';

const CAMERA_MODES: readonly CameraMode[] = ['chase', 'hood', 'bumper', 'orbit'];

/**
 * Multi-mode camera rig supporting:
 * - Title screen low-angle 3/4 front-left hero framing (showing circular LED DRLs + lit suspension tower)
 * - Active gameplay Chase, Hood, Bumper, and interactive drag/zoom Orbit views
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'chase';
  public screen: AppScreen = 'intro';

  private orbitYaw = 0.52;
  private orbitPitch = 0.22;
  private orbitDistance = 8.4;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private readonly currentPos = new THREE.Vector3(-2, 1.2, 12);
  private readonly currentLook = new THREE.Vector3(1, 1.15, 18);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();

  private shakeAmount = 0;
  private heroSwayTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.15, 1400);
    this.bindOrbitEvents(canvas);
  }

  private bindOrbitEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'orbit' || this.screen === 'intro') return;
      this.isDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging || this.mode !== 'orbit') return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.orbitYaw -= dx * 0.006;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.005, 0.06, 1.15);
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'orbit') return;
        this.orbitDistance = THREE.MathUtils.clamp(this.orbitDistance + e.deltaY * 0.004, 4.5, 16);
      },
      { passive: true },
    );
  }

  public setScreen(screen: AppScreen): void {
    this.screen = screen;
  }

  public cycleMode(): CameraMode {
    const idx = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length]!;
    return this.mode;
  }

  public addShake(amount: number): void {
    this.shakeAmount = Math.min(1, this.shakeAmount + amount);
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public snapTo(physics: CarPhysics): void {
    this.computeTargets(physics, 0);
    this.currentPos.copy(this.desiredPos);
    this.currentLook.copy(this.desiredLook);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  private computeTargets(physics: CarPhysics, dt: number): void {
    const h = physics.worldHeading;
    this.forwardVec.set(-Math.sin(h), 0, -Math.cos(h));
    this.rightVec.set(Math.cos(h), 0, -Math.sin(h));

    // Title screen low-angle 3/4 front-left hero camera (matching photo-3.png)
    // Shows the front-left of the black G63, glowing circular LED DRLs, and lit bridge tower behind it.
    if (this.screen === 'intro') {
      this.heroSwayTime += dt;
      const swayX = Math.sin(this.heroSwayTime * 0.35) * 0.16;
      const swayY = Math.cos(this.heroSwayTime * 0.28) * 0.04;

      // Placed in front-left of the parked G63, looking slightly past its hood toward the rear-right background
      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 5.45)
        .addScaledVector(this.rightVec, -3.55 + swayX);
      this.desiredPos.y = 1.12 + swayY;

      // Offset look target slightly left of the car so the G63 sits in the right-center third cleanly beside the title stack
      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, -0.6)
        .addScaledVector(this.rightVec, -1.05);
      this.desiredLook.y = 1.16;
      return;
    }

    const speedKmh = Math.abs(physics.forwardSpeed) * 3.6;
    const speedNorm = Math.min(1, speedKmh / 240);

    if (this.mode === 'chase') {
      const dist = 6.2 + speedNorm * 1.35;
      const height = 2.48 + speedNorm * 0.22;

      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, -dist)
        .addScaledVector(this.rightVec, -physics.steerAngle * 0.8);
      this.desiredPos.y = height;

      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 12 + speedNorm * 9);
      this.desiredLook.y = 1.32;
    } else if (this.mode === 'hood') {
      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 0.35)
        .addScaledVector(this.rightVec, -0.32);
      this.desiredPos.y = 1.72;

      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 28);
      this.desiredLook.y = 1.25;
    } else if (this.mode === 'bumper') {
      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 2.38);
      this.desiredPos.y = 0.72;

      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 34);
      this.desiredLook.y = 0.65;
    } else {
      if (!this.isDragging && !physics.engineRunning) {
        this.orbitYaw += dt * 0.16;
      }
      const totalYaw = h + this.orbitYaw;
      const horiz = Math.cos(this.orbitPitch) * this.orbitDistance;
      this.desiredPos.set(
        physics.worldPos.x + Math.sin(totalYaw) * horiz,
        1.15 + Math.sin(this.orbitPitch) * this.orbitDistance,
        physics.worldPos.z + Math.cos(totalYaw) * horiz,
      );
      this.desiredLook.copy(physics.worldPos);
      this.desiredLook.y = 1.2;
    }
  }

  public update(dt: number, physics: CarPhysics): void {
    this.computeTargets(physics, dt);

    if (this.screen === 'driving' && (this.mode === 'hood' || this.mode === 'bumper')) {
      this.currentPos.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
    } else {
      const rate = this.screen === 'intro' ? 5.5 : this.mode === 'chase' ? 8.5 : 11;
      const posSmooth = 1 - Math.exp(-rate * dt);
      const lookSmooth = 1 - Math.exp(-(rate + 3.5) * dt);
      this.currentPos.lerp(this.desiredPos, posSmooth);
      this.currentLook.lerp(this.desiredLook, lookSmooth);
    }

    const speedKmh = Math.abs(physics.forwardSpeed) * 3.6;
    const baseFov =
      this.screen === 'intro' ? 42 : this.mode === 'bumper' ? 66 : this.mode === 'hood' ? 60 : 54;
    const targetFov = baseFov + (this.screen === 'intro' ? 0 : Math.min(18, (speedKmh / 260) * 16));
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPos);

    if (this.shakeAmount > 0.002) {
      const mag = this.shakeAmount * 0.22;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag * 0.7;
      this.shakeAmount *= Math.exp(-9 * dt);
    } else {
      this.shakeAmount = 0;
    }

    this.camera.lookAt(this.currentLook);
  }
}
