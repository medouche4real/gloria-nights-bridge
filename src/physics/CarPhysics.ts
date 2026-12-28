import * as THREE from 'three';
import type { ControlInput, GearValue, RoadSample, UpcomingCorner } from '../types';
import type { EngineAudio } from '../audio/EngineAudio';
import { VEHICLE_CONFIG } from '../vehicle/vehicleConfig';
import { DRIVABLE_HALF_WIDTH, LANE_CENTERS, RoadSpline } from '../world/RoadSpline';
import type { TrafficCar } from '../world/TrafficManager';

export const MAX_RPM = 7000;
export const REDLINE_RPM = 5900;
const IDLE_RPM = 780;
const GEAR_RATIOS = [3.85, 2.58, 1.88, 1.42, 1.12, 0.89, 0.72] as const;
const BEST_SCORE_STORAGE_KEY = 'gloria-nights-best-score';

export interface PhysicsCallbacks {
  onStatusToast: (message: string) => void;
  onNearMiss: (points: number, combo: number) => void;
  onImpact: (severity: number) => void;
  onGhostTrafficCar: (car: TrafficCar) => void;
}

/**
 * AWD arcade-sim driving physics integrated cleanly along the endless curved RoadSpline.
 * Handles ignition flow (Park -> Start -> Drive), 7-speed automatic/sport shifting,
 * handbrake drifting, centripetal curve forces, guardrail/traffic collisions, and near-miss combos.
 */
export class CarPhysics {
  private readonly road: RoadSpline;
  private readonly audio: EngineAudio;
  private readonly callbacks: PhysicsCallbacks;

  // Road-relative state
  public s = 18;
  public lateralOffset = LANE_CENTERS[2]!; // Start neatly in lane 3
  public headingError = 0; // Yaw relative to road tangent (+ left, - right)
  public forwardSpeed = 0; // m/s (signed; negative in reverse)
  public lateralSpeed = 0; // m/s (+ right, - left)
  public steerAngle = 0; // visual front wheel steer angle (rad)

  // World-space synchronized transform
  public readonly worldPos = new THREE.Vector3();
  public worldHeading = 0;

  // Engine, transmission & telemetry
  public engineRunning = false;
  public engineStarting = false;
  private startTimer = 0;
  public sportMode = false;
  public gear: GearValue = 'P';
  private forwardGearIndex = 0; // 0..6 -> gears 1..7
  private shiftCooldown = 0;
  public rpm = 0;

  public lateralAccel = 0;
  public longitudinalAccel = 0;
  public braking = false;
  public drifting = false;
  public slipIntensity = 0;

  // Traffic weaving score & combo
  public scoreNow = 0;
  public scoreBest = 0;
  public combo = 0;
  public comboTimer = 0; // 0..1 normalized remaining time
  private comboTimeLeft = 0;
  private readonly comboDuration = 4.6;

  public upcomingCorner: UpcomingCorner | null = null;

  private readonly sampleScratch: RoadSample = {
    s: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    heading: 0,
    curvature: 0,
  };

  constructor(road: RoadSpline, audio: EngineAudio, callbacks: PhysicsCallbacks) {
    this.road = road;
    this.audio = audio;
    this.callbacks = callbacks;

    try {
      const saved = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      if (saved) {
        const parsed = Number.parseInt(saved, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          this.scoreBest = parsed;
        }
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }

    this.syncWorldTransform();
  }

  public startEngine(): void {
    if (this.engineRunning || this.engineStarting) return;
    this.engineStarting = true;
    this.startTimer = 0.68;
    this.audio.triggerStart();
    this.callbacks.onStatusToast('Igniting twin-turbo V8…');
  }

  public toggleIgnition(): void {
    if (!this.engineRunning && !this.engineStarting) {
      this.startEngine();
      return;
    }

    if (Math.abs(this.forwardSpeed) > 1.8) {
      this.callbacks.onStatusToast('Come to a stop to switch off the engine');
      return;
    }

    this.engineRunning = false;
    this.engineStarting = false;
    this.gear = 'P';
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.rpm = 0;
    this.callbacks.onStatusToast('Engine off · Parked');
  }

  public setSportMode(enabled: boolean): void {
    this.sportMode = enabled;
  }

  public resetToCenter(fullReset = false): void {
    if (fullReset) {
      this.s = 18;
      this.scoreNow = 0;
      this.combo = 0;
      this.comboTimeLeft = 0;
      this.comboTimer = 0;
    }
    this.lateralOffset = LANE_CENTERS[2]!;
    this.headingError = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.steerAngle = 0;
    this.drifting = false;
    this.slipIntensity = 0;
    this.forwardGearIndex = 0;
    this.gear = this.engineRunning ? 1 : 'P';
    this.syncWorldTransform();
    this.callbacks.onStatusToast('Reset to bridge centerline');
  }

  private saveBestScore(): void {
    if (this.scoreNow > this.scoreBest) {
      this.scoreBest = this.scoreNow;
      try {
        window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(this.scoreBest));
      } catch {
        // Ignore storage failures
      }
    }
  }

  private syncWorldTransform(): void {
    this.road.sample(this.s, this.sampleScratch);
    this.worldPos
      .copy(this.sampleScratch.position)
      .addScaledVector(this.sampleScratch.right, this.lateralOffset);
    this.worldHeading = this.sampleScratch.heading + this.headingError;
  }

  public update(dt: number, input: ControlInput, traffic: readonly TrafficCar[]): void {
    const prevSpeed = this.forwardSpeed;

    // Handle V8 starter crank sequence
    if (this.engineStarting) {
      this.startTimer -= dt;
      // Flare RPM on ignition bark then settle
      const p = 1 - Math.max(0, this.startTimer) / 0.68;
      this.rpm = p < 0.55 ? 380 + p * 600 : 2250 - (p - 0.55) * 2600;
      if (this.startTimer <= 0) {
        this.engineStarting = false;
        this.engineRunning = true;
        this.forwardGearIndex = 0;
        this.gear = 1;
        this.rpm = IDLE_RPM;
        this.callbacks.onStatusToast('V8 ready · Drive');
      }
      this.braking = true;
      this.syncWorldTransform();
      this.audio.update({
        engineRunning: true,
        rpm: this.rpm,
        throttle: 0.35,
        speedKmh: 0,
        slipIntensity: 0,
        sportMode: this.sportMode,
      });
      return;
    }

    // Parked / engine off state
    if (!this.engineRunning) {
      this.forwardSpeed *= Math.exp(-8 * dt);
      this.lateralSpeed *= Math.exp(-10 * dt);
      this.rpm = Math.max(0, this.rpm - 2600 * dt);
      this.gear = 'P';
      this.braking = input.brake > 0.05 || input.handbrake;
      this.steerAngle += (input.steer * 0.42 - this.steerAngle) * Math.min(1, dt * 8);
      this.syncWorldTransform();
      this.upcomingCorner = this.road.getUpcomingCorner(this.s, 0);
      this.audio.update({
        engineRunning: false,
        rpm: 0,
        throttle: 0,
        speedKmh: 0,
        slipIntensity: 0,
        sportMode: this.sportMode,
      });
      return;
    }

    // Sample current road frame
    this.road.sample(this.s, this.sampleScratch);
    const roadCurvature = this.sampleScratch.curvature;

    const absSpeed = Math.abs(this.forwardSpeed);
    const speedKmh = absSpeed * 3.6;

    // Longitudinal forces: V8 torque curve, drag, braking, reverse
    const maxForwardMps = this.sportMode ? 79.5 : 73.5; // ~286 km/h Sport, ~265 km/h Comfort
    const maxReverseMps = -15.5; // ~56 km/h reverse

    let accel = 0;
    const isReversing = this.gear === 'R';
    this.braking = false;

    if (input.handbrake) {
      this.braking = true;
      accel -= Math.sign(this.forwardSpeed) * 10.5;
    }

    if (!isReversing) {
      if (input.throttle > 0.02) {
        const gearRatio = GEAR_RATIOS[this.forwardGearIndex]!;
        const sportBoost = this.sportMode ? 1.18 : 1.0;
        const speedFalloff = Math.max(0.18, 1 - (this.forwardSpeed / maxForwardMps) ** 1.6);
        const driveAccel = (5.4 + gearRatio * 2.55) * sportBoost * speedFalloff;
        accel += input.throttle * driveAccel;
      }

      if (input.brake > 0.02) {
        this.braking = true;
        if (this.forwardSpeed > 0.45) {
          accel -= input.brake * 23.5;
        } else if (input.throttle < 0.05) {
          // Shift smoothly into Reverse when holding brake from a stop
          this.gear = 'R';
          this.forwardSpeed = -0.3;
        }
      }
    } else {
      // In Reverse gear
      if (input.brake > 0.02) {
        accel -= input.brake * 9.5;
      }
      if (input.throttle > 0.02) {
        this.braking = true;
        if (this.forwardSpeed < -0.45) {
          accel += input.throttle * 22;
        } else {
          this.forwardGearIndex = 0;
          this.gear = 1;
          this.forwardSpeed = 0.2;
        }
      }
    }

    // Aerodynamic drag + rolling resistance
    const drag = 0.00052 * this.forwardSpeed * Math.abs(this.forwardSpeed) + this.forwardSpeed * 0.055;
    accel -= drag;

    this.forwardSpeed += accel * dt;
    this.forwardSpeed = THREE.MathUtils.clamp(this.forwardSpeed, maxReverseMps, maxForwardMps);
    if (Math.abs(this.forwardSpeed) < 0.08 && input.throttle < 0.02 && input.brake < 0.02) {
      this.forwardSpeed = 0;
    }

    // Visual front wheel steering angle (speed-attenuated for crisp high-speed highway weaving)
    const speedSteerScale = 1 / (1 + speedKmh * 0.012);
    const maxWheelSteer = 0.52 * (0.35 + 0.65 * speedSteerScale);
    const targetWheelSteer = input.steer * maxWheelSteer;
    this.steerAngle += (targetWheelSteer - this.steerAngle) * Math.min(1, dt * 13);

    // Steering yaw dynamics & handbrake AWD drifting
    const speedFactor = Math.min(1, absSpeed / 7.5);
    const directionSign = this.forwardSpeed >= -0.05 ? 1 : -1;
    const baseTurnRate = (this.sportMode ? 2.15 : 1.88) * speedSteerScale * (input.handbrake ? 1.48 : 1.0);
    const desiredYawRate = input.steer * baseTurnRate * speedFactor * directionSign;

    // Road curvature rotates the reference frame by (forwardSpeed * curvature)
    const roadTurnRate = this.forwardSpeed * roadCurvature;
    const netHeadingRate = desiredYawRate - roadTurnRate;

    this.headingError += netHeadingRate * dt;

    // Natural self-aligning caster torque + drift angle cap
    const maxHeadingErr = input.handbrake ? 0.68 : 0.42;
    const alignStrength = input.handbrake ? 1.45 : 3.6 + speedKmh * 0.012;
    if (Math.abs(input.steer) < 0.08) {
      this.headingError *= Math.exp(-alignStrength * dt);
    }
    this.headingError = THREE.MathUtils.clamp(this.headingError, -maxHeadingErr, maxHeadingErr);

    // Lateral velocity: heading projection + centripetal cornering push + tire lateral grip
    const headingSin = Math.sin(this.headingError);
    // Note: headingError > 0 turns left (-right), so lateral projection along +right is -forwardSpeed * sin(headingError)
    const desiredLatVel = -this.forwardSpeed * headingSin;
    const gripFactor = input.handbrake ? 2.4 : this.sportMode ? 9.8 : 8.6;
    const centripetalPush = this.forwardSpeed * this.forwardSpeed * roadCurvature * (input.handbrake ? 0.52 : 0.24);

    const prevLatSpeed = this.lateralSpeed;
    this.lateralSpeed += ((desiredLatVel - this.lateralSpeed) * Math.min(1, gripFactor * dt)) + centripetalPush * dt;

    // Integrate road-space position (s, lateralOffset)
    const cosErr = Math.cos(this.headingError);
    const ds = this.forwardSpeed * cosErr * dt;
    this.s = Math.max(4, this.s + ds);
    this.lateralOffset += this.lateralSpeed * dt;

    // Compute dynamic accelerations for SUV suspension body roll & pitch
    this.longitudinalAccel = (this.forwardSpeed - prevSpeed) / Math.max(0.001, dt);
    this.lateralAccel =
      (this.lateralSpeed - prevLatSpeed) / Math.max(0.001, dt) +
      this.forwardSpeed * desiredYawRate;

    // Drift detection & tire screech intensity
    const slipSpeed = Math.abs(this.lateralSpeed - desiredLatVel) + (input.handbrake ? Math.abs(this.headingError) * absSpeed * 0.35 : 0);
    this.drifting = absSpeed > 14 && (input.handbrake || Math.abs(this.headingError) > 0.22 || slipSpeed > 4.5);
    this.slipIntensity = this.drifting ? Math.min(1, (slipSpeed + Math.abs(this.headingError) * 10) / 14) : 0;

    // Soft guardrail bounce & recovery
    const maxLat = DRIVABLE_HALF_WIDTH - VEHICLE_CONFIG.halfWidth;
    if (Math.abs(this.lateralOffset) > maxLat) {
      const wallSign = Math.sign(this.lateralOffset);
      this.lateralOffset = wallSign * maxLat;
      const impactSpeed = Math.abs(this.lateralSpeed);
      this.lateralSpeed = -wallSign * Math.max(2.2, impactSpeed * 0.42);
      this.headingError *= 0.45;
      this.forwardSpeed *= 0.91;
      if (impactSpeed > 2.5) {
        const sev = Math.min(1, impactSpeed / 12);
        this.audio.triggerImpact(sev * 0.7);
        this.callbacks.onImpact(sev * 0.65);
        if (sev > 0.5 && this.combo > 0) {
          this.combo = 0;
          this.comboTimeLeft = 0;
          this.comboTimer = 0;
        }
      }
    }

    // Automatic / Sport 7-speed transmission & RPM calculation
    this.updateTransmission(dt, input.throttle);

    // Check collisions & near-miss traffic weaving combos
    this.checkTrafficInteractions(traffic);

    // Update combo decay timer
    if (this.comboTimeLeft > 0) {
      this.comboTimeLeft = Math.max(0, this.comboTimeLeft - dt);
      this.comboTimer = this.comboTimeLeft / this.comboDuration;
      if (this.comboTimeLeft <= 0) {
        this.combo = 0;
      }
    } else {
      this.comboTimer = 0;
    }

    // Update upcoming SHARP / HAIRPIN pace notes
    this.upcomingCorner = this.road.getUpcomingCorner(this.s, Math.max(0, this.forwardSpeed));

    // Synchronize world transform & V8 audio
    this.syncWorldTransform();
    this.audio.update({
      engineRunning: true,
      rpm: this.rpm,
      throttle: input.throttle,
      speedKmh,
      slipIntensity: this.slipIntensity,
      sportMode: this.sportMode,
    });
  }

  private updateTransmission(dt: number, throttle: number): void {
    if (this.shiftCooldown > 0) {
      this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    }

    if (this.gear === 'R') {
      const targetRpm = IDLE_RPM + Math.abs(this.forwardSpeed) * 265 + throttle * 450;
      this.rpm += (Math.min(MAX_RPM, targetRpm) - this.rpm) * Math.min(1, dt * 11);
      return;
    }

    const ratio = GEAR_RATIOS[this.forwardGearIndex]!;
    const wheelRpm = (Math.max(0, this.forwardSpeed) / (2 * Math.PI * VEHICLE_CONFIG.wheelRadius)) * 60;
    const rawEngineRpm = wheelRpm * ratio * 3.18;
    const revSlip = throttle * (this.drifting ? 950 : 320);
    const targetRpm = THREE.MathUtils.clamp(Math.max(IDLE_RPM, rawEngineRpm + revSlip), IDLE_RPM, MAX_RPM);

    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 14);

    // Auto shift points (Comfort vs Sport)
    const upshiftRpm = this.sportMode ? 6580 : 5450;
    const downshiftRpm = this.sportMode ? 3350 : 2150;

    if (this.shiftCooldown <= 0) {
      if (this.rpm >= upshiftRpm && this.forwardGearIndex < GEAR_RATIOS.length - 1 && throttle > 0.15) {
        this.forwardGearIndex += 1;
        this.shiftCooldown = this.sportMode ? 0.24 : 0.34;
        this.rpm = Math.max(IDLE_RPM + 1200, this.rpm * 0.72);
        this.audio.triggerShiftPop(this.sportMode);
      } else if (this.rpm <= downshiftRpm && this.forwardGearIndex > 0) {
        this.forwardGearIndex -= 1;
        this.shiftCooldown = 0.25;
        this.rpm = Math.min(MAX_RPM - 350, this.rpm * 1.28);
      }
    }

    this.gear = (this.forwardGearIndex + 1) as GearValue;
  }

  private checkTrafficInteractions(traffic: readonly TrafficCar[]): void {
    const playerHalfW = VEHICLE_CONFIG.halfWidth;
    const playerHalfL = VEHICLE_CONFIG.halfLength;
    const speedKmh = this.forwardSpeed * 3.6;

    for (const car of traffic) {
      if (car.ghostTimer > 0) continue;

      const ds = this.s - car.s;
      const absDs = Math.abs(ds);
      if (absDs > 14) continue;

      const dLat = this.lateralOffset - car.lateralOffset;
      const absDLat = Math.abs(dLat);
      const minLat = playerHalfW + car.halfWidth;
      const minS = playerHalfL + car.halfLength;

      // 1. Direct collision bounce + brief semi-transparent ghosting so player never gets stuck
      if (absDs < minS && absDLat < minLat) {
        if (car.hitCooldown <= 0) {
          car.hitCooldown = 0.65;
          const relSpeed = Math.abs(this.forwardSpeed - car.speedMps);
          const severity = Math.min(1, 0.3 + relSpeed / 40);

          if (absDLat / minLat > absDs / minS) {
            const pushSign = dLat >= 0 ? 1 : -1;
            this.lateralOffset = car.lateralOffset + pushSign * (minLat + 0.22);
            this.lateralSpeed = pushSign * Math.max(4.2, Math.abs(this.lateralSpeed) * 0.6);
            this.forwardSpeed *= 0.84;
          } else {
            this.forwardSpeed = Math.max(10, car.speedMps * 0.72);
          }

          this.audio.triggerImpact(severity);
          this.callbacks.onImpact(severity);
          this.callbacks.onGhostTrafficCar(car);

          if (this.combo > 0) {
            this.combo = 0;
            this.comboTimeLeft = 0;
            this.comboTimer = 0;
          }
          car.nearMissAwarded = true;
        }
        continue;
      }

      // 2. High-speed Near-Miss weaving detection
      if (
        !car.nearMissAwarded &&
        speedKmh >= 70 &&
        ds > -0.8 &&
        ds < minS + 2.4 &&
        absDLat >= minLat &&
        absDLat <= minLat + 1.85
      ) {
        car.nearMissAwarded = true;
        this.combo += 1;
        this.comboTimeLeft = this.comboDuration;
        this.comboTimer = 1;

        const closenessBonus = 1 + (1 - (absDLat - minLat) / 1.85) * 0.85;
        const points = Math.round((100 + speedKmh * 1.35) * closenessBonus * this.combo);
        this.scoreNow += points;
        this.saveBestScore();

        this.audio.triggerNearMiss(this.combo);
        this.callbacks.onNearMiss(points, this.combo);
      }
    }
  }
}
