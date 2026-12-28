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

type TrafficStyle = 'sedan' | 'van' | 'boxTruck' | 'coupe';

const TRAFFIC_COLORS = [
  0xd4d8de, // Silver/white delivery van
  0x222731, // Dark charcoal sedan
  0xc93545, // Red sporty hatchback/coupe (visible in gameplay screenshots)
  0xe4e6ea, // White box truck / cargo
  0x2c3645, // Midnight blue sedan
  0x8f96a2, // Metallic silver van
  0x181b21, // Obsidian coupe
  0x48505c, // Slate sedan
];

const TRAFFIC_COUNT = 16;

/**
 * Multi-lane AI traffic pool featuring delivery vans, box trucks, sedans, and coupes,
 * with headlights, taillights, safe lane-weaving gaps, and collision ghosting recovery.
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

    const styles: TrafficStyle[] = ['van', 'sedan', 'boxTruck', 'coupe'];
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

    this.reset(0);
  }

  private buildTrafficMesh(
    style: TrafficStyle,
    colorHex: number,
  ): { group: THREE.Group; materials: THREE.Material[]; halfWidth: number; halfLength: number } {
    const group = new THREE.Group();
    const paintMat = new THREE.MeshStandardMaterial({
      color: style === 'boxTruck' ? 0xdce0e6 : colorHex,
      roughness: style === 'boxTruck' || style === 'van' ? 0.42 : 0.3,
      metalness: style === 'boxTruck' ? 0.25 : 0.56,
      transparent: false,
      opacity: 1,
    });
    const cabMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.38,
      metalness: 0.45,
      transparent: false,
      opacity: 1,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0a0e16,
      roughness: 0.14,
      metalness: 0.4,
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
      color: 0xfff3d8,
      transparent: false,
      opacity: 1,
    });
    const taillightMat = new THREE.MeshBasicMaterial({
      color: 0xff1e1e,
      transparent: false,
      opacity: 1,
    });

    const materials: THREE.Material[] = [paintMat, cabMat, glassMat, wheelMat, headlightMat, taillightMat];

    let halfWidth = 0.94;
    let halfLength = 2.22;

    if (style === 'boxTruck') {
      // Distinct commercial box truck: tall cargo box + forward cab + top clearance lamps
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

        // Top red rear clearance marker lamps on cargo box
        const marker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.05), taillightMat);
        marker.position.set(sx * 0.96, 2.94, 3.14);
        group.add(marker);
      }
    } else if (style === 'van') {
      // Tall European Sprinter-style delivery van (matching photo-1.png)
      halfWidth = 1.02;
      halfLength = 2.8;

      const body = new THREE.Mesh(new THREE.BoxGeometry(2.04, 1.98, 5.45), paintMat);
      body.position.set(0, 1.42, 0.08);
      group.add(body);

      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.72, 0.95), paintMat);
      hood.position.set(0, 0.88, -2.35);
      group.add(hood);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.74, 0.06), glassMat);
      windshield.position.set(0, 1.68, -2.65);
      windshield.rotation.x = 0.26;
      group.add(windshield);

      // Rear split cargo door seam
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.84, 0.03), wheelMat);
      seam.position.set(0, 1.38, 2.81);
      group.add(seam);

      const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.25, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1.75, 1.72] as const) {
          const w = new THREE.Mesh(wheelGeo, wheelMat);
          w.position.set(sx * 0.96, 0.38, sz);
          group.add(w);
        }

        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.06), headlightMat);
        hl.position.set(sx * 0.74, 0.82, -2.84);
        group.add(hl);

        // Tall vertical Sprinter-style rear taillights
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.62, 0.06), taillightMat);
        tl.position.set(sx * 0.9, 1.02, 2.81);
        group.add(tl);
      }
    } else {
      // Sleek sedan or sporty coupe
      const isCoupe = style === 'coupe';
      const bodyW = isCoupe ? 1.88 : 1.84;
      const bodyH = isCoupe ? 0.54 : 0.62;
      const bodyL = isCoupe ? 4.38 : 4.5;
      const cabinW = isCoupe ? 1.52 : 1.6;
      const cabinH = isCoupe ? 0.42 : 0.5;
      const cabinL = isCoupe ? 1.92 : 2.25;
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
    const baseByLane = [29.0, 25.0, 21.5, 18.2];
    const base = baseByLane[laneIndex] ?? 23;
    return base + (Math.random() - 0.5) * 4.2;
  }

  private pickSafeSpawnPosition(minS: number, maxS: number, excludeId: number): { s: number; laneIndex: number } {
    for (let attempt = 0; attempt < 18; attempt++) {
      const laneIndex = Math.floor(Math.random() * LANE_CENTERS.length);
      const candidateS = minS + Math.random() * (maxS - minS);

      let blocked = false;
      let adjacentNear = 0;

      for (const other of this.cars) {
        if (other.id === excludeId) continue;
        const ds = Math.abs(other.s - candidateS);
        if (other.laneIndex === laneIndex && ds < 36) {
          blocked = true;
          break;
        }
        if (ds < 18) {
          adjacentNear += 1;
        }
      }

      if (!blocked && adjacentNear < 2) {
        return { s: candidateS, laneIndex };
      }
    }

    return {
      s: maxS + 26 + Math.random() * 42,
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
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i]!;
      const laneIndex = i % LANE_CENTERS.length;
      car.laneIndex = laneIndex;
      car.lateralOffset = LANE_CENTERS[laneIndex]!;
      car.s = playerS + 78 + i * 30 + Math.random() * 14;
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
          // Smoothly fade back to opaque at the end of recovery
          const t = 1 - car.ghostTimer / 0.45;
          this.applyCarOpacity(car, 0.32 + t * 0.68);
        }
      }

      let desiredSpeed = car.speedMps;
      for (const other of this.cars) {
        if (other.id === car.id || other.laneIndex !== car.laneIndex) continue;
        const gap = other.s - car.s;
        if (gap > 0 && gap < 24) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(12, other.speedMps * 0.92));
        }
      }

      car.s += desiredSpeed * dt;

      const relS = car.s - playerS;
      if (relS < -65 || relS > 500) {
        const spawn = this.pickSafeSpawnPosition(playerS + 210, playerS + 460, car.id);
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
