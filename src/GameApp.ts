import * as THREE from 'three';
import type { AppScreen, GameSettings, HeadlightMode } from './types';
import { EngineAudio } from './audio/EngineAudio';
import { CameraController } from './camera/CameraController';
import { InputManager } from './input/InputManager';
import { CarPhysics, MAX_RPM, REDLINE_RPM } from './physics/CarPhysics';
import { HudController } from './ui/HudController';
import { PlayerVehicle } from './vehicle/PlayerVehicle';
import { PAINT_SWATCHES } from './vehicle/vehicleConfig';
import { NightBridgeWorld } from './world/NightBridgeWorld';
import { RivalSimulation } from './world/RivalSimulation';
import { RoadSpline } from './world/RoadSpline';
import { TrafficManager } from './world/TrafficManager';

const HEADLIGHT_CYCLE: readonly HeadlightMode[] = ['low', 'high', 'off'];

/**
 * Top-level game orchestrator tying together the live 3D Title Screen (#intro),
 * endless midnight-blue bay bridge, G63 vehicle, AI traffic with collision ghosting,
 * simulated rival leaderboard, AWD physics, V8 Web Audio synth, and minimalist HUD.
 */
export class GameApp {
  private readonly canvas: HTMLCanvasElement;
  private readonly hud: HudController;
  private readonly audio: EngineAudio;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private world: NightBridgeWorld | null = null;
  private vehicle: PlayerVehicle | null = null;
  private traffic: TrafficManager | null = null;
  private rivals: RivalSimulation | null = null;
  private physics: CarPhysics | null = null;
  private cameraCtrl: CameraController | null = null;
  private input: InputManager | null = null;

  private screen: AppScreen = 'intro';
  private settings: GameSettings = {
    paintId: PAINT_SWATCHES[0]!.id,
    sportMode: false,
    look: 'gloria',
    weather: 'clear',
    volume: 0.65,
    steeringMode: 'arrows',
    mirrorTouch: false,
    forceTouch: false,
    language: 'en',
    mode: 'weave',
    nickname: 'Heyyyy',
  };

  private headlights: HeadlightMode = 'low';
  private lastFrameMs = 0;
  private rafId = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.audio = new EngineAudio();
    this.audio.setVolume(this.settings.volume);

    this.hud = new HudController(this.settings, {
      onEnterDriving: (lobbyName) => this.enterDriving(lobbyName),
      onReturnToIntro: () => this.returnToIntro(),
      onToggleIgnition: () => this.physics?.toggleIgnition(),
      onCycleCamera: () => this.cycleCamera(),
      onCycleHeadlights: () => this.cycleHeadlights(),
      onReset: () => this.resetVehicle(),
      onToggleFullscreen: () => void this.toggleFullscreen(),
      onSettingsChange: (patch) => this.applySettingsPatch(patch),
    });

    this.init();
  }

  private init(): void {
    this.hud.setLoadingProgress(18, 'Requesting graphics context…');

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      this.hud.showFatalError(
        'The browser did not give the game a graphics card. Turn on hardware acceleration in its settings and restart the browser.',
      );
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;

    this.hud.setLoadingProgress(42, 'Constructing midnight bay bridge…');
    const road = new RoadSpline();
    const world = new NightBridgeWorld(scene, renderer, road);
    this.world = world;

    this.hud.setLoadingProgress(68, 'Preparing Mercedes-AMG G63…');
    const vehicle = new PlayerVehicle();
    scene.add(vehicle.root);
    this.vehicle = vehicle;

    const traffic = new TrafficManager(scene, road);
    this.traffic = traffic;

    this.hud.setLoadingProgress(86, 'Calibrating AWD physics & V8 audio…');
    const cameraCtrl = new CameraController(this.canvas);
    this.cameraCtrl = cameraCtrl;

    const physics = new CarPhysics(road, this.audio, {
      onStatusToast: (msg) => this.hud.showToast(msg),
      onNearMiss: (points, combo) => this.hud.showNearMiss(points, combo),
      onImpact: (severity) => this.cameraCtrl?.addShake(severity),
      onGhostTrafficCar: (car) => this.traffic?.triggerGhosting(car, 1.65),
    });
    this.physics = physics;

    this.rivals = new RivalSimulation(physics.s);

    vehicle.root.position.copy(physics.worldPos);
    vehicle.root.rotation.set(0, physics.worldHeading, 0);
    cameraCtrl.setScreen('intro');
    cameraCtrl.snapTo(physics);

    this.input = new InputManager(
      {
        onToggleIgnition: () => {
          if (this.screen === 'intro') {
            this.enterDriving(null);
          } else {
            this.physics?.toggleIgnition();
          }
        },
        onCycleCamera: () => this.cycleCamera(),
        onCycleHeadlights: () => this.cycleHeadlights(),
        onReset: () => this.resetVehicle(),
        onToggleFullscreen: () => void this.toggleFullscreen(),
        onToggleMenu: () => this.hud.toggleDrawer(),
        onToggleSport: () => this.applySettingsPatch({ sportMode: !this.settings.sportMode }),
      },
      () => this.hud.isMenuOpen(),
    );

    // Allow Enter key during driving to open chat cleanly
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.screen === 'driving' && !this.hud.isMenuOpen()) {
        e.preventDefault();
        this.hud.toggleChat();
      }
    });

    window.addEventListener('resize', this.handleResize);

    this.applySettingsPatch(this.settings, true);
    this.hud.setScreen('intro');
    this.hud.updateHeadlightLabel(this.headlights);
    this.hud.finishLoading();

    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private enterDriving(lobbyName: string | null): void {
    this.screen = 'driving';
    this.hud.setScreen('driving');
    this.cameraCtrl?.setScreen('driving');
    if (this.physics && !this.physics.engineRunning && !this.physics.engineStarting) {
      this.physics.startEngine();
    }
    if (lobbyName) {
      this.hud.showToast(`Joined ${lobbyName}`);
    } else {
      this.hud.showToast('Solo Night Drive');
    }
  }

  private returnToIntro(): void {
    this.screen = 'intro';
    this.hud.setScreen('intro');
    this.cameraCtrl?.setScreen('intro');
    if (this.physics) {
      this.physics.engineRunning = false;
      this.physics.engineStarting = false;
      this.physics.resetToCenter(false);
    }
  }

  private readonly handleResize = (): void => {
    if (!this.renderer || !this.cameraCtrl) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cameraCtrl.resize(w, h);
  };

  private cycleCamera(): void {
    if (!this.cameraCtrl) return;
    const next = this.cameraCtrl.cycleMode();
    const label = next.charAt(0).toUpperCase() + next.slice(1);
    this.hud.showToast(`Camera · ${label}${next === 'orbit' ? ' (drag to orbit)' : ''}`);
  }

  private cycleHeadlights(): void {
    const idx = HEADLIGHT_CYCLE.indexOf(this.headlights);
    this.headlights = HEADLIGHT_CYCLE[(idx + 1) % HEADLIGHT_CYCLE.length]!;
    this.vehicle?.setHeadlights(this.headlights);
    this.hud.updateHeadlightLabel(this.headlights);
    this.hud.showToast(`Headlights · ${this.headlights.toUpperCase()}`);
  }

  private resetVehicle(): void {
    if (!this.physics || !this.traffic) return;
    this.physics.resetToCenter(false);
    this.traffic.reset(this.physics.s);
    this.cameraCtrl?.snapTo(this.physics);
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      this.hud.showToast('Fullscreen unavailable in this browser');
    }
  }

  private applySettingsPatch(patch: Partial<GameSettings>, silent = false): void {
    const prevSport = this.settings.sportMode;
    this.settings = { ...this.settings, ...patch };

    if (patch.paintId) {
      const swatch = PAINT_SWATCHES.find((s) => s.id === patch.paintId);
      if (swatch) {
        this.vehicle?.setPaint(swatch);
      }
    }

    if (patch.sportMode !== undefined) {
      this.physics?.setSportMode(patch.sportMode);
      if (!silent && patch.sportMode !== prevSport) {
        this.hud.showToast(patch.sportMode ? 'Sport Mode engaged' : 'Comfort Mode');
      }
    }

    if (patch.look) {
      this.world?.setLook(patch.look);
    }

    if (patch.weather) {
      this.world?.setWeather(patch.weather);
    }

    if (patch.volume !== undefined) {
      this.audio.setVolume(patch.volume);
    }

    if (patch.steeringMode) {
      this.input?.setSteeringMode(patch.steeringMode);
    }

    this.hud.applySettings(this.settings);
  }

  private readonly tick = (nowMs: number): void => {
    this.rafId = window.requestAnimationFrame(this.tick);
    if (
      !this.renderer ||
      !this.scene ||
      !this.physics ||
      !this.vehicle ||
      !this.world ||
      !this.traffic ||
      !this.rivals ||
      !this.cameraCtrl ||
      !this.input
    ) {
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const controls =
      this.screen === 'driving'
        ? this.input.sample(dt)
        : { throttle: 0, brake: 0, steer: 0, handbrake: false };

    this.traffic.update(dt, this.physics.s);
    this.physics.update(dt, controls, this.traffic.getCars());

    const rivalList =
      this.screen === 'driving'
        ? this.rivals.update(dt, this.physics.s, (msg) => this.hud.showToast(msg))
        : this.rivals.getRivals();

    this.vehicle.root.position.copy(this.physics.worldPos);
    this.vehicle.root.rotation.set(0, this.physics.worldHeading, 0);
    this.vehicle.updateVisuals({
      dt,
      speedMps: this.physics.forwardSpeed,
      steerAngle: this.physics.steerAngle,
      lateralAccel: this.physics.lateralAccel,
      longitudinalAccel: this.physics.longitudinalAccel,
      braking: this.physics.braking,
      engineRunning: this.physics.engineRunning,
      rpm: this.physics.rpm,
    });

    this.world.update(this.physics.s, this.physics.worldPos, dt);
    this.cameraCtrl.update(dt, this.physics);
    this.renderer.render(this.scene, this.cameraCtrl.camera);

    this.hud.updateTelemetry({
      speedKmh: Math.abs(this.physics.forwardSpeed) * 3.6,
      rpm: this.physics.rpm,
      maxRpm: MAX_RPM,
      redlineRpm: REDLINE_RPM,
      gear: this.physics.gear,
      engineRunning: this.physics.engineRunning,
      engineStarting: this.physics.engineStarting,
      sportMode: this.physics.sportMode,
      headlights: this.headlights,
      cameraMode: this.cameraCtrl.mode,
      braking: this.physics.braking,
      drifting: this.physics.drifting,
      scoreNow: this.physics.scoreNow,
      scoreBest: this.physics.scoreBest,
      combo: this.physics.combo,
      comboTimer: this.physics.comboTimer,
      upcomingCorner: this.physics.upcomingCorner,
      rivals: rivalList,
    });
  };

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer?.dispose();
  }
}
