import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HeadlightMode, PaintSwatch } from '../types';
import { PAINT_SWATCHES, VEHICLE_CONFIG } from './vehicleConfig';

interface WheelAssembly {
  steerPivot: THREE.Group;
  spinMesh: THREE.Group;
  isFront: boolean;
}

function createLicensePlateTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#e8ecf2';
  ctx.fillRect(0, 0, 256, 64);

  // European blue country strip on the left
  ctx.fillStyle = '#1842a8';
  ctx.fillRect(0, 0, 28, 64);

  ctx.fillStyle = '#f8c93e';
  ctx.fillRect(8, 12, 12, 8);

  // Dark border
  ctx.strokeStyle = '#1b1f26';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);

  // Crisp registration lettering
  ctx.fillStyle = '#111419';
  ctx.font = '800 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 142, 35);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Sculpted multi-part procedural Mercedes-AMG G63 SUV:
 * - Wide flared AMG wheel arches, sculpted lower doors, hood power dome, and underbody axles
 * - True recessed tinted side/front/rear windows framed by A/B/C/D pillars over a dark interior shell
 * - Full-length roof rack/rails, aluminum side steps, and twin chrome side-exit exhaust tips
 * - Recessed Panamericana vertical-slat grille with chrome star emblem and 3-intake AMG bumper
 * - Crisp pure-white circular LED DRL halos, projectors, real SpotLights, and subtle volumetric road cones
 * - Proportioned rear-mounted spare tire housing with stainless band & star emblem + detailed C-shaped LED taillights
 * - Drop-in GLTFLoader override via VEHICLE_CONFIG.customModelUrl
 */
export class PlayerVehicle {
  public readonly root = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();

  private readonly proceduralBody = new THREE.Group();
  private customModelGroup: THREE.Group | null = null;
  private readonly wheels: WheelAssembly[] = [];

  private readonly paintMat: THREE.MeshPhysicalMaterial;
  private readonly headlightCoreMat: THREE.MeshBasicMaterial;
  private readonly headlightRingMat: THREE.MeshBasicMaterial;
  private readonly taillightBarMat: THREE.MeshStandardMaterial;
  private readonly brakeInnerMat: THREE.MeshStandardMaterial;
  private readonly brakeThirdMat: THREE.MeshStandardMaterial;

  private readonly spotLeft: THREE.SpotLight;
  private readonly spotRight: THREE.SpotLight;
  private readonly brakePointLight: THREE.PointLight;
  private readonly beamConeMat: THREE.ShaderMaterial;
  private readonly beamCones: THREE.Mesh[] = [];

  private wheelSpinAngle = 0;
  private currentRoll = 0;
  private currentPitch = 0;
  private currentHeave = 0;
  private vibePhase = 0;

  constructor() {
    this.root.add(this.bodyPivot);

    const defaultPaint = PAINT_SWATCHES[0]!;
    this.paintMat = new THREE.MeshPhysicalMaterial({
      color: defaultPaint.color,
      roughness: defaultPaint.roughness,
      metalness: defaultPaint.metalness,
      clearcoat: defaultPaint.clearcoat,
      clearcoatRoughness: 0.16,
    });

    this.headlightCoreMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
    this.headlightRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.taillightBarMat = new THREE.MeshStandardMaterial({
      color: 0x5c0709,
      emissive: 0xff1e16,
      emissiveIntensity: 2.1,
      roughness: 0.22,
      metalness: 0.12,
    });

    this.brakeInnerMat = new THREE.MeshStandardMaterial({
      color: 0x420506,
      emissive: 0xff2218,
      emissiveIntensity: 0.5,
      roughness: 0.2,
    });

    this.brakeThirdMat = new THREE.MeshStandardMaterial({
      color: 0x3d0507,
      emissive: 0xff1c16,
      emissiveIntensity: 0.12,
      roughness: 0.28,
    });

    this.buildSculptedG63();
    this.bodyPivot.add(this.proceduralBody);

    this.buildWheels();

    // Real headlights (SpotLights) + subtle cool-white volumetric light cones
    this.spotLeft = this.createHeadlightSpot(-0.71, 0.96, -2.26);
    this.spotRight = this.createHeadlightSpot(0.71, 0.96, -2.26);

    this.beamConeMat = this.createVolumetricBeamMaterial();
    const coneLeft = this.createVolumetricCone(-0.71, 0.96, -2.29);
    const coneRight = this.createVolumetricCone(0.71, 0.96, -2.29);
    this.beamCones.push(coneLeft, coneRight);
    this.bodyPivot.add(coneLeft, coneRight);

    // Dynamic rear brake glow PointLight casting crimson bounce on wet asphalt
    this.brakePointLight = new THREE.PointLight(0xff1e18, 2.2, 8.5, 1.7);
    this.brakePointLight.position.set(0, 0.86, 2.65);
    this.bodyPivot.add(this.brakePointLight);

    if (VEHICLE_CONFIG.customModelUrl) {
      void this.loadCustomModel(VEHICLE_CONFIG.customModelUrl);
    }

    this.setHeadlights('low');
  }

  private buildSculptedG63(): void {
    const matteTrimMat = new THREE.MeshStandardMaterial({
      color: 0x101318,
      roughness: 0.58,
      metalness: 0.3,
    });

    const glossBlackMat = new THREE.MeshPhysicalMaterial({
      color: 0x090b0f,
      roughness: 0.16,
      metalness: 0.4,
      clearcoat: 0.9,
    });

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ec,
      roughness: 0.14,
      metalness: 0.95,
    });

    const brushedAlumMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      roughness: 0.34,
      metalness: 0.85,
    });

    const tintedGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x070c14,
      roughness: 0.06,
      metalness: 0.18,
      clearcoat: 1.0,
      reflectivity: 0.98,
    });

    const interiorMat = new THREE.MeshStandardMaterial({
      color: 0x090a0d,
      roughness: 0.85,
      metalness: 0.05,
    });

    const amberTurnMat = new THREE.MeshStandardMaterial({
      color: 0x3b2204,
      emissive: 0xffa624,
      emissiveIntensity: 0.9,
      roughness: 0.22,
    });

    const plateTex = createLicensePlateTexture('AA 6363 XP');
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      emissive: 0xdde4f0,
      emissiveMap: plateTex,
      emissiveIntensity: 0.42,
      roughness: 0.35,
    });

    // === 1. Ladder-Frame Chassis & Underbody Axles ===
    const chassisPan = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.2, 4.18), matteTrimMat);
    chassisPan.position.set(0, 0.48, 0.04);
    this.proceduralBody.add(chassisPan);

    const axleGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.72, 10);
    axleGeo.rotateZ(Math.PI / 2);
    for (const az of [-1.42, 1.44]) {
      const axle = new THREE.Mesh(axleGeo, matteTrimMat);
      axle.position.set(0, 0.41, az);
      this.proceduralBody.add(axle);
    }

    // === 2. Sculpted Lower Beltline Body & Fender Shoulders ===
    // Core lower body tub
    const mainLower = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.68, 4.44), this.paintMat);
    mainLower.position.set(0, 0.86, 0.04);
    this.proceduralBody.add(mainLower);

    // Subtle sculpted lower skirt bevel
    const lowerRocker = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.18, 3.85), glossBlackMat);
    lowerRocker.position.set(0, 0.5, 0.05);
    this.proceduralBody.add(lowerRocker);

    // Slightly tapered sculpted G-Class hood + raised AMG power dome + cowl grille
    const hoodMain = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.14, 1.56), this.paintMat);
    hoodMain.position.set(0, 1.24, -1.4);
    this.proceduralBody.add(hoodMain);

    const hoodCenterRidge = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.075, 1.38), this.paintMat);
    hoodCenterRidge.position.set(0, 1.315, -1.36);
    this.proceduralBody.add(hoodCenterRidge);

    // Side beveled hood cheeks tapering cleanly toward the front fenders
    for (const side of [-1, 1] as const) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 1.48), this.paintMat);
      cheek.position.set(side * 0.72, 1.24, -1.4);
      cheek.rotation.z = -side * 0.18;
      this.proceduralBody.add(cheek);

      // Iconic hood-top G-Class turn indicator pods
      const podBase = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.25), matteTrimMat);
      podBase.position.set(side * 0.83, 1.28, -1.88);
      this.proceduralBody.add(podBase);

      const podLens = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.045, 0.22), amberTurnMat);
      podLens.position.set(side * 0.83, 1.315, -1.88);
      this.proceduralBody.add(podLens);

      // Matte-black horizontal protective rub-strip along doors & fenders
      const rubStrip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.058, 4.18), matteTrimMat);
      rubStrip.position.set(side * 0.945, 0.98, 0.04);
      this.proceduralBody.add(rubStrip);

      // Door panel seam accent & exterior grab handles
      for (const hz of [-0.08, 0.88]) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.042, 0.19), glossBlackMat);
        handle.position.set(side * 0.948, 1.12, hz);
        this.proceduralBody.add(handle);
      }
    }

    // === 3. Wide Flared AMG Wheel Arches (Multi-Segment Sculpted Flares) ===
    for (const side of [-1, 1] as const) {
      for (const az of [-1.42, 1.44]) {
        const archGroup = new THREE.Group();
        archGroup.position.set(side * 0.98, 0.42, az);

        // Top horizontal flare crown
        const crown = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.64), this.paintMat);
        crown.position.set(0, 0.52, 0);
        archGroup.add(crown);

        // Angled front & rear chamfered shoulders of the flare
        const frontSlope = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.34), this.paintMat);
        frontSlope.position.set(0, 0.43, -0.42);
        frontSlope.rotation.x = 0.62;
        archGroup.add(frontSlope);

        const rearSlope = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.34), this.paintMat);
        rearSlope.position.set(0, 0.43, 0.42);
        rearSlope.rotation.x = -0.62;
        archGroup.add(rearSlope);

        // Vertical outer skirt lips
        const frontLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.12), this.paintMat);
        frontLeg.position.set(0, 0.21, -0.52);
        archGroup.add(frontLeg);

        const rearLeg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.12), this.paintMat);
        rearLeg.position.set(0, 0.21, 0.52);
        archGroup.add(rearLeg);

        // Dark recessed wheel-well inner liner
        const liner = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.48, 0.92), interiorMat);
        liner.position.set(-side * 0.08, 0.26, 0);
        archGroup.add(liner);

        this.proceduralBody.add(archGroup);
      }

      // Brushed Aluminum Side Steps / Running Boards with Black Grip Strips
      const stepPlate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.055, 1.88), brushedAlumMat);
      stepPlate.position.set(side * 0.99, 0.43, 0.01);
      this.proceduralBody.add(stepPlate);

      const stepGrip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 1.76), matteTrimMat);
      stepGrip.position.set(side * 1.0, 0.462, 0.01);
      this.proceduralBody.add(stepGrip);

      // Signature AMG Twin Side-Exit Chrome Exhaust Tips ahead of Rear Wheels
      for (const ez of [0.56, 0.75]) {
        const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.26, 12), chromeMat);
        exhaust.rotation.z = Math.PI / 2;
        exhaust.rotation.y = side * 0.14;
        exhaust.position.set(side * 1.02, 0.34, ez);
        this.proceduralBody.add(exhaust);
      }
    }

    // === 4. True Recessed Cabin Greenhouse (Pillars + Roof + Recessed Windows) ===
    // Dark inner cabin core so recessed windows have depth
    const innerCabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.54), interiorMat);
    innerCabin.position.set(0, 1.54, 0.72);
    this.proceduralBody.add(innerCabin);

    // Sculpted Roof Cap with crisp chamfered roof panel & subtle ribs
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.12, 2.78), this.paintMat);
    roofCap.position.set(0, 1.89, 0.74);
    this.proceduralBody.add(roofCap);

    // Roof Rain-Gutter Moldings & Roof Rack Rails + Crossbars
    for (const side of [-1, 1] as const) {
      const gutter = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.04, 2.8), matteTrimMat);
      gutter.position.set(side * 0.9, 1.86, 0.74);
      this.proceduralBody.add(gutter);

      const rackRail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.055, 2.32), matteTrimMat);
      rackRail.position.set(side * 0.74, 1.985, 0.78);
      this.proceduralBody.add(rackRail);

      for (const sz of [-0.25, 0.78, 1.82]) {
        const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, 0.09), matteTrimMat);
        stanchion.position.set(side * 0.74, 1.955, sz);
        this.proceduralBody.add(stanchion);
      }
    }
    for (const cz of [0.15, 1.42]) {
      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.03, 0.07), matteTrimMat);
      crossbar.position.set(0, 1.99, cz);
      this.proceduralBody.add(crossbar);
    }

    // Recessed Side Windows framed by real A, B, C, and D pillars
    const pillarZPositions: Array<{ z: number; len: number; tilt?: number }> = [
      { z: -0.62, len: 0.13, tilt: -0.18 }, // A-pillar
      { z: 0.24, len: 0.14 }, // B-pillar
      { z: 1.18, len: 0.14 }, // C-pillar
      { z: 2.04, len: 0.16 }, // D-pillar
    ];

    for (const side of [-1, 1] as const) {
      // Recessed tinted side glass sits inward at x = ±0.835 while outer pillars sit at ±0.875
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.56, 2.52), tintedGlassMat);
      sideGlass.position.set(side * 0.835, 1.54, 0.74);
      this.proceduralBody.add(sideGlass);

      // Window sill trim & upper drip frame creating genuine recess
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 2.68), this.paintMat);
      sill.position.set(side * 0.875, 1.24, 0.74);
      this.proceduralBody.add(sill);

      const header = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 2.68), this.paintMat);
      header.position.set(side * 0.875, 1.83, 0.74);
      this.proceduralBody.add(header);

      for (const p of pillarZPositions) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.63, p.len), this.paintMat);
        pillar.position.set(side * 0.875, 1.54, p.z);
        if (p.tilt) pillar.rotation.x = p.tilt;
        this.proceduralBody.add(pillar);
      }

      // Sculpted Boxy Side Mirrors with subtle LED turn-strip
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.08), matteTrimMat);
      arm.position.set(side * 0.96, 1.31, -0.36);
      this.proceduralBody.add(arm);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.16), this.paintMat);
      cap.position.set(side * 1.07, 1.36, -0.38);
      this.proceduralBody.add(cap);
    }

    // Recessed Upright Windshield framed by top/bottom cowls
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.6, 0.04), tintedGlassMat);
    windshield.position.set(0, 1.54, -0.62);
    windshield.rotation.x = 0.18;
    this.proceduralBody.add(windshield);

    const windHeader = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.08, 0.14), this.paintMat);
    windHeader.position.set(0, 1.85, -0.61);
    this.proceduralBody.add(windHeader);

    // Recessed Rear Tailgate Window framed by tailgate perimeter & right-side door hinges
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.54, 0.04), tintedGlassMat);
    rearGlass.position.set(0, 1.56, 2.04);
    this.proceduralBody.add(rearGlass);

    const rearHeader = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.1, 0.12), this.paintMat);
    rearHeader.position.set(0, 1.84, 2.1);
    this.proceduralBody.add(rearHeader);

    const rearLowerTailgate = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.66, 0.12), this.paintMat);
    rearLowerTailgate.position.set(0, 0.94, 2.16);
    this.proceduralBody.add(rearLowerTailgate);

    // External right-side tailgate hinges
    for (const hy of [0.82, 1.48]) {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.08), matteTrimMat);
      hinge.position.set(0.91, hy, 2.18);
      this.proceduralBody.add(hinge);
    }

    // === 5. Front AMG Panamericana Grille, Star Emblem & 3-Intake Bumper ===
    const grilleHousing = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.39, 0.12), glossBlackMat);
    grilleHousing.position.set(0, 0.96, -2.18);
    this.proceduralBody.add(grilleHousing);

    const grilleChromeBorder = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.025, 0.04), chromeMat);
    grilleChromeBorder.position.set(0, 1.155, -2.23);
    this.proceduralBody.add(grilleChromeBorder);
    const grilleChromeBottom = grilleChromeBorder.clone();
    grilleChromeBottom.position.y = 0.765;
    this.proceduralBody.add(grilleChromeBottom);

    // 11 Vertical Chrome AMG Grille Slats
    for (let i = -5; i <= 5; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.35, 0.045), chromeMat);
      slat.position.set(i * 0.096, 0.96, -2.235);
      this.proceduralBody.add(slat);
    }

    // Central Chrome Emblem Ring + 3-Pointed Star
    const frontEmblemBack = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 24), glossBlackMat);
    frontEmblemBack.rotation.x = Math.PI / 2;
    frontEmblemBack.position.set(0, 0.96, -2.245);
    this.proceduralBody.add(frontEmblemBack);

    const frontEmblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.015, 10, 28), chromeMat);
    frontEmblemRing.position.set(0, 0.96, -2.265);
    this.proceduralBody.add(frontEmblemRing);

    for (let k = 0; k < 3; k++) {
      const starRay = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.102, 0.014), chromeMat);
      const ang = (k * Math.PI * 2) / 3;
      starRay.position.set(Math.sin(ang) * 0.048, 0.96 + Math.cos(ang) * 0.048, -2.266);
      starRay.rotation.z = -ang;
      this.proceduralBody.add(starRay);
    }

    // Sculpted 3-Intake Front AMG Bumper + Horizontal Intake Louvers + Lower Skid Guard
    const bumperCenter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.34, 0.28), this.paintMat);
    bumperCenter.position.set(0, 0.56, -2.24);
    this.proceduralBody.add(bumperCenter);

    const centerIntake = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.2, 0.08), matteTrimMat);
    centerIntake.position.set(0, 0.54, -2.35);
    this.proceduralBody.add(centerIntake);

    for (const side of [-1, 1] as const) {
      const sideIntake = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.08), matteTrimMat);
      sideIntake.position.set(side * 0.72, 0.54, -2.35);
      this.proceduralBody.add(sideIntake);

      for (const ly of [0.5, 0.58]) {
        const louver = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.022, 0.05), chromeMat);
        louver.position.set(side * 0.72, ly, -2.375);
        this.proceduralBody.add(louver);
      }
    }

    const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.12, 0.14), brushedAlumMat);
    frontSkid.position.set(0, 0.4, -2.31);
    this.proceduralBody.add(frontSkid);

    // Front License Plate
    const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.115), plateMat);
    frontPlate.rotation.y = Math.PI;
    frontPlate.position.set(0, 0.62, -2.395);
    this.proceduralBody.add(frontPlate);

    // === 6. Crisp Pure-White Circular LED DRL Halos & Projectors ===
    for (const side of [-1, 1] as const) {
      const headlightBox = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.39, 0.1), glossBlackMat);
      headlightBox.position.set(side * 0.71, 0.96, -2.19);
      this.proceduralBody.add(headlightBox);

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.14, 0.06, 24), matteTrimMat);
      bowl.rotation.x = Math.PI / 2;
      bowl.position.set(side * 0.71, 0.96, -2.23);
      this.proceduralBody.add(bowl);

      // Crisp bright white circular DRL ring (matching photo-3.png)
      const drlHalo = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.02, 12, 36), this.headlightRingMat);
      drlHalo.position.set(side * 0.71, 0.96, -2.256);
      this.proceduralBody.add(drlHalo);

      // Inner LED multi-beam projector lens
      const projector = new THREE.Mesh(new THREE.CircleGeometry(0.066, 20), this.headlightCoreMat);
      projector.rotation.y = Math.PI;
      projector.position.set(side * 0.71, 0.96, -2.252);
      this.proceduralBody.add(projector);
    }

    // === 7. Proportioned Rear Spare-Tire Housing & Detailed LED Taillights ===
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.28, 0.24), this.paintMat);
    rearBumper.position.set(0, 0.54, 2.26);
    this.proceduralBody.add(rearBumper);

    const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 0.16), matteTrimMat);
    rearDiffuser.position.set(0, 0.43, 2.31);
    this.proceduralBody.add(rearDiffuser);

    // Prominent G63 Spare Tire Hard-Shell Cover (proportioned to overlap tailgate & lower rear glass like photo-1/photo-2)
    const spareGroup = new THREE.Group();
    spareGroup.position.set(-0.04, 1.07, 2.36);

    const spareDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.26, 32), this.paintMat);
    spareDrum.rotation.x = Math.PI / 2;
    spareGroup.add(spareDrum);

    // Brushed stainless-steel outer circumferential ring band
    const spareBand = new THREE.Mesh(new THREE.TorusGeometry(0.468, 0.028, 12, 36), chromeMat);
    spareBand.position.z = 0.08;
    spareGroup.add(spareBand);

    // Subtle recessed glossy faceplate dish
    const spareFace = new THREE.Mesh(new THREE.CylinderGeometry(0.435, 0.435, 0.04, 32), glossBlackMat);
    spareFace.rotation.x = Math.PI / 2;
    spareFace.position.z = 0.125;
    spareGroup.add(spareFace);

    // Centered metallic star emblem on spare cover
    const rearEmblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.009, 8, 24), brushedAlumMat);
    rearEmblemRing.position.z = 0.15;
    spareGroup.add(rearEmblemRing);

    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.075, 0.01), brushedAlumMat);
      const ang = (k * Math.PI * 2) / 3;
      spoke.position.set(Math.sin(ang) * 0.036, Math.cos(ang) * 0.036, 0.151);
      spoke.rotation.z = -ang;
      spareGroup.add(spoke);
    }
    this.proceduralBody.add(spareGroup);

    // Detailed Horizontal Red LED Taillights (outer glowing C-border + inner brake block)
    for (const side of [-1, 1] as const) {
      const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.145, 0.09), glossBlackMat);
      tailHousing.position.set(side * 0.72, 0.74, 2.25);
      this.proceduralBody.add(tailHousing);

      // Top & bottom bright LED signature strips
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.028, 0.04), this.taillightBarMat);
      topBar.position.set(side * 0.72, 0.785, 2.29);
      this.proceduralBody.add(topBar);

      const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.028, 0.04), this.taillightBarMat);
      botBar.position.set(side * 0.72, 0.695, 2.29);
      this.proceduralBody.add(botBar);

      // Outer vertical connector forming the G63 LED signature loop
      const outerEdge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.115, 0.04), this.taillightBarMat);
      outerEdge.position.set(side * 0.9, 0.74, 2.29);
      this.proceduralBody.add(outerEdge);

      // Inner brake light core (flares brightly when braking!)
      const brakeCore = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.062, 0.035), this.brakeInnerMat);
      brakeCore.position.set(side * 0.7, 0.74, 2.288);
      this.proceduralBody.add(brakeCore);

      // Bumper reflector bar
      const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.03), this.taillightBarMat);
      reflector.position.set(side * 0.72, 0.54, 2.382);
      this.proceduralBody.add(reflector);
    }

    // High-mount third brake light bar at top of rear roof
    const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.042, 0.045), this.brakeThirdMat);
    thirdBrake.position.set(0, 1.87, 2.155);
    this.proceduralBody.add(thirdBrake);

    // Illuminated Rear License Plate tucked cleanly under spare wheel
    const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.11), plateMat);
    rearPlate.position.set(0.04, 0.55, 2.386);
    this.proceduralBody.add(rearPlate);
  }

  private buildWheels(): void {
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x0e1014,
      roughness: 0.84,
      metalness: 0.08,
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.24,
      metalness: 0.86,
    });

    const machinedLipMat = new THREE.MeshStandardMaterial({
      color: 0xd4dce6,
      roughness: 0.16,
      metalness: 0.94,
    });

    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x8f98a6,
      roughness: 0.32,
      metalness: 0.9,
    });

    const caliperMat = new THREE.MeshStandardMaterial({
      color: 0xd61c22,
      roughness: 0.28,
      metalness: 0.4,
    });

    const r = VEHICLE_CONFIG.wheelRadius;
    const width = 0.3;
    const positions: Array<{ x: number; z: number; isFront: boolean; side: number }> = [
      { x: -0.95, z: -1.42, isFront: true, side: -1 },
      { x: 0.95, z: -1.42, isFront: true, side: 1 },
      { x: -0.95, z: 1.44, isFront: false, side: -1 },
      { x: 0.95, z: 1.44, isFront: false, side: 1 },
    ];

    for (const wp of positions) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wp.x, r, wp.z);

      const spinMesh = new THREE.Group();

      const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 28), tireMat);
      tire.rotation.z = Math.PI / 2;
      spinMesh.add(tire);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r * 0.7, width + 0.01, 24), rimMat);
      barrel.rotation.z = Math.PI / 2;
      spinMesh.add(barrel);

      // Machined AMG outer rim lip
      const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.69, 0.018, 8, 28), machinedLipMat);
      lip.rotation.y = Math.PI / 2;
      lip.position.x = wp.side * (width * 0.5 + 0.005);
      spinMesh.add(lip);

      // Cross-spoke matte black AMG wheel spokes + center hub
      for (let s = 0; s < 7; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.024, r * 1.28, 0.032), rimMat);
        spoke.position.x = wp.side * (width * 0.47);
        spoke.rotation.x = (s / 7) * Math.PI;
        spinMesh.add(spoke);
      }

      const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 16), machinedLipMat);
      hubCap.rotation.z = Math.PI / 2;
      hubCap.position.x = wp.side * (width * 0.49);
      spinMesh.add(hubCap);

      // Brake rotor disc + vibrant red AMG brake caliper (visible behind spokes!)
      const rotor = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.035, 20), rotorMat);
      rotor.rotation.z = Math.PI / 2;
      rotor.position.x = wp.side * 0.02;
      spinMesh.add(rotor);

      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.14), caliperMat);
      caliper.position.set(wp.side * 0.04, 0.06, wp.isFront ? 0.16 : -0.16);
      steerPivot.add(caliper);

      steerPivot.add(spinMesh);
      this.root.add(steerPivot);
      this.wheels.push({ steerPivot, spinMesh, isFront: wp.isFront });
    }
  }

  private createHeadlightSpot(x: number, y: number, z: number): THREE.SpotLight {
    const spot = new THREE.SpotLight(0xf0f6ff, 118, 105, Math.PI * 0.21, 0.62, 1.32);
    spot.position.set(x, y, z);
    spot.target.position.set(x * 1.12, 0.0, z - 30);
    this.bodyPivot.add(spot);
    this.bodyPivot.add(spot.target);
    return spot;
  }

  private createVolumetricBeamMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xdcebff) },
        uOpacity: { value: 0.11 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float axialFade = pow(clamp(vUv.y, 0.0, 1.0), 1.9) * smoothstep(1.0, 0.88, vUv.y);
          float edgeSoft = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.75);
          float alpha = axialFade * edgeSoft * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
  }

  private createVolumetricCone(x: number, y: number, z: number): THREE.Mesh {
    const length = 16.5;
    const radius = 2.35;
    const geo = new THREE.ConeGeometry(radius, length, 24, 1, true);
    geo.translate(0, -length * 0.5, 0);
    geo.rotateX(-Math.PI / 2 - 0.06);
    const mesh = new THREE.Mesh(geo, this.beamConeMat);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 4;
    return mesh;
  }

  public async loadCustomModel(url: string): Promise<void> {
    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync(url);
      if (this.customModelGroup) {
        this.bodyPivot.remove(this.customModelGroup);
      }
      const model = gltf.scene;
      model.scale.setScalar(VEHICLE_CONFIG.modelScale);
      model.position.y = VEHICLE_CONFIG.modelYOffset;
      model.rotation.y = VEHICLE_CONFIG.modelYawOffset;

      this.customModelGroup = model;
      this.proceduralBody.visible = false;
      this.bodyPivot.add(model);
    } catch (err) {
      console.warn(`[PlayerVehicle] Failed to load custom GLB "${url}", using procedural G63 fallback.`, err);
      this.proceduralBody.visible = true;
    }
  }

  public setPaint(swatch: PaintSwatch): void {
    this.paintMat.color.set(swatch.color);
    this.paintMat.roughness = swatch.roughness;
    this.paintMat.metalness = swatch.metalness;
    this.paintMat.clearcoat = swatch.clearcoat;
  }

  public setHeadlights(mode: HeadlightMode): void {
    if (mode === 'off') {
      this.spotLeft.intensity = 0;
      this.spotRight.intensity = 0;
      this.beamConeMat.uniforms['uOpacity']!.value = 0;
      for (const cone of this.beamCones) cone.visible = false;
      this.headlightCoreMat.color.setHex(0x28303b);
      this.headlightRingMat.color.setHex(0xe8effa);
      return;
    }

    const isHigh = mode === 'high';
    const intensity = isHigh ? 190 : 118;
    const distance = isHigh ? 150 : 102;
    const angle = isHigh ? Math.PI * 0.27 : Math.PI * 0.21;
    const targetZ = isHigh ? -48 : -28;

    for (const spot of [this.spotLeft, this.spotRight]) {
      spot.intensity = intensity;
      spot.distance = distance;
      spot.angle = angle;
      spot.target.position.z = targetZ;
    }

    // Subtle, realistic volumetric cones (never muddy or opaque)
    this.beamConeMat.uniforms['uOpacity']!.value = isHigh ? 0.16 : 0.095;
    for (const cone of this.beamCones) {
      cone.visible = true;
      cone.scale.set(isHigh ? 1.2 : 1.0, isHigh ? 1.12 : 1.0, isHigh ? 1.3 : 1.0);
    }

    this.headlightCoreMat.color.setHex(isHigh ? 0xffffff : 0xf2f7ff);
    this.headlightRingMat.color.setHex(0xffffff);
  }

  public updateVisuals(params: {
    dt: number;
    speedMps: number;
    steerAngle: number;
    lateralAccel: number;
    longitudinalAccel: number;
    braking: boolean;
    engineRunning: boolean;
    rpm: number;
  }): void {
    const { dt, speedMps, steerAngle, lateralAccel, longitudinalAccel, braking, engineRunning, rpm } = params;

    this.wheelSpinAngle -= (speedMps * dt) / VEHICLE_CONFIG.wheelRadius;
    for (const wheel of this.wheels) {
      wheel.spinMesh.rotation.x = this.wheelSpinAngle;
      if (wheel.isFront) {
        wheel.steerPivot.rotation.y = steerAngle;
      }
    }

    // Pronounced yet refined SUV body roll (outer lean in turns) & squat/dive under V8 torque & braking
    const targetRoll = THREE.MathUtils.clamp(-lateralAccel * 0.0056, -0.092, 0.092);
    const targetPitch = THREE.MathUtils.clamp(longitudinalAccel * 0.0044, -0.056, 0.052);
    const targetHeave = THREE.MathUtils.clamp(-Math.abs(longitudinalAccel) * 0.0018, -0.025, 0.015);

    const damp = 1 - Math.exp(-9.5 * dt);
    this.currentRoll += (targetRoll - this.currentRoll) * damp;
    this.currentPitch += (targetPitch - this.currentPitch) * damp;
    this.currentHeave += (targetHeave - this.currentHeave) * damp;

    // Subtle V8 idle vibration + bridge expansion-joint suspension micro-motion at speed
    let vibeY = 0;
    let vibeRoll = 0;
    if (engineRunning) {
      this.vibePhase += dt * (26 + (rpm / 7000) * 38);
      const idleAmp = Math.abs(speedMps) < 2 ? 0.003 : 0.0014;
      const roadRipple = Math.sin(this.wheelSpinAngle * 0.35) * Math.min(0.008, Math.abs(speedMps) * 0.00018);
      vibeY = Math.sin(this.vibePhase) * idleAmp + roadRipple;
      vibeRoll = Math.cos(this.vibePhase * 0.5) * idleAmp * 0.45;
    }

    this.bodyPivot.position.y = this.currentHeave + vibeY;
    this.bodyPivot.rotation.z = this.currentRoll + vibeRoll;
    this.bodyPivot.rotation.x = this.currentPitch;

    // Detailed LED taillight + brake glow response
    const targetBarEmissive = braking ? 5.6 : engineRunning ? 2.2 : 1.2;
    const targetCoreEmissive = braking ? 6.2 : 0.45;
    const targetThirdEmissive = braking ? 6.0 : 0.08;
    const targetBrakeLight = braking ? 11.5 : engineRunning ? 2.1 : 0.6;

    const lightDamp = Math.min(1, dt * 18);
    this.taillightBarMat.emissiveIntensity += (targetBarEmissive - this.taillightBarMat.emissiveIntensity) * lightDamp;
    this.brakeInnerMat.emissiveIntensity += (targetCoreEmissive - this.brakeInnerMat.emissiveIntensity) * lightDamp;
    this.brakeThirdMat.emissiveIntensity += (targetThirdEmissive - this.brakeThirdMat.emissiveIntensity) * lightDamp;
    this.brakePointLight.intensity += (targetBrakeLight - this.brakePointLight.intensity) * lightDamp;
  }
}
