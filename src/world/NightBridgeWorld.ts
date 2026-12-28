import * as THREE from 'three';
import type { LookPreset, RoadSample, WeatherPreset } from '../types';
import {
  createGlowSpriteTexture,
  createLightPoolTexture,
  createWetAsphaltTextures,
} from './ProceduralTextures';
import { ROAD_HALF_WIDTH, RoadSpline } from './RoadSpline';

const CHUNK_LENGTH = 24;
const CHUNK_STEPS = 6; // 4m per longitudinal subdivision matching spline knots
const CHUNK_COUNT = 26; // 624m visible bridge span
const CHUNKS_BEHIND = 3; // 72m behind player
const PYLON_STRIDE = 6; // Illuminated suspension tower every 144m
const DYNAMIC_LAMP_LIGHT_COUNT = 6;
const RAIN_PARTICLE_COUNT = 1200;

interface BridgeChunk {
  chunkIndex: number;
  group: THREE.Group;
  roadGeo: THREE.BufferGeometry;
  barrierLeftGeo: THREE.BufferGeometry;
  barrierRightGeo: THREE.BufferGeometry;
  topRailLeftGeo: THREE.BufferGeometry;
  topRailRightGeo: THREE.BufferGeometry;
  girderGeo: THREE.BufferGeometry;
  lampRig: THREE.Group;
  lightPoolLeft: THREE.Mesh;
  lightPoolRight: THREE.Mesh;
  reflectors: THREE.Group;
  pylonRig: THREE.Group;
  cableLines: THREE.LineSegments;
  cableGeo: THREE.BufferGeometry;
  cableLights: THREE.Points;
  cableLightGeo: THREE.BufferGeometry;
  lampWorldPosLeft: THREE.Vector3;
  lampWorldPosRight: THREE.Vector3;
}

const LOOK_CONFIGS: Record<
  LookPreset,
  {
    bg: number;
    fog: number;
    skyZenith: number;
    skyMid: number;
    skyHorizon: number;
    ambient: number;
    lampColor: number;
    exposure: number;
  }
> = {
  gloria: {
    bg: 0x050810,
    fog: 0x0b1526,
    skyZenith: 0x050810,
    skyMid: 0x0b1526,
    skyHorizon: 0x132238,
    ambient: 0x42577a,
    lampColor: 0xffe9c4,
    exposure: 1.22,
  },
  neon: {
    bg: 0x06070d,
    fog: 0x0e0c21,
    skyZenith: 0x050511,
    skyMid: 0x130e28,
    skyHorizon: 0x261538,
    ambient: 0x393060,
    lampColor: 0xffc68a,
    exposure: 1.25,
  },
  cold: {
    bg: 0x050a12,
    fog: 0x0a1829,
    skyZenith: 0x04070d,
    skyMid: 0x0c1e34,
    skyHorizon: 0x18314d,
    ambient: 0x3a5878,
    lampColor: 0xe6f2ff,
    exposure: 1.18,
  },
  mono: {
    bg: 0x070708,
    fog: 0x111216,
    skyZenith: 0x040405,
    skyMid: 0x101114,
    skyHorizon: 0x1f2126,
    ambient: 0x3b3d44,
    lampColor: 0xededed,
    exposure: 1.14,
  },
};

function createRibbonGeometry(steps: number): THREE.BufferGeometry {
  const vertsPerRow = 2;
  const vertexCount = (steps + 1) * vertsPerRow;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const v = i / steps;
    uvs[i * 4 + 0] = 0;
    uvs[i * 4 + 1] = v;
    uvs[i * 4 + 2] = 1;
    uvs[i * 4 + 3] = v;

    normals[i * 6 + 0] = 0;
    normals[i * 6 + 1] = 1;
    normals[i * 6 + 2] = 0;
    normals[i * 6 + 3] = 0;
    normals[i * 6 + 4] = 1;
    normals[i * 6 + 5] = 0;

    if (i < steps) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createExtrudedProfileGeometry(steps: number): THREE.BufferGeometry {
  const profilePts = 4;
  const positions = new Float32Array((steps + 1) * profilePts * 3);
  const indices: number[] = [];

  for (let i = 0; i < steps; i++) {
    const row0 = i * profilePts;
    const row1 = (i + 1) * profilePts;
    const edges: [number, number][] = [
      [1, 2],
      [2, 3],
      [3, 0],
    ];
    for (const [p0, p1] of edges) {
      const a = row0 + p0;
      const b = row0 + p1;
      const c = row1 + p0;
      const d = row1 + p1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Endless illuminated midnight bay bridge world:
 * - Seamless midnight-blue sky gradient (#0b1526 to #050810) matched to fog & water horizon
 * - Dark rippling bay water shader reflecting moonlight and distant coastal lights
 * - Smooth, broad coastal mountain silhouettes with soft moonlit snow ridges (no harsh spikes or seams)
 * - Dark wet asphalt with realistic roughness variation, concrete side barriers, lane-edge reflectors,
 *   soft emissive warm-white streetlight heads, and illuminated suspension bridge towers
 */
export class NightBridgeWorld {
  public readonly road: RoadSpline;
  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;

  private readonly fog: THREE.FogExp2;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly moonDirLight: THREE.DirectionalLight;

  private readonly skyUniforms: {
    uZenith: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
  };
  private readonly skyMesh: THREE.Mesh;

  private readonly waterUniforms: {
    uTime: { value: number };
    uPlayerPos: { value: THREE.Vector2 };
    uHorizonColor: { value: THREE.Color };
  };
  private readonly waterMesh: THREE.Mesh;

  private readonly mountainUniforms: {
    uHorizonColor: { value: THREE.Color };
  };
  private readonly horizonGroup: THREE.Group;

  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly concreteBarrierMat: THREE.MeshStandardMaterial;
  private readonly topRailMat: THREE.MeshStandardMaterial;
  private readonly girderMat: THREE.MeshStandardMaterial;
  private readonly towerMat: THREE.MeshStandardMaterial;
  private readonly towerGlowMat: THREE.MeshBasicMaterial;
  private readonly poleMat: THREE.MeshStandardMaterial;
  private readonly bulbMat: THREE.MeshBasicMaterial;
  private readonly lightPoolMat: THREE.MeshBasicMaterial;
  private readonly lampSpriteMat: THREE.SpriteMaterial;
  private readonly reflectorLeftMat: THREE.MeshBasicMaterial;
  private readonly reflectorRightMat: THREE.MeshBasicMaterial;
  private readonly cableMat: THREE.LineBasicMaterial;
  private readonly cableLightMat: THREE.PointsMaterial;
  private readonly beaconMat: THREE.MeshBasicMaterial;

  private readonly chunks: BridgeChunk[] = [];
  private readonly lampPointLights: THREE.PointLight[] = [];

  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private rainActive = false;

  private currentMinChunkIndex = -999999;
  private elapsedTime = 0;

  private readonly sampleScratch: RoadSample = {
    s: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    heading: 0,
    curvature: 0,
  };
  private readonly sampleScratch2: RoadSample = {
    s: 0,
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    heading: 0,
    curvature: 0,
  };

  private currentLook: LookPreset = 'gloria';
  private currentWeather: WeatherPreset = 'clear';

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, road: RoadSpline) {
    this.scene = scene;
    this.renderer = renderer;
    this.road = road;

    const initialLook = LOOK_CONFIGS.gloria;
    this.scene.background = new THREE.Color(initialLook.bg);
    this.fog = new THREE.FogExp2(initialLook.fog, 0.0021);
    this.scene.fog = this.fog;

    // Balanced cool midnight skylight + crisp directional moon rim lighting
    this.hemiLight = new THREE.HemisphereLight(initialLook.ambient, 0x121620, 0.96);
    this.scene.add(this.hemiLight);

    this.moonDirLight = new THREE.DirectionalLight(0xa6c4f0, 0.58);
    this.moonDirLight.position.set(70, 115, -80);
    this.scene.add(this.moonDirLight);

    this.skyUniforms = {
      uZenith: { value: new THREE.Color(initialLook.skyZenith) },
      uMid: { value: new THREE.Color(initialLook.skyMid) },
      uHorizon: { value: new THREE.Color(initialLook.skyHorizon) },
    };
    this.skyMesh = this.buildSkyDome();
    this.scene.add(this.skyMesh);

    this.waterUniforms = {
      uTime: { value: 0 },
      uPlayerPos: { value: new THREE.Vector2(0, 0) },
      uHorizonColor: { value: new THREE.Color(initialLook.skyHorizon) },
    };
    this.waterMesh = this.buildRipplingWater();
    this.scene.add(this.waterMesh);

    this.mountainUniforms = {
      uHorizonColor: { value: new THREE.Color(initialLook.skyHorizon) },
    };
    this.horizonGroup = this.buildSmoothHorizonMountainsAndShoreline();
    this.scene.add(this.horizonGroup);

    // Dark wet asphalt driven primarily by real roughnessMap variation + dynamic lights
    const asphalt = createWetAsphaltTextures();
    asphalt.map.repeat.set(1, 1.5);
    asphalt.roughnessMap.repeat.set(1, 1.5);
    asphalt.bumpMap.repeat.set(1, 1.5);

    this.roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.025,
      roughness: 0.92, // Scaled cleanly by roughnessMap (0.14..0.72)
      metalness: 0.24,
    });

    this.concreteBarrierMat = new THREE.MeshStandardMaterial({
      color: 0x676d78,
      roughness: 0.7,
      metalness: 0.1,
    });

    this.topRailMat = new THREE.MeshStandardMaterial({
      color: 0x8f98a6,
      roughness: 0.34,
      metalness: 0.78,
    });

    this.girderMat = new THREE.MeshStandardMaterial({
      color: 0x1a2029,
      roughness: 0.75,
      metalness: 0.35,
    });

    this.towerMat = new THREE.MeshStandardMaterial({
      color: 0x626975,
      roughness: 0.5,
      metalness: 0.42,
    });

    this.towerGlowMat = new THREE.MeshBasicMaterial({
      color: 0xfff0d2,
    });

    this.poleMat = new THREE.MeshStandardMaterial({
      color: 0x2d3440,
      roughness: 0.42,
      metalness: 0.78,
    });

    this.bulbMat = new THREE.MeshBasicMaterial({
      color: 0xfff7e6,
    });

    // Delicate specular pool accent (low opacity, no heavy brown/yellow wash!)
    this.lightPoolMat = new THREE.MeshBasicMaterial({
      map: createLightPoolTexture(),
      color: initialLook.lampColor,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    // Tight, crisp soft emissive halo around the luminaire head
    this.lampSpriteMat = new THREE.SpriteMaterial({
      map: createGlowSpriteTexture(),
      color: initialLook.lampColor,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Lane-edge reflector studs along both concrete barriers
    this.reflectorLeftMat = new THREE.MeshBasicMaterial({ color: 0xe6f0ff });
    this.reflectorRightMat = new THREE.MeshBasicMaterial({ color: 0xffc45e });

    this.cableMat = new THREE.LineBasicMaterial({
      color: 0x6e7a8f,
      transparent: true,
      opacity: 0.56,
    });

    this.cableLightMat = new THREE.PointsMaterial({
      color: 0xfff0cc,
      size: 0.65,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true,
    });

    this.beaconMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
    });

    for (let i = 0; i < CHUNK_COUNT; i++) {
      const chunk = this.createChunk();
      this.chunks.push(chunk);
      this.scene.add(chunk.group);
    }

    // Dynamic neutral warm-white PointLights casting genuine specular sheen across asphalt & G63 hood/roof
    for (let i = 0; i < DYNAMIC_LAMP_LIGHT_COUNT; i++) {
      const light = new THREE.PointLight(initialLook.lampColor, 54, 40, 1.45);
      light.position.set(0, 9.2, 0);
      this.lampPointLights.push(light);
      this.scene.add(light);
    }

    // Drizzle streaks
    this.rainPositions = new Float32Array(RAIN_PARTICLE_COUNT * 2 * 3);
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xb7cbe6,
      transparent: true,
      opacity: 0.32,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.initRainOffsets();
    this.scene.add(this.rainLines);

    this.update(0, new THREE.Vector3(0, 0, 0), 0);
  }

  private buildSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(980, 40, 28);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        varying vec3 vDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        void main() {
          // Seamless continuous gradient across the horizon (no hard band edge)
          float h = clamp(vDir.y, -0.06, 1.0);
          float tMid = smoothstep(-0.02, 0.24, h);
          float tZen = smoothstep(0.18, 0.78, h);
          vec3 col = mix(uHorizon, uMid, tMid);
          col = mix(col, uZenith, tZen);

          // Soft sparse midnight stars well above the horizon haze
          if (vDir.y > 0.12) {
            vec3 cell = floor(vDir * 260.0);
            float n = hash(cell);
            if (n > 0.9972) {
              float tw = smoothstep(0.9972, 1.0, n);
              col += vec3(0.84, 0.91, 1.0) * tw * smoothstep(0.12, 0.44, vDir.y) * 0.58;
            }
          }

          // Subtle moonlit atmospheric glow
          vec3 moonDir = normalize(vec3(0.42, 0.48, -0.76));
          float m = max(dot(normalize(vDir), moonDir), 0.0);
          col += vec3(0.45, 0.62, 0.88) * pow(m, 16.0) * 0.11;
          col += vec3(0.88, 0.94, 1.0) * pow(m, 480.0) * 0.75;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -12;
    return mesh;
  }

  private buildRipplingWater(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(1850, 1850, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uPlayerPos;
        uniform vec3 uHorizonColor;
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          float d = length(p - uPlayerPos);

          // Smooth rippling midnight bay water
          float w1 = sin(p.x * 0.21 + uTime * 1.1 + cos(p.y * 0.12)) * 0.5 + 0.5;
          float w2 = sin(p.y * 0.29 - uTime * 0.88 + sin(p.x * 0.09)) * 0.5 + 0.5;
          float w3 = sin((p.x - p.y) * 0.36 + uTime * 1.45) * 0.5 + 0.5;
          float ripple = (w1 * 0.45 + w2 * 0.35 + w3 * 0.2);

          vec3 deepWater = vec3(0.022, 0.039, 0.072);
          vec3 moonCrest = vec3(0.12, 0.18, 0.29);
          vec3 shoreGlow = vec3(0.36, 0.29, 0.2);

          float crestMask = smoothstep(0.64, 0.96, ripple);
          float shoreBand = smoothstep(140.0, 440.0, d) * (1.0 - smoothstep(440.0, 720.0, d));
          float warmMask = smoothstep(0.75, 0.98, ripple) * (0.14 + shoreBand * 0.46);

          vec3 col = mix(deepWater, moonCrest, crestMask * 0.62);
          col += shoreGlow * warmMask * 0.36;

          // Blend seamlessly into exact sky horizon color so there is zero hard horizon seam
          float horizonFade = smoothstep(280.0, 820.0, d);
          col = mix(col, uHorizonColor * 0.92, horizonFade);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -11.5;
    return mesh;
  }

  /**
   * Builds smooth, broad distant coastal mountain silhouettes with shader-blended horizon mist
   * and subtle moonlit snow ridges (no jagged spikes or hard base seams) + shoreline city lights.
   */
  private buildSmoothHorizonMountainsAndShoreline(): THREE.Group {
    const group = new THREE.Group();

    const segs = 240;
    const rows = 5;
    const radius = 730;
    const baseY = -12.2;

    const positions: number[] = [];
    const elevFracs: number[] = [];
    const peakHeights: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);

      // Gentle low-frequency broad coastal ranges (no high-frequency jagged spikes!)
      const rangeA = Math.sin(a * 3.0 + 0.4) * 14;
      const rangeB = Math.cos(a * 6.0 - 1.1) * 9;
      const rangeC = Math.sin(a * 9.0 + 2.2) * 4.5;
      const smoothPeak = Math.max(10, 26 + rangeA + rangeB + rangeC);

      for (let r = 0; r <= rows; r++) {
        const frac = r / rows;
        const y = baseY + smoothPeak * frac;
        const rad = radius - frac * 18;
        positions.push(cosA * rad, y, sinA * rad);
        elevFracs.push(frac);
        peakHeights.push(smoothPeak);
      }

      if (i < segs) {
        const stride = rows + 1;
        for (let r = 0; r < rows; r++) {
          const a0 = i * stride + r;
          const a1 = a0 + 1;
          const b0 = (i + 1) * stride + r;
          const b1 = b0 + 1;
          indices.push(a0, b0, a1, b0, b1, a1);
        }
      }
    }

    const mountainGeo = new THREE.BufferGeometry();
    mountainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    mountainGeo.setAttribute('aElev', new THREE.Float32BufferAttribute(elevFracs, 1));
    mountainGeo.setAttribute('aPeak', new THREE.Float32BufferAttribute(peakHeights, 1));
    mountainGeo.setIndex(indices);

    const mountainMat = new THREE.ShaderMaterial({
      uniforms: this.mountainUniforms,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        attribute float aElev;
        attribute float aPeak;
        varying float vElev;
        varying float vPeak;
        void main() {
          vElev = aElev;
          vPeak = aPeak;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizonColor;
        varying float vElev;
        varying float vPeak;
        void main() {
          vec3 baseSlope = mix(uHorizonColor * 0.72, vec3(0.045, 0.075, 0.13), smoothstep(0.0, 0.45, vElev));
          vec3 snowTint = vec3(0.32, 0.43, 0.58);
          float snowFactor = smoothstep(0.68, 0.98, vElev) * smoothstep(24.0, 44.0, vPeak);
          vec3 col = mix(baseSlope, snowTint, snowFactor * 0.65);

          // Soft atmospheric mist blending into the sky along top & base
          float alpha = smoothstep(0.0, 0.14, vElev) * 0.92;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mountains = new THREE.Mesh(mountainGeo, mountainMat);
    mountains.renderOrder = -6;
    group.add(mountains);

    // Sparkling distant coastal town lights along the dark shoreline
    const lightCount = 1050;
    const ptPositions = new Float32Array(lightCount * 2 * 3);
    const ptColors = new Float32Array(lightCount * 2 * 3);

    let seed = 7717;
    const rand = (): number => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const warmAmber = new THREE.Color(0xffd280);
    const warmWhite = new THREE.Color(0xfff4df);
    const coolCity = new THREE.Color(0xa8d0ff);

    for (let i = 0; i < lightCount; i++) {
      const cluster = Math.floor(rand() * 14);
      const baseAngle = (cluster / 14) * Math.PI * 2;
      const angle = baseAngle + (rand() - 0.5) * 0.36;
      const r = 590 + rand() * 85;
      const elevation = -10.2 + Math.pow(rand(), 2.4) * 14;

      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      const roll = rand();
      const baseCol = roll < 0.56 ? warmAmber : roll < 0.88 ? warmWhite : coolCity;
      const brightness = 0.5 + rand() * 0.45;

      const idx = i * 6;
      ptPositions[idx + 0] = x;
      ptPositions[idx + 1] = elevation;
      ptPositions[idx + 2] = z;
      ptColors[idx + 0] = baseCol.r * brightness;
      ptColors[idx + 1] = baseCol.g * brightness;
      ptColors[idx + 2] = baseCol.b * brightness;

      ptPositions[idx + 3] = x * 0.94;
      ptPositions[idx + 4] = -11.35;
      ptPositions[idx + 5] = z * 0.94;
      ptColors[idx + 3] = baseCol.r * brightness * 0.3;
      ptColors[idx + 4] = baseCol.g * brightness * 0.3;
      ptColors[idx + 5] = baseCol.b * brightness * 0.3;
    }

    const shoreGeo = new THREE.BufferGeometry();
    shoreGeo.setAttribute('position', new THREE.BufferAttribute(ptPositions, 3));
    shoreGeo.setAttribute('color', new THREE.BufferAttribute(ptColors, 3));

    const shoreMat = new THREE.PointsMaterial({
      size: 2.3,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      fog: false,
      sizeAttenuation: true,
    });
    const shorePoints = new THREE.Points(shoreGeo, shoreMat);
    group.add(shorePoints);

    return group;
  }

  private createChunk(): BridgeChunk {
    const group = new THREE.Group();

    const roadGeo = createRibbonGeometry(CHUNK_STEPS);
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    group.add(roadMesh);

    const barrierLeftGeo = createExtrudedProfileGeometry(CHUNK_STEPS);
    const barrierLeft = new THREE.Mesh(barrierLeftGeo, this.concreteBarrierMat);
    group.add(barrierLeft);

    const barrierRightGeo = createExtrudedProfileGeometry(CHUNK_STEPS);
    const barrierRight = new THREE.Mesh(barrierRightGeo, this.concreteBarrierMat);
    group.add(barrierRight);

    const topRailLeftGeo = createExtrudedProfileGeometry(CHUNK_STEPS);
    const topRailLeft = new THREE.Mesh(topRailLeftGeo, this.topRailMat);
    group.add(topRailLeft);

    const topRailRightGeo = createExtrudedProfileGeometry(CHUNK_STEPS);
    const topRailRight = new THREE.Mesh(topRailRightGeo, this.topRailMat);
    group.add(topRailRight);

    const girderGeo = createExtrudedProfileGeometry(CHUNK_STEPS);
    const girder = new THREE.Mesh(girderGeo, this.girderMat);
    group.add(girder);

    // Overhead twin streetlights with crisp soft emissive heads (no oversized yellow smear!)
    const lampRig = new THREE.Group();
    const poleGeo = new THREE.CylinderGeometry(0.095, 0.135, 9.5, 6);
    const armGeo = new THREE.BoxGeometry(2.4, 0.1, 0.12);
    const headHousingGeo = new THREE.BoxGeometry(0.74, 0.12, 0.34);
    const headEmissiveGeo = new THREE.PlaneGeometry(0.64, 0.24);
    headEmissiveGeo.rotateX(Math.PI / 2);

    for (const side of [-1, 1] as const) {
      const pole = new THREE.Mesh(poleGeo, this.poleMat);
      pole.position.set(side * (ROAD_HALF_WIDTH + 0.34), 4.75, 0);
      lampRig.add(pole);

      const arm = new THREE.Mesh(armGeo, this.poleMat);
      arm.position.set(side * (ROAD_HALF_WIDTH - 0.78), 9.3, 0);
      lampRig.add(arm);

      const housing = new THREE.Mesh(headHousingGeo, this.poleMat);
      housing.position.set(side * (ROAD_HALF_WIDTH - 1.88), 9.22, 0);
      lampRig.add(housing);

      const emitter = new THREE.Mesh(headEmissiveGeo, this.bulbMat);
      emitter.position.set(side * (ROAD_HALF_WIDTH - 1.88), 9.155, 0);
      lampRig.add(emitter);

      // Subtle compact luminaire bloom sprite (1.85m instead of 4.9m)
      const glow = new THREE.Sprite(this.lampSpriteMat);
      glow.position.set(side * (ROAD_HALF_WIDTH - 1.88), 9.1, 0);
      glow.scale.set(1.85, 1.85, 1);
      lampRig.add(glow);
    }
    group.add(lampRig);

    // Subtle specular sheen decals under lamps
    const poolGeo = new THREE.PlaneGeometry(6.8, 11.5);
    poolGeo.rotateX(-Math.PI / 2);
    const lightPoolLeft = new THREE.Mesh(poolGeo, this.lightPoolMat);
    const lightPoolRight = new THREE.Mesh(poolGeo, this.lightPoolMat);
    group.add(lightPoolLeft, lightPoolRight);

    // Lane-edge reflector studs (cat's-eyes along both concrete barrier bases, 2 pairs per chunk)
    const reflectors = new THREE.Group();
    const studGeo = new THREE.BoxGeometry(0.14, 0.055, 0.22);
    for (let k = 0; k < 2; k++) {
      const leftStud = new THREE.Mesh(studGeo, this.reflectorLeftMat);
      const rightStud = new THREE.Mesh(studGeo, this.reflectorRightMat);
      reflectors.add(leftStud, rightStud);
    }
    group.add(reflectors);

    // Illuminated suspension bridge tower pylon
    const pylonRig = new THREE.Group();
    const towerLegGeo = new THREE.BoxGeometry(1.55, 62, 1.95);
    const leftLeg = new THREE.Mesh(towerLegGeo, this.towerMat);
    leftLeg.position.set(-(ROAD_HALF_WIDTH + 1.5), 11, 0);
    const rightLeg = new THREE.Mesh(towerLegGeo, this.towerMat);
    rightLeg.position.set(ROAD_HALF_WIDTH + 1.5, 11, 0);

    const upperBeamGeo = new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + 4.4, 1.8, 1.85);
    const upperBeam = new THREE.Mesh(upperBeamGeo, this.towerMat);
    upperBeam.position.set(0, 39.5, 0);

    const midBeam = new THREE.Mesh(upperBeamGeo, this.towerMat);
    midBeam.position.set(0, 21.5, 0);

    const stripGeo = new THREE.BoxGeometry(0.24, 36, 0.22);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-0.96, 0.96] as const) {
        const strip = new THREE.Mesh(stripGeo, this.towerGlowMat);
        strip.position.set(sx * (ROAD_HALF_WIDTH + 0.72), 21, sz);
        pylonRig.add(strip);
      }
    }

    const beaconGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const beaconL = new THREE.Mesh(beaconGeo, this.beaconMat);
    beaconL.position.set(-(ROAD_HALF_WIDTH + 1.5), 42.6, 0);
    const beaconR = new THREE.Mesh(beaconGeo, this.beaconMat);
    beaconR.position.set(ROAD_HALF_WIDTH + 1.5, 42.6, 0);

    pylonRig.add(leftLeg, rightLeg, upperBeam, midBeam, beaconL, beaconR);
    pylonRig.visible = false;
    group.add(pylonRig);

    const cablePositions = new Float32Array(12 * 2 * 2 * 3);
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.BufferAttribute(cablePositions, 3));
    const cableLines = new THREE.LineSegments(cableGeo, this.cableMat);
    cableLines.visible = false;
    cableLines.frustumCulled = false;
    group.add(cableLines);

    const cableLightPositions = new Float32Array(12 * 2 * 3);
    const cableLightGeo = new THREE.BufferGeometry();
    cableLightGeo.setAttribute('position', new THREE.BufferAttribute(cableLightPositions, 3));
    const cableLights = new THREE.Points(cableLightGeo, this.cableLightMat);
    cableLights.visible = false;
    cableLights.frustumCulled = false;
    group.add(cableLights);

    return {
      chunkIndex: -999999,
      group,
      roadGeo,
      barrierLeftGeo,
      barrierRightGeo,
      topRailLeftGeo,
      topRailRightGeo,
      girderGeo,
      lampRig,
      lightPoolLeft,
      lightPoolRight,
      reflectors,
      pylonRig,
      cableLines,
      cableGeo,
      cableLights,
      cableLightGeo,
      lampWorldPosLeft: new THREE.Vector3(),
      lampWorldPosRight: new THREE.Vector3(),
    };
  }

  private rebuildChunkGeometry(chunk: BridgeChunk, chunkIndex: number): void {
    chunk.chunkIndex = chunkIndex;
    const sStart = chunkIndex * CHUNK_LENGTH;
    const stepLen = CHUNK_LENGTH / CHUNK_STEPS;

    const roadPos = chunk.roadGeo.getAttribute('position') as THREE.BufferAttribute;
    const barLPos = chunk.barrierLeftGeo.getAttribute('position') as THREE.BufferAttribute;
    const barRPos = chunk.barrierRightGeo.getAttribute('position') as THREE.BufferAttribute;
    const topLPos = chunk.topRailLeftGeo.getAttribute('position') as THREE.BufferAttribute;
    const topRPos = chunk.topRailRightGeo.getAttribute('position') as THREE.BufferAttribute;
    const girderPos = chunk.girderGeo.getAttribute('position') as THREE.BufferAttribute;

    const rInner = ROAD_HALF_WIDTH - 0.16;
    const rOuter = ROAD_HALF_WIDTH + 0.56;
    const barrierH = 0.88;

    for (let i = 0; i <= CHUNK_STEPS; i++) {
      const s = sStart + i * stepLen;
      this.road.sample(s, this.sampleScratch);
      const p = this.sampleScratch.position;
      const r = this.sampleScratch.right;

      roadPos.setXYZ(i * 2 + 0, p.x - r.x * ROAD_HALF_WIDTH, 0, p.z - r.z * ROAD_HALF_WIDTH);
      roadPos.setXYZ(i * 2 + 1, p.x + r.x * ROAD_HALF_WIDTH, 0, p.z + r.z * ROAD_HALF_WIDTH);

      const li = i * 4;
      barLPos.setXYZ(li + 0, p.x - r.x * rOuter, -0.35, p.z - r.z * rOuter);
      barLPos.setXYZ(li + 1, p.x - r.x * rInner, 0, p.z - r.z * rInner);
      barLPos.setXYZ(li + 2, p.x - r.x * (rInner + 0.12), barrierH, p.z - r.z * (rInner + 0.12));
      barLPos.setXYZ(li + 3, p.x - r.x * rOuter, barrierH, p.z - r.z * rOuter);

      barRPos.setXYZ(li + 0, p.x + r.x * rInner, 0, p.z + r.z * rInner);
      barRPos.setXYZ(li + 1, p.x + r.x * rOuter, -0.35, p.z + r.z * rOuter);
      barRPos.setXYZ(li + 2, p.x + r.x * rOuter, barrierH, p.z + r.z * rOuter);
      barRPos.setXYZ(li + 3, p.x + r.x * (rInner + 0.12), barrierH, p.z + r.z * (rInner + 0.12));

      const railMid = rInner + 0.34;
      topLPos.setXYZ(li + 0, p.x - r.x * (railMid + 0.06), barrierH + 0.34, p.z - r.z * (railMid + 0.06));
      topLPos.setXYZ(li + 1, p.x - r.x * (railMid - 0.06), barrierH + 0.34, p.z - r.z * (railMid - 0.06));
      topLPos.setXYZ(li + 2, p.x - r.x * (railMid - 0.06), barrierH + 0.46, p.z - r.z * (railMid - 0.06));
      topLPos.setXYZ(li + 3, p.x - r.x * (railMid + 0.06), barrierH + 0.46, p.z - r.z * (railMid + 0.06));

      topRPos.setXYZ(li + 0, p.x + r.x * (railMid - 0.06), barrierH + 0.34, p.z + r.z * (railMid - 0.06));
      topRPos.setXYZ(li + 1, p.x + r.x * (railMid + 0.06), barrierH + 0.34, p.z + r.z * (railMid + 0.06));
      topRPos.setXYZ(li + 2, p.x + r.x * (railMid + 0.06), barrierH + 0.46, p.z + r.z * (railMid + 0.06));
      topRPos.setXYZ(li + 3, p.x + r.x * (railMid - 0.06), barrierH + 0.46, p.z + r.z * (railMid - 0.06));

      const gHalf = ROAD_HALF_WIDTH - 0.55;
      girderPos.setXYZ(li + 0, p.x - r.x * gHalf, -2.5, p.z - r.z * gHalf);
      girderPos.setXYZ(li + 1, p.x + r.x * gHalf, -2.5, p.z + r.z * gHalf);
      girderPos.setXYZ(li + 2, p.x + r.x * (gHalf + 0.5), -0.08, p.z + r.z * (gHalf + 0.5));
      girderPos.setXYZ(li + 3, p.x - r.x * (gHalf + 0.5), -0.08, p.z - r.z * (gHalf + 0.5));
    }

    roadPos.needsUpdate = true;
    barLPos.needsUpdate = true;
    barRPos.needsUpdate = true;
    topLPos.needsUpdate = true;
    topRPos.needsUpdate = true;
    girderPos.needsUpdate = true;

    chunk.roadGeo.computeBoundingSphere();
    chunk.barrierLeftGeo.computeVertexNormals();
    chunk.barrierLeftGeo.computeBoundingSphere();
    chunk.barrierRightGeo.computeVertexNormals();
    chunk.barrierRightGeo.computeBoundingSphere();
    chunk.topRailLeftGeo.computeVertexNormals();
    chunk.topRailLeftGeo.computeBoundingSphere();
    chunk.topRailRightGeo.computeVertexNormals();
    chunk.topRailRightGeo.computeBoundingSphere();
    chunk.girderGeo.computeVertexNormals();
    chunk.girderGeo.computeBoundingSphere();

    // Place lane-edge reflectors along both concrete barriers (at 25% & 75% of chunk)
    const reflectorLat = ROAD_HALF_WIDTH - 0.36;
    for (let k = 0; k < 2; k++) {
      const sRef = sStart + (k === 0 ? 6 : 18);
      this.road.sample(sRef, this.sampleScratch);
      const p = this.sampleScratch.position;
      const r = this.sampleScratch.right;

      const leftStud = chunk.reflectors.children[k * 2]!;
      leftStud.position.set(p.x - r.x * reflectorLat, 0.035, p.z - r.z * reflectorLat);
      leftStud.rotation.set(0, this.sampleScratch.heading, 0);

      const rightStud = chunk.reflectors.children[k * 2 + 1]!;
      rightStud.position.set(p.x + r.x * reflectorLat, 0.035, p.z + r.z * reflectorLat);
      rightStud.rotation.set(0, this.sampleScratch.heading, 0);
    }

    // Place streetlight rig & subtle wet-asphalt specular pools at chunk midpoint
    const sMid = sStart + CHUNK_LENGTH * 0.5;
    this.road.sample(sMid, this.sampleScratch);
    chunk.lampRig.position.copy(this.sampleScratch.position);
    chunk.lampRig.rotation.set(0, this.sampleScratch.heading, 0);

    const poolLat = ROAD_HALF_WIDTH - 2.3;
    chunk.lightPoolLeft.position.set(
      this.sampleScratch.position.x - this.sampleScratch.right.x * poolLat,
      0.02,
      this.sampleScratch.position.z - this.sampleScratch.right.z * poolLat,
    );
    chunk.lightPoolLeft.rotation.set(0, this.sampleScratch.heading, 0);

    chunk.lightPoolRight.position.set(
      this.sampleScratch.position.x + this.sampleScratch.right.x * poolLat,
      0.02,
      this.sampleScratch.position.z + this.sampleScratch.right.z * poolLat,
    );
    chunk.lightPoolRight.rotation.set(0, this.sampleScratch.heading, 0);

    const lampLat = ROAD_HALF_WIDTH - 1.9;
    chunk.lampWorldPosLeft.set(
      this.sampleScratch.position.x - this.sampleScratch.right.x * lampLat,
      8.9,
      this.sampleScratch.position.z - this.sampleScratch.right.z * lampLat,
    );
    chunk.lampWorldPosRight.set(
      this.sampleScratch.position.x + this.sampleScratch.right.x * lampLat,
      8.9,
      this.sampleScratch.position.z + this.sampleScratch.right.z * lampLat,
    );

    const hasPylon = chunkIndex >= 0 && chunkIndex % PYLON_STRIDE === 4;
    chunk.pylonRig.visible = hasPylon;
    chunk.cableLines.visible = hasPylon;
    chunk.cableLights.visible = hasPylon;

    if (hasPylon) {
      chunk.pylonRig.position.copy(this.sampleScratch.position);
      chunk.pylonRig.rotation.set(0, this.sampleScratch.heading, 0);

      const cableAttr = chunk.cableGeo.getAttribute('position') as THREE.BufferAttribute;
      const cablePtAttr = chunk.cableLightGeo.getAttribute('position') as THREE.BufferAttribute;
      const towerLat = ROAD_HALF_WIDTH + 1.45;
      const deckLat = ROAD_HALF_WIDTH + 0.35;
      let vIdx = 0;
      let ptIdx = 0;

      for (const side of [-1, 1] as const) {
        const topX = this.sampleScratch.position.x + this.sampleScratch.right.x * side * towerLat;
        const topZ = this.sampleScratch.position.z + this.sampleScratch.right.z * side * towerLat;

        for (let k = 1; k <= 6; k++) {
          const anchorTopY = 23 + k * 2.85;
          for (const dir of [-1, 1] as const) {
            const anchorS = sMid + dir * (k * 10.8);
            this.road.sample(anchorS, this.sampleScratch2);
            const deckX = this.sampleScratch2.position.x + this.sampleScratch2.right.x * side * deckLat;
            const deckZ = this.sampleScratch2.position.z + this.sampleScratch2.right.z * side * deckLat;

            cableAttr.setXYZ(vIdx++, topX, anchorTopY, topZ);
            cableAttr.setXYZ(vIdx++, deckX, 0.9, deckZ);

            cablePtAttr.setXYZ(
              ptIdx++,
              (topX + deckX) * 0.5,
              (anchorTopY + 0.9) * 0.5,
              (topZ + deckZ) * 0.5,
            );
          }
        }
      }
      cableAttr.needsUpdate = true;
      cablePtAttr.needsUpdate = true;
    }
  }

  private initRainOffsets(): void {
    for (let i = 0; i < RAIN_PARTICLE_COUNT; i++) {
      const rx = (Math.random() - 0.5) * 70;
      const ry = Math.random() * 26;
      const rz = (Math.random() - 0.5) * 90;
      const base = i * 6;
      this.rainPositions[base + 0] = rx;
      this.rainPositions[base + 1] = ry;
      this.rainPositions[base + 2] = rz;
      this.rainPositions[base + 3] = rx;
      this.rainPositions[base + 4] = ry - 0.95;
      this.rainPositions[base + 5] = rz;
    }
  }

  public setLook(look: LookPreset): void {
    this.currentLook = look;
    const cfg = LOOK_CONFIGS[look];
    this.scene.background = new THREE.Color(cfg.bg);
    this.fog.color.setHex(cfg.fog);
    this.skyUniforms.uZenith.value.setHex(cfg.skyZenith);
    this.skyUniforms.uMid.value.setHex(cfg.skyMid);
    this.skyUniforms.uHorizon.value.setHex(cfg.skyHorizon);
    this.waterUniforms.uHorizonColor.value.setHex(cfg.skyHorizon);
    this.mountainUniforms.uHorizonColor.value.setHex(cfg.skyHorizon);
    this.hemiLight.color.setHex(cfg.ambient);
    this.lightPoolMat.color.setHex(cfg.lampColor);
    this.lampSpriteMat.color.setHex(cfg.lampColor);
    for (const light of this.lampPointLights) {
      light.color.setHex(cfg.lampColor);
    }
    this.renderer.toneMappingExposure = cfg.exposure;
    this.applyWeatherModifiers();
  }

  public setWeather(weather: WeatherPreset): void {
    this.currentWeather = weather;
    this.rainActive = weather === 'drizzle';
    this.rainLines.visible = this.rainActive;
    this.applyWeatherModifiers();
  }

  private applyWeatherModifiers(): void {
    if (this.currentWeather === 'fog') {
      this.fog.density = 0.0058;
      this.roadMat.roughness = 0.78;
      this.lightPoolMat.opacity = 0.22;
    } else if (this.currentWeather === 'drizzle') {
      this.fog.density = 0.0034;
      this.roadMat.roughness = 0.62;
      this.lightPoolMat.opacity = 0.26;
    } else {
      this.fog.density = this.currentLook === 'cold' ? 0.0026 : 0.0021;
      this.roadMat.roughness = 0.92;
      this.lightPoolMat.opacity = 0.16;
    }
  }

  public reset(): void {
    this.currentMinChunkIndex = -999999;
    for (const chunk of this.chunks) {
      chunk.chunkIndex = -999999;
    }
    this.update(0, new THREE.Vector3(0, 0, 0), 0);
  }

  public update(playerS: number, playerWorldPos: THREE.Vector3, dt: number): void {
    this.elapsedTime += dt;
    this.waterUniforms.uTime.value = this.elapsedTime;
    this.waterUniforms.uPlayerPos.value.set(playerWorldPos.x, playerWorldPos.z);

    this.road.ensureGeneratedUpTo(playerS + CHUNK_COUNT * CHUNK_LENGTH + 260);
    this.road.pruneBehind(playerS - 220);

    this.skyMesh.position.set(playerWorldPos.x, 0, playerWorldPos.z);
    this.waterMesh.position.set(playerWorldPos.x, -11.5, playerWorldPos.z);
    this.horizonGroup.position.set(playerWorldPos.x, 0, playerWorldPos.z);

    const playerChunk = Math.floor(playerS / CHUNK_LENGTH);
    const minNeeded = Math.max(0, playerChunk - CHUNKS_BEHIND);
    const maxNeeded = minNeeded + CHUNK_COUNT - 1;

    if (minNeeded !== this.currentMinChunkIndex) {
      this.currentMinChunkIndex = minNeeded;

      const occupied = new Set<number>();
      const staleChunks: BridgeChunk[] = [];
      for (const chunk of this.chunks) {
        if (chunk.chunkIndex >= minNeeded && chunk.chunkIndex <= maxNeeded) {
          occupied.add(chunk.chunkIndex);
        } else {
          staleChunks.push(chunk);
        }
      }

      let staleCursor = 0;
      for (let idx = minNeeded; idx <= maxNeeded; idx++) {
        if (!occupied.has(idx) && staleCursor < staleChunks.length) {
          this.rebuildChunkGeometry(staleChunks[staleCursor++]!, idx);
        }
      }
    }

    let lightIdx = 0;
    for (let offset = 0; offset < 3 && lightIdx < this.lampPointLights.length; offset++) {
      const targetIdx = playerChunk + offset;
      const chunk = this.chunks.find((c) => c.chunkIndex === targetIdx);
      if (!chunk) continue;
      if (lightIdx < this.lampPointLights.length) {
        this.lampPointLights[lightIdx++]!.position.copy(chunk.lampWorldPosLeft);
      }
      if (lightIdx < this.lampPointLights.length) {
        this.lampPointLights[lightIdx++]!.position.copy(chunk.lampWorldPosRight);
      }
    }

    if (this.rainActive && dt > 0) {
      this.rainLines.position.set(playerWorldPos.x, 0, playerWorldPos.z);
      const fall = 32 * dt;
      const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < RAIN_PARTICLE_COUNT; i++) {
        const base = i * 6;
        let y = this.rainPositions[base + 1]! - fall;
        if (y < 0.2) {
          y += 26;
        }
        this.rainPositions[base + 1] = y;
        this.rainPositions[base + 4] = y - 1.05;
      }
      posAttr.needsUpdate = true;
    }
  }
}
