import type { PaintSwatch } from '../types';

export interface VehicleConfig {
  /**
   * Drop-in custom .glb model path (e.g. '/models/g63.glb').
   * When set to a non-null URL, PlayerVehicle loads this GLB via GLTFLoader
   * and swaps out the procedural G63 body mesh automatically.
   */
  customModelUrl: string | null;
  modelScale: number;
  modelYOffset: number;
  modelYawOffset: number;
  make: string;
  model: string;
  specLine: string;
  halfWidth: number;
  halfLength: number;
  wheelRadius: number;
}

export const VEHICLE_CONFIG: VehicleConfig = {
  customModelUrl: null,
  modelScale: 1,
  modelYOffset: 0,
  modelYawOffset: 0,
  make: 'Mercedes-AMG',
  model: 'G63',
  specLine: 'V8, 585 hp, all-wheel drive',
  halfWidth: 1.04,
  halfLength: 2.38,
  wheelRadius: 0.41,
};

export const PAINT_SWATCHES: readonly PaintSwatch[] = [
  {
    id: 'matte-obsidian',
    name: 'Obsidian Black',
    color: '#0e1015',
    roughness: 0.18,
    metalness: 0.58,
    clearcoat: 0.92,
  },
  {
    id: 'graphite-metallic',
    name: 'Graphite Magno',
    color: '#2d323b',
    roughness: 0.26,
    metalness: 0.72,
    clearcoat: 0.75,
  },
  {
    id: 'night-bronze',
    name: 'Night Bronze',
    color: '#3a2b20',
    roughness: 0.3,
    metalness: 0.68,
    clearcoat: 0.65,
  },
  {
    id: 'alpine-silver',
    name: 'Iridium Silver',
    color: '#aeb6c2',
    roughness: 0.2,
    metalness: 0.85,
    clearcoat: 0.9,
  },
  {
    id: 'emerald-night',
    name: 'Emerald Green',
    color: '#102921',
    roughness: 0.24,
    metalness: 0.64,
    clearcoat: 0.85,
  },
  {
    id: 'crimson-amg',
    name: 'Hyacinth Red',
    color: '#5a1319',
    roughness: 0.22,
    metalness: 0.62,
    clearcoat: 0.9,
  },
];
