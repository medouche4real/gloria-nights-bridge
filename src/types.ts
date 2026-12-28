import type * as THREE from 'three';

export type AppScreen = 'intro' | 'driving';

export type GameMode = 'weave' | 'drift';

export type LanguageCode = 'en' | 'ar' | 'tr';

export type GearValue = 'P' | 'R' | 'N' | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type CameraMode = 'chase' | 'hood' | 'bumper' | 'orbit';

export type HeadlightMode = 'off' | 'low' | 'high';

export type LookPreset = 'gloria' | 'neon' | 'cold' | 'mono';

export type WeatherPreset = 'clear' | 'drizzle' | 'fog';

export type SteeringMode = 'arrows' | 'wheel' | 'slider';

export type CornerSeverity = 'sharp' | 'hairpin';

export type TurnDirection = 'left' | 'right';

export interface RoadSample {
  /** Longitudinal distance along the endless bridge in meters. */
  s: number;
  /** World-space center point on the road surface (y = 0). */
  position: THREE.Vector3;
  /** Unit forward tangent along the bridge. */
  tangent: THREE.Vector3;
  /** Unit right-hand lateral axis (positive = right lanes). */
  right: THREE.Vector3;
  /** World heading angle in radians (0 = -Z, positive = turning left/CCW around Y). */
  heading: number;
  /** Signed curvature kappa = dHeading/ds (rad/m). Positive = left curve, negative = right curve. */
  curvature: number;
}

export interface UpcomingCorner {
  severity: CornerSeverity;
  direction: TurnDirection;
  distance: number;
}

export interface RivalDriver {
  id: string;
  name: string;
  color: string;
  relativeMeters: number;
  score: number;
  speedMps: number;
  paused: boolean;
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
}

export interface TelemetrySnapshot {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  redlineRpm: number;
  gear: GearValue;
  engineRunning: boolean;
  engineStarting: boolean;
  sportMode: boolean;
  headlights: HeadlightMode;
  cameraMode: CameraMode;
  braking: boolean;
  drifting: boolean;
  scoreNow: number;
  scoreBest: number;
  combo: number;
  comboTimer: number; // 0..1
  upcomingCorner: UpcomingCorner | null;
  rivals: readonly RivalDriver[];
}

export interface PaintSwatch {
  id: string;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
}

export interface GameSettings {
  paintId: string;
  sportMode: boolean;
  look: LookPreset;
  weather: WeatherPreset;
  volume: number; // 0..1
  steeringMode: SteeringMode;
  mirrorTouch: boolean;
  forceTouch: boolean;
  language: LanguageCode;
  mode: GameMode;
  nickname: string;
}
