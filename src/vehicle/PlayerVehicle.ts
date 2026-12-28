import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HeadlightMode, PaintSwatch } from '../types';
import { PAINT_SWATCHES, VEHICLE_CONFIG } from './vehicleConfig';

interface WheelAssembly {
  steerPivot: THREE.Group;
  spinMesh: THREE.Group;
  isFront: boolean;
}

/**
 * Procedural high-detail boxy luxury SUV (G63 silhouette) with:
 * - Matte/metallic clearcoat paint (customizable)
 * - Circular LED DRL halos, projectors, real SpotLights, and volumetric road cones
 * - Red horizontal LED taillights + 3rd brake light + dynamic brake point light
 * - Steering & spinning AMG multi-spoke wheels with red brake calipers
 * - Dynamic suspension roll, pitch, and V8 idle vibration
 * - Drop-in GLTFLoader replacement via VEHICLE_CONFIG.customModelUrl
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
  private readonly taillightMat: THREE.MeshStandardMaterial;
  private readonly brakeThirdMat: THREE.MeshStandardMaterial;

  private readonly spotLeft: THREE.SpotLight;
  private readonly spotRight: THREE.SpotLight;
  private readonly brakePointLight: THREE.PointLight;
  private readonly beamConeMat: THREE.ShaderMaterial;
  private readonly beamCones: THREE.Mesh[] = [];

  private wheelSpinAngle = 0;
  private currentRoll = 0;
  private currentPitch = 0;
  private vibePhase = 0;

  constructor() {
    this.root.add(this.bodyPivot);

    const defaultPaint = PAINT_SWATCHES[0]!;
    this.paintMat = new THREE.MeshPhysicalMaterial({
      color: defaultPaint.color,
      roughness: defaultPaint.roughness,
      metalness: defaultPaint.metalness,
      clearcoat: defaultPaint.clearcoat,
      clearcoatRoughness: 0.25,
    });

    this.headlightCoreMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
    this.headlightRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.taillightMat = new THREE.MeshStandardMaterial({
      color: 0x5c080a,
      emissive: 0xff1a1a,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.1,
    });

    this.brakeThirdMat = new THREE.MeshStandardMaterial({
      color: 0x3d0507,
      emissive: 0xff1616,
      emissiveIntensity: 0.1,
      roughness: 0.3,
    });

    // Build procedural G63 silhouette inside proceduralBody
    this.buildProceduralG63();
    this.bodyPivot.add(this.proceduralBody);

    // Build 4 working AMG wheels (attached to root so body rolls independently)
    this.buildWheels();

    // Real forward headlights (SpotLights) + volumetric additive light cones
    this.spotLeft = this.createHeadlightSpot(-0.72, 0.94, -2.26);
    this.spotRight = this.createHeadlightSpot(0.72, 0.94, -2.26);

    this.beamConeMat = this.createVolumetricBeamMaterial();
    const coneLeft = this.createVolumetricCone(-0.72, 0.94, -2.28);
    const coneRight = this.createVolumetricCone(0.72, 0.94, -2.28);
    this.beamCones.push(coneLeft, coneRight);
    this.bodyPivot.add(coneLeft, coneRight);

    // Dynamic rear brake glow PointLight
    this.brakePointLight = new THREE.PointLight(0xff1b1b, 1.8, 7.5, 1.8);
    this.brakePointLight.position.set(0, 0.88, 2.55);
    this.bodyPivot.add(this.brakePointLight);

    // Optional single-config custom .glb replacement
    if (VEHICLE_CONFIG.customModelUrl) {
      void this.loadCustomModel(VEHICLE_CONFIG.customModelUrl);
    }

    this.setHeadlights('low');
  }

  private buildProceduralG63(): void {
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x111317,
      roughness: 0.55,
      metalness: 0.35,
    });

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd6dde6,
      roughness: 0.18,
      metalness: 0.94,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090d14,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      reflectivity: 0.95,
    });

    const amberTurnMat = new THREE.MeshStandardMaterial({
      color: 0x3b2204,
      emissive: 0xffa01a,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });

    // Main lower boxy tub (forward is -Z, rear is +Z)
    const lowerTub = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.72, 4.46), this.paintMat);
    lowerTub.position.set(0, 0.82, 0.04);
    this.proceduralBody.add(lowerTub);

    // Sculpted flat hood with subtle AMG power dome
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.14, 1.52), this.paintMat);
    hood.position.set(0, 1.22, -1.42);
    this.proceduralBody.add(hood);

    const powerDome = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 1.28), this.paintMat);
    powerDome.position.set(0, 1.3, -1.4);
    this.proceduralBody.add(powerDome);

    // Signature fender-mounted G-Class turn signal pods on hood corners
    const podGeo = new THREE.BoxGeometry(0.11, 0.08, 0.24);
    for (const side of [-1, 1] as const) {
      const pod = new THREE.Mesh(podGeo, amberTurnMat);
      pod.position.set(side * 0.84, 1.28, -1.92);
      this.proceduralBody.add(pod);
    }

    // Upright boxy cabin greenhouse
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.72, 2.74), this.paintMat);
    cabin.position.set(0, 1.54, 0.72);
    this.proceduralBody.add(cabin);

    // Slightly sloped iconic upright windshield glass
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 0.06), glassMat);
    windshield.position.set(0, 1.54, -0.66);
    windshield.rotation.x = 0.22;
    this.proceduralBody.add(windshield);

    // Side windows (front, mid, rear cargo) recessed cleanly on both sides
    for (const side of [-1, 1] as const) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 2.46), glassMat);
      sideGlass.position.set(side * 0.89, 1.55, 0.74);
      this.proceduralBody.add(sideGlass);

      // Matte black B/C pillars separating side windows
      for (const pz of [0.16, 1.05]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.59, 0.12), trimMat);
        pillar.position.set(side * 0.892, 1.55, pz);
        this.proceduralBody.add(pillar);
      }

      // Horizontal body protection rub-strip along doors
      const rubStrip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.065, 4.18), trimMat);
      rubStrip.position.set(side * 0.945, 0.98, 0.04);
      this.proceduralBody.add(rubStrip);

      // Flared AMG wheel arches (front & rear)
      for (const az of [-1.42, 1.44]) {
        const archTop = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.96), this.paintMat);
        archTop.position.set(side * 0.96, 0.92, az);
        this.proceduralBody.add(archTop);

        const archFront = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.16), this.paintMat);
        archFront.position.set(side * 0.96, 0.66, az - 0.44);
        this.proceduralBody.add(archFront);

        const archRear = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.16), this.paintMat);
        archRear.position.set(side * 0.96, 0.66, az + 0.44);
        this.proceduralBody.add(archRear);
      }

      // Stainless steel running board + AMG side-exit twin chrome exhaust tips
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 1.92), chromeMat);
      board.position.set(side * 0.97, 0.42, 0.02);
      this.proceduralBody.add(board);

      for (const ez of [0.54, 0.72]) {
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.22, 10), chromeMat);
        tip.rotation.z = Math.PI / 2;
        tip.position.set(side * 0.98, 0.34, ez);
        this.proceduralBody.add(tip);
      }

      // Boxy wing mirrors
      const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.08), trimMat);
      mirrorArm.position.set(side * 0.96, 1.32, -0.42);
      this.proceduralBody.add(mirrorArm);

      const mirrorCap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.16), this.paintMat);
      mirrorCap.position.set(side * 1.07, 1.36, -0.44);
      this.proceduralBody.add(mirrorCap);

      // Roof rain drip rails
      const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 2.66), trimMat);
      roofRail.position.set(side * 0.87, 1.91, 0.72);
      this.proceduralBody.add(roofRail);
    }

    // Rear glass
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.56, 0.05), glassMat);
    rearGlass.position.set(0, 1.56, 2.09);
    this.proceduralBody.add(rearGlass);

    // Front AMG Panamericana grille + chrome surround + emblem ring
    const grilleBg = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.38, 0.08), trimMat);
    grilleBg.position.set(0, 0.95, -2.2);
    this.proceduralBody.add(grilleBg);

    for (let i = -5; i <= 5; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.34, 0.04), chromeMat);
      slat.position.set(i * 0.095, 0.95, -2.23);
      this.proceduralBody.add(slat);
    }

    const badgeRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 24), chromeMat);
    badgeRing.position.set(0, 0.95, -2.25);
    this.proceduralBody.add(badgeRing);

    // Front aggressive AMG bumper & lower intake mesh
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.32, 0.28), trimMat);
    frontBumper.position.set(0, 0.54, -2.22);
    this.proceduralBody.add(frontBumper);

    const skidPlate = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.16, 0.16), chromeMat);
    skidPlate.position.set(0, 0.42, -2.26);
    this.proceduralBody.add(skidPlate);

    // Iconic circular G-Class LED headlights (bright circular DRL halo torus + projector core)
    for (const side of [-1, 1] as const) {
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.08), trimMat);
      bezel.position.set(side * 0.72, 0.95, -2.2);
      this.proceduralBody.add(bezel);

      const drlRing = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.022, 12, 28), this.headlightRingMat);
      drlRing.position.set(side * 0.72, 0.95, -2.248);
      this.proceduralBody.add(drlRing);

      const projector = new THREE.Mesh(new THREE.CircleGeometry(0.075, 18), this.headlightCoreMat);
      projector.rotation.y = Math.PI;
      projector.position.set(side * 0.72, 0.95, -2.25);
      this.proceduralBody.add(projector);
    }

    // Front license plate matching the hero shot
    const frontPlateMat = new THREE.MeshBasicMaterial({ color: 0xd8dce4 });
    const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.11), frontPlateMat);
    frontPlate.rotation.y = Math.PI;
    frontPlate.position.set(0, 0.62, -2.37);
    this.proceduralBody.add(frontPlate);

    // Rear bumper + tailgate spare wheel carrier + horizontal LED taillights
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.28, 0.24), trimMat);
    rearBumper.position.set(0, 0.54, 2.28);
    this.proceduralBody.add(rearBumper);

    // Glossy rear-mounted spare tire cover with metallic ring & subtle tri-star center emblem
    const spareCover = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.26, 28), this.paintMat);
    spareCover.rotation.x = Math.PI / 2;
    spareCover.position.set(0, 1.15, 2.39);
    this.proceduralBody.add(spareCover);

    const spareRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.024, 10, 32), chromeMat);
    spareRing.position.set(0, 1.15, 2.49);
    this.proceduralBody.add(spareRing);

    const emblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.009, 8, 24), chromeMat);
    emblemRing.position.set(0, 1.15, 2.525);
    this.proceduralBody.add(emblemRing);

    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.078, 0.01), chromeMat);
      const ang = (k * Math.PI * 2) / 3;
      spoke.position.set(Math.sin(ang) * 0.038, 1.15 + Math.cos(ang) * 0.038, 2.525);
      spoke.rotation.z = -ang;
      this.proceduralBody.add(spoke);
    }

    // Rear horizontal LED taillights
    for (const side of [-1, 1] as const) {
      const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.08), trimMat);
      tailHousing.position.set(side * 0.7, 0.74, 2.27);
      this.proceduralBody.add(tailHousing);

      const tailLens = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.095, 0.05), this.taillightMat);
      tailLens.position.set(side * 0.7, 0.74, 2.305);
      this.proceduralBody.add(tailLens);
    }

    // High-mount third brake light bar at top of rear roof
    const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.05), this.brakeThirdMat);
    thirdBrake.position.set(0, 1.88, 2.1);
    this.proceduralBody.add(thirdBrake);

    // Subtle illuminated rear license plate
    const plateMat = new THREE.MeshBasicMaterial({ color: 0xe6e0d2 });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.11), plateMat);
    plate.position.set(-0.48, 0.55, 2.405);
    this.proceduralBody.add(plate);
  }

  private buildWheels(): void {
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x101114,
      roughness: 0.82,
      metalness: 0.08,
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x20242c,
      roughness: 0.28,
      metalness: 0.88,
    });

    const lipMat = new THREE.MeshStandardMaterial({
      color: 0xd0d8e4,
      roughness: 0.18,
      metalness: 0.94,
    });

    const caliperMat = new THREE.MeshStandardMaterial({
      color: 0xc9181e,
      roughness: 0.32,
      metalness: 0.45,
    });

    const r = VEHICLE_CONFIG.wheelRadius;
    const width = 0.29;
    const positions: Array<{ x: number; z: number; isFront: boolean; side: number }> = [
      { x: -0.94, z: -1.42, isFront: true, side: -1 },
      { x: 0.94, z: -1.42, isFront: true, side: 1 },
      { x: -0.94, z: 1.44, isFront: false, side: -1 },
      { x: 0.94, z: 1.44, isFront: false, side: 1 },
    ];

    for (const wp of positions) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wp.x, r, wp.z);

      const spinMesh = new THREE.Group();

      // Tire cylinder aligned along X axis
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 24), tireMat);
      tire.rotation.z = Math.PI / 2;
      spinMesh.add(tire);

      // Matte black AMG wheel barrel + machined alloy outer lip
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.68, r * 0.68, width + 0.01, 20), rimMat);
      barrel.rotation.z = Math.PI / 2;
      spinMesh.add(barrel);

      const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.67, 0.018, 8, 24), lipMat);
      lip.rotation.y = Math.PI / 2;
      lip.position.x = wp.side * (width * 0.5 + 0.004);
      spinMesh.add(lip);

      // 7 multi-spoke AMG bars
      for (let s = 0; s < 7; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.025, r * 1.24, 0.036), lipMat);
        spoke.position.x = wp.side * (width * 0.46);
        spoke.rotation.x = (s / 7) * Math.PI;
        spinMesh.add(spoke);
      }

      // Red AMG brake caliper (non-spinning, mounted on steerPivot)
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.13), caliperMat);
      caliper.position.set(wp.side * 0.02, 0.06, wp.isFront ? 0.16 : -0.16);
      steerPivot.add(caliper);

      steerPivot.add(spinMesh);
      this.root.add(steerPivot);
      this.wheels.push({ steerPivot, spinMesh, isFront: wp.isFront });
    }
  }

  private createHeadlightSpot(x: number, y: number, z: number): THREE.SpotLight {
    const spot = new THREE.SpotLight(0xedf4ff, 95, 95, Math.PI * 0.22, 0.58, 1.35);
    spot.position.set(x, y, z);
    spot.target.position.set(x * 1.15, 0.0, z - 28);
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
        uColor: { value: new THREE.Color(0xdceaff) },
        uOpacity: { value: 0.16 },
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
          // vUv.y = 1 at apex near headlight, 0 at far base
          float axialFade = pow(clamp(vUv.y, 0.0, 1.0), 1.65) * smoothstep(1.0, 0.9, vUv.y);
          float edgeSoft = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.35);
          float alpha = axialFade * edgeSoft * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
  }

  private createVolumetricCone(x: number, y: number, z: number): THREE.Mesh {
    const length = 18;
    const radius = 2.65;
    const geo = new THREE.ConeGeometry(radius, length, 20, 1, true);
    // Move apex to origin and point cone forward along -Z with gentle downward tilt
    geo.translate(0, -length * 0.5, 0);
    geo.rotateX(-Math.PI / 2 - 0.055);
    const mesh = new THREE.Mesh(geo, this.beamConeMat);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 4;
    return mesh;
  }

  /**
   * Loads a custom .glb vehicle model from VEHICLE_CONFIG.customModelUrl
   * and swaps it cleanly into bodyPivot while preserving lights & suspension.
   */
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
      this.headlightRingMat.color.setHex(0x8a95a8);
      return;
    }

    const isHigh = mode === 'high';
    const intensity = isHigh ? 175 : 98;
    const distance = isHigh ? 145 : 92;
    const angle = isHigh ? Math.PI * 0.28 : Math.PI * 0.21;
    const targetZ = isHigh ? -46 : -26;

    for (const spot of [this.spotLeft, this.spotRight]) {
      spot.intensity = intensity;
      spot.distance = distance;
      spot.angle = angle;
      spot.target.position.z = targetZ;
    }

    this.beamConeMat.uniforms['uOpacity']!.value = isHigh ? 0.24 : 0.14;
    for (const cone of this.beamCones) {
      cone.visible = true;
      cone.scale.set(isHigh ? 1.25 : 1.0, isHigh ? 1.15 : 1.0, isHigh ? 1.35 : 1.0);
    }

    this.headlightCoreMat.color.setHex(isHigh ? 0xffffff : 0xeef5ff);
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

    // Spin all 4 wheels smoothly by linear road speed
    this.wheelSpinAngle -= (speedMps * dt) / VEHICLE_CONFIG.wheelRadius;
    for (const wheel of this.wheels) {
      wheel.spinMesh.rotation.x = this.wheelSpinAngle;
      if (wheel.isFront) {
        wheel.steerPivot.rotation.y = steerAngle;
      }
    }

    // Subtle SUV suspension body roll (leans outward in turns) & pitch (squat/dive)
    const targetRoll = THREE.MathUtils.clamp(-lateralAccel * 0.0046, -0.075, 0.075);
    const targetPitch = THREE.MathUtils.clamp(longitudinalAccel * 0.0034, -0.048, 0.042);

    const damp = 1 - Math.exp(-10 * dt);
    this.currentRoll += (targetRoll - this.currentRoll) * damp;
    this.currentPitch += (targetPitch - this.currentPitch) * damp;

    // Subtle V8 idle vibration when engine is running
    let vibeY = 0;
    let vibeRoll = 0;
    if (engineRunning) {
      this.vibePhase += dt * (26 + (rpm / 7000) * 38);
      const amp = speedMps < 2 ? 0.0032 : 0.0012;
      vibeY = Math.sin(this.vibePhase) * amp;
      vibeRoll = Math.cos(this.vibePhase * 0.5) * amp * 0.5;
    }

    this.bodyPivot.position.y = vibeY;
    this.bodyPivot.rotation.z = this.currentRoll + vibeRoll;
    this.bodyPivot.rotation.x = this.currentPitch;

    // Taillight brightness surge on braking
    const targetTailEmissive = braking ? 5.2 : engineRunning ? 1.55 : 0.7;
    const targetThirdEmissive = braking ? 5.8 : 0.08;
    const targetBrakeLight = braking ? 9.5 : engineRunning ? 1.6 : 0.4;

    this.taillightMat.emissiveIntensity += (targetTailEmissive - this.taillightMat.emissiveIntensity) * Math.min(1, dt * 18);
    this.brakeThirdMat.emissiveIntensity += (targetThirdEmissive - this.brakeThirdMat.emissiveIntensity) * Math.min(1, dt * 18);
    this.brakePointLight.intensity += (targetBrakeLight - this.brakePointLight.intensity) * Math.min(1, dt * 18);
  }
}
