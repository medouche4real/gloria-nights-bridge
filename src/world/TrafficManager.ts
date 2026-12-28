import * as THREE from 'three';
import type { RoadSample } from '../types';
import { LANE_CENTERS, RoadSpline } from './RoadSpline';

export interface TrafficCar {
  id: number;
  mesh: THREE.Group;
  materials: THREE.Material[];
  s: number;
  laneIndex: number;
  lateralOffset: number;
  speedMps: number;
  halfWidth: number;
  halfLength: number;
  worldPos: THREE.Vector3;
  heading: number;
  nearMissAwarded: boolean;
  hitCooldown: number;
  /** When > 0, car is ghosted (semi-transparent & pass-through) after collision recovery. */
  ghostTimer: number;
}

type TrafficStyle = 'van' | 'sedan' | 'suv' | 'boxTruck' | 'coupe';

const TRAFFIC_COLORS = [
  0xd5dae2, // Silver/white Sprinter van
  0x222732, // Dark charcoal sedan
  0xc93545, // Red sporty coupe
  0x2d3848, // Midnight metallic SUV
  0xe4e7ec, // White commercial box truck
  0x969eab, // Metallic silver van/sedan
  0x171b22, // Obsidian SUV
  0x3b4554, // Steel grey sedan
  0xdbe0e8, // Pearl white hatchback/coupe
  0x2a2422, // Dark bronze SUV
];

const TRAFFIC_COUNT = 22;

/**
 * Multi-lane AI traffic pool featuring delivery vans, sedans, SUVs, box trucks, and coupes.
 * Spawns early across all lanes so the highway immediately feels alive while preserving
 * clean weaving gaps and semi-transparent collision ghosting recovery.
 */
export class TrafficManager {
  private readonly scene: THREE.Scene;
  private readonly road: RoadSpline;
  private readonly cars: TrafficCar[] = [];
  private readonly sampleScratch: RoadSample = {
    s: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    heading: 0,
    curvature: 0,
  };

  constructor(scene: THREE.Scene, road: RoadSpline) {
    this.scene = scene;
    this.road = road;

    const styles: TrafficStyle[] = ['van', 'sedan', 'suv', 'coupe', 'boxTruck'];
    for (let i = 0; i < TRAFFIC_COUNT; i++) {
      const style = styles[i % styles.length]!;
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length]!;
      const built = this.buildTrafficMesh(style, color);
      this.scene.add(built.group);

      this.cars.push({
        id: i,
        mesh: built.group,
        materials: built.materials,
        s: 0,
        laneIndex: i % LANE_CENTERS.length,
        lateralOffset: LANE_CENTERS[i % LANE_CENTERS.length]!,
        speedMps: 24,
        halfWidth: built.halfWidth,
        halfLength: built.halfLength,
        worldPos: new THREE.Vector3(),
        heading: 0,
        nearMissAwarded: false,
        hitCooldown: 0,
        ghostTimer: 0,
      });
    }

    // Start traffic visibly ahead from the very first frame (player starts at s = 18)
    this.reset(18);
  }

  private buildTrafficMesh(
    style: TrafficStyle,
    colorHex: number,
  ): { group: THREE.Group; materials: THREE.Material[]; halfWidth: number; halfLength: number } {
    const group = new THREE.Group();
    const paintMat = new THREE.MeshStandardMaterial({
      color: style === 'boxTruck' ? 0xdce0e6 : colorHex,
      roughness: style === 'boxTruck' || style === 'van' ? 0.42 : 0.28,
      metalness: style === 'boxTruck' ? 0.22 : 0.58,
      transparent: false,
      opacity: 1,
    });
    const cabMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.36,
      metalness: 0.48,
      transparent: false,
      opacity: 1,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x090d16,
      roughness: 0.12,
      metalness: 0.42,
      transparent: false,
      opacity: 1,
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x0e1014,
      roughness: 0.85,
      transparent: false,
      opacity: 1,
    });
    const headlightMat = new THREE.MeshBasicMaterial({
      color: 0xfff4dc,
      transparent: false,
      opacity: 1,
    });
    const taillightMat = new THREE.MeshBasicMaterial({
      color: 0xff1e1c,
      transparent: false,
      opacity: 1,
    });

    const materials: THREE.Material[] = [paintMat, cabMat, glassMat, wheelMat, headlightMat, taillightMat];

    let halfWidth = 0.94;
    let halfLength = 2.22;

    if (style === 'boxTruck') {
      halfWidth = 1.12;
      halfLength = 3.25;

      const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.24, 2.28, 4.7), paintMat);
      cargo.position.set(0, 1.92, 0.78);
      group.add(cargo);

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.42, 6.2), wheelMat);
      chassis.position.set(0, 0.62, 0);
      group.add(chassis);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.08, 1.56, 1.65), cabMat);
      cab.position.set(0, 1.48, -2.35);
      group.add(cab);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 0.06), glassMat);
      windshield.position.set(0, 1.72, -3.19);
      group.add(windshield);

      const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const sx of [-1, 1] as const) {
        for (const sz of [-2.2, 1.85] as const) {
          const w = new THREE.Mesh(wheelGeo, wheelMat);
          w.position.set(sx * 1.0, 0.42, sz);
          group.add(w);
        }

        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), headlightMat);
        hl.position.set(sx * 0.76, 0.94, -3.2);
        group.add(hl);

        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.06), taillightMat);
        tl.position.set(sx * 0.78, 0.76, 3.15);
        group.add(tl);

        const marker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.05), taillightMat);
        marker.position.set(sx * 0.96, 2.94, 3.14);
        group.add(marker);
      }
    } else if (style === 'van') {
      halfWidth = 1.02;
      halfLength = 2.78;

      const body = new THREE.Mesh(new THREE.BoxGeometry(2.04, 1.98, 5.4), paintMat);
      body.position.set(0, 1.42, 0.08);
      group.add(body);

      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.72, 0.95), paintMat);
      hood.position.set(0, 0.88, -2.32);
      group.add(hood);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.74, 0.06), glassMat);
      windshield.position.set(0, 1.68, -2.62);
      windshield.rotation.x = 0.26;
      group.add(windshield);

      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.84, 0.03), wheelMat);
      seam.position.set(0, 1.38, 2.79);
      group.add(seam);

      const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.25, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1.72, 1.7] as const) {
          const w = new THREE.Mesh(wheelGeo, wheelMat);
          w.position.set(sx * 0.96, 0.38, sz);
          group.add(w);
        }

        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), headlightMat);
        hl.position.set(sx * 0.74, 0.82, -2.81);
        group.add(hl);

        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.06), taillightMat);
        tl.position.set(sx * 0.9, 1.02, 2.79);
        group.add(tl);
      }
    } else if (style === 'suv') {
      // Modern crossover / luxury traffic SUV
      halfWidth = 0.98;
      halfLength = 2.38;

      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.74, 4.74), paintMat);
      lower.position.set(0, 0.76, 0);
      group.add(lower);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.62, 2.72), paintMat);
      cabin.position.set(0, 1.42, 0.36);
      group.add(cabin);

      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.77, 0.46, 2.34), glassMat);
      glass.position.set(0, 1.44, 0.36);
      group.add(glass);

      const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.26, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1.46, 1.46] as const) {
          const w = new THREE.Mesh(wheelGeo, wheelMat);
          w.position.set(sx * 0.94, 0.38, sz);
          group.add(w);
        }

        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.06), headlightMat);
        hl.position.set(sx * 0.68, 0.82, -2.38);
        group.add(hl);

        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.06), taillightMat);
        tl.position.set(sx * 0.68, 0.88, 2.38);
        group.add(tl);
      }

      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.048, 0.05), taillightMat);
      lightBar.position.set(0, 0.88, 2.385);
      group.add(lightBar);
    } else {
      const isCoupe = style === 'coupe';
      const bodyW = isCoupe ? 1.88 : 1.84;
      const bodyH = isCoupe ? 0.54 : 0.62;
      const bodyL = isCoupe ? 4.38 : 4.52;
      const cabinW = isCoupe ? 1.52 : 1.6;
      const cabinH = isCoupe ? 0.42 : 0.5;
      const cabinL = isCoupe ? 1.92 : 2.26;
      const cabinZ = isCoupe ? 0.28 : 0.18;

      halfWidth = bodyW * 0.5;
      halfLength = bodyL * 0.5;

      const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyL), paintMat);
      body.position.set(0, 0.34 + bodyH * 0.5, 0);
      group.add(body);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinW, cabinH, cabinL), paintMat);
      cabin.position.set(0, 0.34 + bodyH + cabinH * 0.46, cabinZ);
      group.add(cabin);

      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(cabinW + 0.03, cabinH * 0.72, cabinL * 0.84),
        glassMat,
      );
      glass.position.set(0, 0.34 + bodyH + cabinH * 0.48, cabinZ);
      group.add(glass);

      const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const w = new THREE.Mesh(wheelGeo, wheelMat);
          w.position.set(sx * (bodyW * 0.48), 0.34, sz * (bodyL * 0.31));
          group.add(w);
        }

        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.06), headlightMat);
        hl.position.set(sx * (bodyW * 0.35), 0.66, -bodyL * 0.5 - 0.01);
        group.add(hl);

        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.06), taillightMat);
        tl.position.set(sx * (bodyW * 0.34), 0.68, bodyL * 0.5 + 0.01);
        group.add(tl);
      }

      const strip = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.74, 0.045, 0.05), taillightMat);
      strip.position.set(0, 0.68, bodyL * 0.5 + 0.012);
      group.add(strip);
    }

    return { group, materials, halfWidth, halfLength };
  }

  public triggerGhosting(car: TrafficCar, duration = 1.65): void {
    car.ghostTimer = Math.max(car.ghostTimer, duration);
    this.applyCarOpacity(car, 0.32);
  }

  private applyCarOpacity(car: TrafficCar, opacity: number): void {
    const isTransparent = opacity < 0.99;
    for (const mat of car.materials) {
      if (mat.transparent !== isTransparent) {
        mat.transparent = isTransparent;
        mat.needsUpdate = true;
      }
      mat.opacity = opacity;
    }
  }

  private laneSpeedMps(laneIndex: number): number {
    const baseByLane = [29.5, 25.0, 21.2, 18.0];
    const base = baseByLane[laneIndex] ?? 22.5;
    return base + (Math.random() - 0.5) * 4.2;
  }

  private pickSafeSpawnPosition(minS: number, maxS: number, excludeId: number): { s: number; laneIndex: number } {
    for (let attempt = 0; attempt < 20; attempt++) {
      const laneIndex = Math.floor(Math.random() * LANE_CENTERS.length);
      const candidateS = minS + Math.random() * (maxS - minS);

      let blocked = false;
      let adjacentNear = 0;

      for (const other of this.cars) {
        if (other.id === excludeId) continue;
        const ds = Math.abs(other.s - candidateS);
        if (other.laneIndex === laneIndex && ds < 30) {
          blocked = true;
          break;
        }
        if (ds < 16) {
          adjacentNear += 1;
        }
      }

      if (!blocked && adjacentNear < 2) {
        return { s: candidateS, laneIndex };
      }
    }

    return {
      s: maxS + 20 + Math.random() * 34,
      laneIndex: Math.floor(Math.random() * LANE_CENTERS.length),
    };
  }

  private syncCarTransform(car: TrafficCar): void {
    this.road.sample(car.s, this.sampleScratch);
    car.worldPos
      .copy(this.sampleScratch.position)
      .addScaledVector(this.sampleScratch.right, car.lateralOffset);
    car.heading = this.sampleScratch.heading;

    car.mesh.position.copy(car.worldPos);
    car.mesh.rotation.set(0, car.heading, 0);
  }

  public reset(playerS: number): void {
    // Stagger traffic closely ahead starting at +32m across non-blocking lanes so the bridge is immediately alive
    const lanePattern = [3, 1, 0, 2, 3, 0, 1, 2];
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i]!;
      const laneIndex = lanePattern[i % lanePattern.length]!;
      car.laneIndex = laneIndex;
      car.lateralOffset = LANE_CENTERS[laneIndex]!;
      // Avoid spawning directly on top of player's starting lane (lane 2) inside first 55m
      const baseGap = i === 0 ? 32 : 34 + i * 20.5 + (i % 3) * 4.5;
      car.s = playerS + (laneIndex === 2 && baseGap < 62 ? baseGap + 36 : baseGap);
      car.speedMps = this.laneSpeedMps(laneIndex);
      car.nearMissAwarded = false;
      car.hitCooldown = 0;
      car.ghostTimer = 0;
      this.applyCarOpacity(car, 1);
      this.syncCarTransform(car);
    }
  }

  public update(dt: number, playerS: number): void {
    for (const car of this.cars) {
      if (car.hitCooldown > 0) {
        car.hitCooldown = Math.max(0, car.hitCooldown - dt);
      }

      if (car.ghostTimer > 0) {
        car.ghostTimer = Math.max(0, car.ghostTimer - dt);
        if (car.ghostTimer <= 0) {
          this.applyCarOpacity(car, 1);
        } else if (car.ghostTimer < 0.45) {
          const t = 1 - car.ghostTimer / 0.45;
          this.applyCarOpacity(car, 0.32 + t * 0.68);
        }
      }

      let desiredSpeed = car.speedMps;
      for (const other of this.cars) {
        if (other.id === car.id || other.laneIndex !== car.laneIndex) continue;
        const gap = other.s - car.s;
        if (gap > 0 && gap < 22) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(12, other.speedMps * 0.92));
        }
      }

      car.s += desiredSpeed * dt;

      const relS = car.s - playerS;
      if (relS < -55 || relS > 470) {
        const spawn = this.pickSafeSpawnPosition(playerS + 165, playerS + 430, car.id);
        car.s = spawn.s;
        car.laneIndex = spawn.laneIndex;
        car.lateralOffset = LANE_CENTERS[spawn.laneIndex]!;
        car.speedMps = this.laneSpeedMps(spawn.laneIndex);
        car.nearMissAwarded = false;
        car.hitCooldown = 0;
        car.ghostTimer = 0;
        this.applyCarOpacity(car, 1);
      }

      this.syncCarTransform(car);
    }
  }

  public getCars(): readonly TrafficCar[] {
    return this.cars;
  }
}
