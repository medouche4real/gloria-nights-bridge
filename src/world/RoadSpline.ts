import * as THREE from 'three';
import type { CornerSeverity, RoadSample, TurnDirection, UpcomingCorner } from '../types';

export const ROAD_HALF_WIDTH = 7.6; // Total asphalt + shoulder width = 15.2m
export const DRIVABLE_HALF_WIDTH = 6.95; // Guardrail inner clearance
export const LANE_CENTERS: readonly number[] = [-5.1, -1.7, 1.7, 5.1];

const KNOT_SPACING = 4; // meters per spline knot

type SegmentKind = 'straight' | 'sweep' | 'sharp' | 'hairpin';

interface RoadSegmentMeta {
  sStart: number;
  sEnd: number;
  kind: SegmentKind;
  peakCurvature: number; // signed rad/m (+ left, - right)
}

interface RoadKnot {
  s: number;
  x: number;
  z: number;
  heading: number;
  curvature: number;
}

/** Smooth 0 -> 1 -> 0 envelope using quintic smoothstep transitions for clothoid-like curves. */
function curveEnvelope(t: number): number {
  const ramp = 0.24;
  if (t <= 0 || t >= 1) return 0;
  if (t < ramp) {
    const u = t / ramp;
    return u * u * u * (u * (u * 6 - 15) + 10);
  }
  if (t > 1 - ramp) {
    const u = (1 - t) / ramp;
    return u * u * u * (u * (u * 6 - 15) + 10);
  }
  return 1;
}

/**
 * Endless procedural highway bridge centerline with smooth clothoid transitions,
 * gentle sweeping curves, and occasional SHARP / HAIRPIN bends.
 */
export class RoadSpline {
  private knots: RoadKnot[] = [];
  private baseKnotIndex = 0;
  private segments: RoadSegmentMeta[] = [];
  private generatedEndS = 0;
  private rngState = 0x5f3759df;
  private segmentCounter = 0;
  private lastTurnSign = 1;

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.knots = [
      {
        s: 0,
        x: 0,
        z: 0,
        heading: 0,
        curvature: 0,
      },
    ];
    this.baseKnotIndex = 0;
    this.segments = [];
    this.generatedEndS = 0;
    this.rngState = 0x5f3759df;
    this.segmentCounter = 0;
    this.lastTurnSign = 1;

    // Initial iconic straight bridge launch section
    this.appendSegment('straight', 240, 0);
    this.ensureGeneratedUpTo(1200);
  }

  private nextRandom(): number {
    // Mulberry32 deterministic PRNG for reproducible, smoothly paced bridge layout
    let t = (this.rngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private randRange(min: number, max: number): number {
    return min + (max - min) * this.nextRandom();
  }

  private appendSegment(kind: SegmentKind, lengthMeters: number, peakCurvature: number): void {
    const snappedLength = Math.max(KNOT_SPACING, Math.round(lengthMeters / KNOT_SPACING) * KNOT_SPACING);
    const sStart = this.generatedEndS;
    const sEnd = sStart + snappedLength;
    const steps = Math.round(snappedLength / KNOT_SPACING);

    this.segments.push({
      sStart,
      sEnd,
      kind,
      peakCurvature,
    });

    let last = this.knots[this.knots.length - 1]!;
    for (let i = 1; i <= steps; i++) {
      const t0 = (i - 1) / steps;
      const tMid = (i - 0.5) / steps;
      const t1 = i / steps;

      const k0 = peakCurvature * curveEnvelope(t0);
      const kMid = peakCurvature * curveEnvelope(tMid);
      const k1 = peakCurvature * curveEnvelope(t1);

      // RK2 midpoint integration for exact smooth road geometry
      const headingMid = last.heading + k0 * (KNOT_SPACING * 0.5);
      const nextHeading = last.heading + kMid * KNOT_SPACING;

      // Heading 0 points along -Z; positive heading turns left (-X)
      const dx = -Math.sin(headingMid) * KNOT_SPACING;
      const dz = -Math.cos(headingMid) * KNOT_SPACING;

      const nextKnot: RoadKnot = {
        s: sStart + i * KNOT_SPACING,
        x: last.x + dx,
        z: last.z + dz,
        heading: nextHeading,
        curvature: k1,
      };
      this.knots.push(nextKnot);
      last = nextKnot;
    }

    this.generatedEndS = sEnd;
  }

  private generateNextSegment(): void {
    this.segmentCounter += 1;

    // Alternate straights with curved bridge sections
    if (this.segmentCounter % 2 === 0) {
      const straightLen = this.randRange(110, 220);
      this.appendSegment('straight', straightLen, 0);
      return;
    }

    // Flip turn sign most of the time so the bridge doesn't spiral tightly onto itself
    const flip = this.nextRandom() < 0.72;
    const sign = flip ? -this.lastTurnSign : this.lastTurnSign;
    this.lastTurnSign = sign;

    const roll = this.nextRandom();
    // Periodically inject dramatic SHARP and HAIRPIN corners after initial sweeps
    if (this.segmentCounter >= 7 && roll > 0.83) {
      // Hairpin bend (~115 to 140 degrees total turn)
      const len = this.randRange(148, 176);
      const peakK = sign * this.randRange(0.0135, 0.0165);
      this.appendSegment('hairpin', len, peakK);
    } else if (this.segmentCounter >= 3 && roll > 0.56) {
      // Sharp bend (~55 to 85 degrees total turn)
      const len = this.randRange(120, 160);
      const peakK = sign * this.randRange(0.0078, 0.0108);
      this.appendSegment('sharp', len, peakK);
    } else {
      // Gentle sweeping suspension-bridge curve
      const len = this.randRange(180, 300);
      const peakK = sign * this.randRange(0.0018, 0.0042);
      this.appendSegment('sweep', len, peakK);
    }
  }

  public ensureGeneratedUpTo(targetS: number): void {
    while (this.generatedEndS < targetS) {
      this.generateNextSegment();
    }
  }

  public pruneBehind(minS: number): void {
    const targetBaseIndex = Math.max(0, Math.floor(minS / KNOT_SPACING));
    const dropCount = targetBaseIndex - this.baseKnotIndex;
    if (dropCount > 64 && this.knots.length - dropCount > 32) {
      this.knots.splice(0, dropCount);
      this.baseKnotIndex = targetBaseIndex;
      const earliestS = this.baseKnotIndex * KNOT_SPACING;
      while (this.segments.length > 0 && this.segments[0]!.sEnd < earliestS) {
        this.segments.shift();
      }
    }
  }

  public sample(s: number, target?: RoadSample): RoadSample {
    const out: RoadSample = target ?? {
      s: 0,
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      heading: 0,
      curvature: 0,
    };

    const clampedS = Math.max(this.baseKnotIndex * KNOT_SPACING, s);
    if (clampedS > this.generatedEndS - KNOT_SPACING * 4) {
      this.ensureGeneratedUpTo(clampedS + 800);
    }

    const exactIdx = clampedS / KNOT_SPACING - this.baseKnotIndex;
    const i0 = Math.max(0, Math.min(this.knots.length - 2, Math.floor(exactIdx)));
    const alpha = Math.max(0, Math.min(1, exactIdx - i0));

    const k0 = this.knots[i0]!;
    const k1 = this.knots[i0 + 1]!;

    const x = k0.x + (k1.x - k0.x) * alpha;
    const z = k0.z + (k1.z - k0.z) * alpha;
    const heading = k0.heading + (k1.heading - k0.heading) * alpha;
    const curvature = k0.curvature + (k1.curvature - k0.curvature) * alpha;

    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);

    out.s = clampedS;
    out.position.set(x, 0, z);
    // Forward tangent along -Z at heading = 0
    out.tangent.set(-sinH, 0, -cosH);
    // Right vector along +X at heading = 0
    out.right.set(cosH, 0, -sinH);
    out.heading = heading;
    out.curvature = curvature;

    return out;
  }

  /**
   * Returns the nearest upcoming SHARP or HAIRPIN bend within lookahead distance
   * for the pace-note HUD banner.
   */
  public getUpcomingCorner(currentS: number, speedMps: number): UpcomingCorner | null {
    const maxLookahead = Math.max(130, Math.min(280, speedMps * 4.8 + 80));
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i]!;
      if (seg.kind !== 'sharp' && seg.kind !== 'hairpin') continue;

      const distToEntry = seg.sStart - currentS;
      const distToExit = seg.sEnd - currentS;

      // Show while approaching or through the first half of the bend
      if (distToEntry <= maxLookahead && distToExit > 35) {
        const severity: CornerSeverity = seg.kind;
        const direction: TurnDirection = seg.peakCurvature > 0 ? 'left' : 'right';
        return {
          severity,
          direction,
          distance: Math.max(0, Math.round(distToEntry)),
        };
      }
    }
    return null;
  }
}
