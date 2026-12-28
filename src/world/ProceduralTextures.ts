import * as THREE from 'three';

export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Generates dark semi-wet night-asphalt textures with realistic roughness variation
 * (glossy damp wheel tracks + subtle puddles vs rougher mineral aggregate) and crisp lane markings.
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

  // Cool dark charcoal wet asphalt base (no muddy brown cast)
  cCtx.fillStyle = '#0d1016';
  cCtx.fillRect(0, 0, width, height);

  // Mid-matte damp asphalt baseline roughness (~0.56 -> 142/255)
  rCtx.fillStyle = 'rgb(142, 142, 142)';
  rCtx.fillRect(0, 0, width, height);

  bCtx.fillStyle = 'rgb(128, 128, 128)';
  bCtx.fillRect(0, 0, width, height);

  // Glossy polished tire tracks across all 4 lanes (catches crisp streetlight & headlight specular streaks)
  const laneU = [0.165, 0.388, 0.612, 0.835];
  for (const u of laneU) {
    const cx = u * width;
    for (const trackOffset of [-34, 34]) {
      const grad = rCtx.createLinearGradient(cx + trackOffset - 32, 0, cx + trackOffset + 32, 0);
      grad.addColorStop(0, 'rgba(64, 64, 64, 0)');
      grad.addColorStop(0.5, 'rgba(34, 34, 34, 0.88)');
      grad.addColorStop(1, 'rgba(64, 64, 64, 0)');
      rCtx.fillStyle = grad;
      rCtx.fillRect(cx + trackOffset - 32, 0, 64, height);

      cCtx.fillStyle = 'rgba(5, 7, 11, 0.28)';
      cCtx.fillRect(cx + trackOffset - 20, 0, 40, height);
    }
  }

  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Organic wet damp patches with low roughness (0.14..0.28) for natural night-rain reflection break-up
  for (let i = 0; i < 85; i++) {
    const px = rand() * width;
    const py = rand() * height;
    const rx = 24 + rand() * 82;
    const ry = 55 + rand() * 140;
    const maxR = Math.max(rx, ry);
    const grad = rCtx.createRadialGradient(px, py, 2, px, py, maxR);
    grad.addColorStop(0, 'rgba(24, 24, 24, 0.72)');
    grad.addColorStop(0.6, 'rgba(48, 48, 48, 0.32)');
    grad.addColorStop(1, 'rgba(142, 142, 142, 0)');
    rCtx.save();
    rCtx.translate(px, py);
    rCtx.scale(rx / maxR, ry / maxR);
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.arc(0, 0, maxR, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();
  }

  // Fine asphalt mineral grain + micro-roughness speckle
  for (let i = 0; i < 20000; i++) {
    const gx = Math.floor(rand() * width);
    const gy = Math.floor(rand() * height);
    const v = Math.floor(11 + rand() * 20);
    cCtx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 5})`;
    cCtx.fillRect(gx, gy, 2, 2);

    const bv = Math.floor(104 + rand() * 48);
    bCtx.fillStyle = `rgb(${bv}, ${bv}, ${bv})`;
    bCtx.fillRect(gx, gy, 2, 2);

    if (i % 4 === 0) {
      const rv = Math.floor(100 + rand() * 90);
      rCtx.fillStyle = `rgba(${rv}, ${rv}, ${rv}, 0.25)`;
      rCtx.fillRect(gx, gy, 2, 2);
    }
  }

  // Subtle bridge deck transverse expansion seam
  cCtx.fillStyle = 'rgba(4, 6, 9, 0.65)';
  cCtx.fillRect(0, 0, width, 3);
  bCtx.fillStyle = 'rgb(64, 64, 64)';
  bCtx.fillRect(0, 0, width, 3);

  // Crisp solid white outer shoulder lines (matching photo-1 & photo-2)
  const leftEdgeX = Math.round(width * 0.05);
  const rightEdgeX = Math.round(width * 0.95);

  cCtx.fillStyle = 'rgba(232, 238, 248, 0.84)';
  cCtx.fillRect(leftEdgeX - 4, 0, 8, height);
  cCtx.fillRect(rightEdgeX - 4, 0, 8, height);

  // Crisp white dashed lane dividers
  const dividerUs = [0.276, 0.5, 0.724];
  const dashCount = 4;
  const dashStep = height / dashCount;
  const dashLen = dashStep * 0.38;

  for (let d = 0; d < dividerUs.length; d++) {
    const x = Math.round(width * dividerUs[d]!);
    cCtx.fillStyle = 'rgba(226, 232, 244, 0.76)';
    for (let k = 0; k < dashCount; k++) {
      const y = k * dashStep + dashStep * 0.28;
      cCtx.fillRect(x - 3.5, y, 7, dashLen);
      rCtx.fillStyle = 'rgb(165, 165, 165)';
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
 * Generates a delicate, neutral warm-white wet-asphalt specular sheen pool
 * (avoids heavy muddy yellow/brown wash while accentuating glossy dampness under lamps).
 */
export function createLightPoolTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 249, 236, 0.75)');
  grad.addColorStop(0.24, 'rgba(255, 232, 196, 0.34)');
  grad.addColorStop(0.55, 'rgba(225, 210, 192, 0.08)');
  grad.addColorStop(1.0, 'rgba(200, 195, 190, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a tight, crisp soft emissive halo for overhead LED/sodium luminaire heads.
 */
export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 253, 246, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 239, 206, 0.72)');
  grad.addColorStop(0.45, 'rgba(255, 215, 160, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 200, 130, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
