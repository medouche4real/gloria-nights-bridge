import * as THREE from 'three';
import type { AppScreen, CameraMode } from '../types';
import type { CarPhysics } from '../physics/CarPhysics';

const CAMERA_MODES: readonly CameraMode[] = ['chase', 'hood', 'bumper', 'orbit'];

/**
 * Multi-mode camera rig supporting:
 * - Tight, low-angle 3/4 front-left title screen hero framing (#intro)
 * - Tightened gameplay chase camera with speed/acceleration FOV kick and subtle suspension squat/roll
 * - Hood, bumper, and interactive drag/zoom orbit cameras
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'chase';
  public screen: AppScreen = 'intro';

  private orbitYaw = 0.52;
  private orbitPitch = 0.22;
  private orbitDistance = 7.6;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private readonly currentPos = new THREE.Vector3(-2, 1.05, 13);
  private readonly currentLook = new THREE.Vector3(0.5, 1.08, 18);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();

  private shakeAmount = 0;
  private heroSwayTime = 0;
  private smoothedCamRoll = 0;
  private smoothedAccelKick = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.15, 1450);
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
        this.orbitDistance = THREE.MathUtils.clamp(this.orbitDistance + e.deltaY * 0.004, 4.2, 15);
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

    // Tight, low-angle 3/4 front-left hero framing matching photo-3.png
    if (this.screen === 'intro') {
      this.heroSwayTime += dt;
      const swayX = Math.sin(this.heroSwayTime * 0.32) * 0.11;
      const swayY = Math.cos(this.heroSwayTime * 0.25) * 0.028;

      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 4.35)
        .addScaledVector(this.rightVec, -2.75 + swayX);
      this.desiredPos.y = 1.02 + swayY;

      // Slight left look offset keeps the G63 boldly framed in the right-center third beside the title stack
      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, -0.45)
        .addScaledVector(this.rightVec, -0.78);
      this.desiredLook.y = 1.08;
      return;
    }

    const speedKmh = Math.abs(physics.forwardSpeed) * 3.6;
    const speedNorm = Math.min(1, speedKmh / 245);

    // Smooth acceleration/braking kick for visceral V8 launch pullback & nose-dive compression
    const rawAccelKick = THREE.MathUtils.clamp(physics.longitudinalAccel / 12, -0.65, 1.0);
    this.smoothedAccelKick += (rawAccelKick - this.smoothedAccelKick) * Math.min(1, dt * 6.5);

    if (this.mode === 'chase') {
      // Tighter, lower chase framing matching photo-1.png & photo-2.png
      const dist = 5.05 + speedNorm * 0.92 + this.smoothedAccelKick * 0.34;
      const height = 2.06 + speedNorm * 0.16 - this.smoothedAccelKick * 0.05;

      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, -dist)
        .addScaledVector(this.rightVec, -physics.steerAngle * 0.65 - physics.headingError * 0.45);
      this.desiredPos.y = height;

      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 13.5 + speedNorm * 10);
      this.desiredLook.y = 1.24 - this.smoothedAccelKick * 0.04;
    } else if (this.mode === 'hood') {
      this.desiredPos
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 0.35)
        .addScaledVector(this.rightVec, -0.32);
      this.desiredPos.y = 1.72;

      this.desiredLook
        .copy(physics.worldPos)
        .addScaledVector(this.forwardVec, 28);
      this.desiredLook.y = 1.24;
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
      this.desiredLook.y = 1.18;
    }
  }

  public update(dt: number, physics: CarPhysics): void {
    this.computeTargets(physics, dt);

    if (this.screen === 'driving' && (this.mode === 'hood' || this.mode === 'bumper')) {
      this.currentPos.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
    } else {
      const rate = this.screen === 'intro' ? 5.8 : this.mode === 'chase' ? 10.5 : 11.5;
      const posSmooth = 1 - Math.exp(-rate * dt);
      const lookSmooth = 1 - Math.exp(-(rate + 4) * dt);
      this.currentPos.lerp(this.desiredPos, posSmooth);
      this.currentLook.lerp(this.desiredLook, lookSmooth);
    }

    // Speed-based FOV kick + dynamic V8 acceleration surge
    const speedKmh = Math.abs(physics.forwardSpeed) * 3.6;
    const speedFovBoost = Math.min(18.5, Math.pow(speedKmh / 240, 1.15) * 18.5);
    const accelFovKick = Math.max(-2.2, this.smoothedAccelKick * 3.2);
    const baseFov =
      this.screen === 'intro' ? 40 : this.mode === 'bumper' ? 66 : this.mode === 'hood' ? 58 : 52;
    const targetFov = baseFov + (this.screen === 'intro' ? 0 : speedFovBoost + accelFovKick);

    if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 7.5);
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPos);

    if (this.shakeAmount > 0.002) {
      const mag = this.shakeAmount * 0.2;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag * 0.65;
      this.shakeAmount *= Math.exp(-9 * dt);
    } else {
      this.shakeAmount = 0;
    }

    this.camera.lookAt(this.currentLook);

    // Subtle dynamic camera banking into corners during chase view
    const targetRoll =
      this.screen === 'driving' && this.mode === 'chase'
        ? THREE.MathUtils.clamp(physics.lateralAccel * 0.0012, -0.026, 0.026)
        : 0;
    this.smoothedCamRoll += (targetRoll - this.smoothedCamRoll) * Math.min(1, dt * 8);
    if (Math.abs(this.smoothedCamRoll) > 0.0002) {
      this.camera.rotateZ(this.smoothedCamRoll);
    }
  }
}
