import * as THREE from 'three';

export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Generates procedural wet night-asphalt textures with 4-lane highway markings,
 * subtle tire-track gloss variation, and fine aggregate grain.
 */
export function createWetAsphaltTextures(): AsphaltTextureSet {
  const width = 1024;
  const height = 1024;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Base dark wet asphalt
  cCtx.fillStyle = '#111317';
  cCtx.fillRect(0, 0, width, height);

  // Base roughness: wet asphalt is moderately glossy (~0.32 -> ~82/255)
  rCtx.fillStyle = 'rgb(88, 88, 88)';
  rCtx.fillRect(0, 0, width, height);

  bCtx.fillStyle = 'rgb(128, 128, 128)';
  bCtx.fillRect(0, 0, width, height);

  // Subtle glossy tire tracks across the 4 lanes
  const laneU = [0.165, 0.388, 0.612, 0.835];
  for (const u of laneU) {
    const cx = u * width;
    for (const trackOffset of [-34, 34]) {
      const grad = rCtx.createLinearGradient(cx + trackOffset - 28, 0, cx + trackOffset + 28, 0);
      grad.addColorStop(0, 'rgba(52, 52, 52, 0)');
      grad.addColorStop(0.5, 'rgba(42, 42, 42, 0.72)');
      grad.addColorStop(1, 'rgba(52, 52, 52, 0)');
      rCtx.fillStyle = grad;
      rCtx.fillRect(cx + trackOffset - 28, 0, 56, height);

      cCtx.fillStyle = 'rgba(6, 7, 10, 0.25)';
      cCtx.fillRect(cx + trackOffset - 18, 0, 36, height);
    }
  }

  // Wet puddle patches in roughness map for authentic night reflections
  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 60; i++) {
    const px = rand() * width;
    const py = rand() * height;
    const rx = 26 + rand() * 74;
    const ry = 40 + rand() * 110;
    const grad = rCtx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    grad.addColorStop(0, 'rgba(28, 28, 28, 0.55)');
    grad.addColorStop(1, 'rgba(88, 88, 88, 0)');
    rCtx.save();
    rCtx.translate(px, py);
    rCtx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  }

  // Fine asphalt mineral grain
  for (let i = 0; i < 18000; i++) {
    const gx = Math.floor(rand() * width);
    const gy = Math.floor(rand() * height);
    const v = Math.floor(14 + rand() * 24);
    cCtx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 3})`;
    cCtx.fillRect(gx, gy, 2, 2);

    const bv = Math.floor(108 + rand() * 44);
    bCtx.fillStyle = `rgb(${bv}, ${bv}, ${bv})`;
    bCtx.fillRect(gx, gy, 2, 2);
  }

  // Road expansion joint seams across the bridge deck
  cCtx.fillStyle = 'rgba(4, 5, 7, 0.72)';
  cCtx.fillRect(0, 0, width, 4);
  bCtx.fillStyle = 'rgb(60, 60, 60)';
  bCtx.fillRect(0, 0, width, 4);

  // Outer shoulder solid lines (warm amber-white left, crisp white right)
  const leftEdgeX = Math.round(width * 0.052);
  const rightEdgeX = Math.round(width * 0.948);

  cCtx.fillStyle = 'rgba(255, 196, 86, 0.78)';
  cCtx.fillRect(leftEdgeX - 4, 0, 8, height);

  cCtx.fillStyle = 'rgba(232, 236, 244, 0.78)';
  cCtx.fillRect(rightEdgeX - 4, 0, 8, height);

  // Center double dashed/solid subtle amber-white divider + lane dashes
  const dividerUs = [0.276, 0.5, 0.724];
  const dashCount = 4;
  const dashStep = height / dashCount;
  const dashLen = dashStep * 0.42;

  for (let d = 0; d < dividerUs.length; d++) {
    const x = Math.round(width * dividerUs[d]!);
    const isCenter = d === 1;
    cCtx.fillStyle = isCenter ? 'rgba(255, 198, 96, 0.72)' : 'rgba(222, 228, 238, 0.58)';
    for (let k = 0; k < dashCount; k++) {
      const y = k * dashStep + dashStep * 0.25;
      if (isCenter) {
        cCtx.fillRect(x - 6, y, 4, dashLen);
        cCtx.fillRect(x + 2, y, 4, dashLen);
      } else {
        cCtx.fillRect(x - 3, y, 6, dashLen);
      }
      // Paint stripes are slightly rougher than wet asphalt
      rCtx.fillStyle = 'rgb(140, 140, 140)';
      rCtx.fillRect(x - 4, y, 8, dashLen);
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    return tex;
  };

  return {
    map: configure(colorCanvas, true),
    roughnessMap: configure(roughCanvas, false),
    bumpMap: configure(bumpCanvas, false),
  };
}

/**
 * Generates a warm sodium-amber (#ffb938) elliptical wet-asphalt light pool decal texture.
 */
export function createLightPoolTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 224, 150, 0.92)');
  grad.addColorStop(0.22, 'rgba(255, 185, 56, 0.55)');
  grad.addColorStop(0.55, 'rgba(255, 148, 30, 0.16)');
  grad.addColorStop(1.0, 'rgba(255, 130, 10, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp night-skyscraper window grid texture for distant skyline silhouettes.
 */
export function createSkylineWindowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#080a0e';
  ctx.fillRect(0, 0, w, h);

  let seed = 4242;
  const rand = (): number => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const cols = 16;
  const rows = 48;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 2; r < rows - 1; r++) {
    const floorLitProb = 0.08 + rand() * 0.24;
    for (let c = 1; c < cols - 1; c++) {
      if (rand() > floorLitProb) continue;
      const paletteRoll = rand();
      if (paletteRoll < 0.62) {
        ctx.fillStyle = `rgba(255, 196, 98, ${0.42 + rand() * 0.45})`;
      } else if (paletteRoll < 0.88) {
        ctx.fillStyle = `rgba(220, 232, 255, ${0.3 + rand() * 0.35})`;
      } else {
        ctx.fillStyle = `rgba(120, 195, 255, ${0.35 + rand() * 0.3})`;
      }
      ctx.fillRect(c * cw + 3, r * rh + 3, cw - 6, rh - 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a radial soft glow sprite texture for streetlamps and beacons.
 */
export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 245, 215, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 185, 56, 0.72)');
  grad.addColorStop(0.6, 'rgba(255, 140, 28, 0.16)');
  grad.addColorStop(1.0, 'rgba(255, 120, 10, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
