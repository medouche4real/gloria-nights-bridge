import type {
  AppScreen,
  GameMode,
  GameSettings,
  HeadlightMode,
  LanguageCode,
  LookPreset,
  RivalDriver,
  SteeringMode,
  TelemetrySnapshot,
  UpcomingCorner,
  WeatherPreset,
} from '../types';
import { PAINT_SWATCHES, VEHICLE_CONFIG } from '../vehicle/vehicleConfig';

const DIAL_ARC_MAX = 141.37; // 270° of r=30 circle

interface UiStrings {
  weave: string;
  drift: string;
  playOnline: string;
  solo: string;
  chooseLobby: string;
  changeCar: string;
  overtakeHint: string;
  startEngine: string;
  overtakeWord: string;
}

const I18N: Record<LanguageCode, UiStrings> = {
  en: {
    weave: 'Weave',
    drift: 'Drift',
    playOnline: 'Play online',
    solo: 'Solo',
    chooseLobby: 'Choose a lobby',
    changeCar: 'Change car',
    overtakeHint: 'Overtake closer and from both sides',
    startEngine: 'Start engine',
    overtakeWord: 'Overtake',
  },
  ar: {
    weave: 'مراوغة',
    drift: 'دريفت',
    playOnline: 'العب أونلاين',
    solo: 'فردي',
    chooseLobby: 'اختر غرفة',
    changeCar: 'تغيير السيارة',
    overtakeHint: 'تجاوز عن قرب ومن كلا الجانبين',
    startEngine: 'تشغيل المحرك',
    overtakeWord: 'تجاوز',
  },
  tr: {
    weave: 'Makas',
    drift: 'Drift',
    playOnline: 'Çevrimiçi oyna',
    solo: 'Tekli',
    chooseLobby: 'Lobi seç',
    changeCar: 'Araba değiştir',
    overtakeHint: 'Daha yakından ve her iki taraftan solla',
    startEngine: 'Motoru çalıştır',
    overtakeWord: 'Sollama',
  },
};

export interface HudCallbacks {
  onEnterDriving: (lobbyName: string | null) => void;
  onReturnToIntro: () => void;
  onToggleIgnition: () => void;
  onCycleCamera: () => void;
  onCycleHeadlights: () => void;
  onReset: () => void;
  onToggleFullscreen: () => void;
  onSettingsChange: (patch: Partial<GameSettings>) => void;
}

function formatRelativeDist(meters: number): string {
  const abs = Math.abs(meters);
  const sign = meters >= 0 ? '+' : '-';
  if (abs >= 1000) {
    return `${sign}${(abs / 1000).toFixed(1)} km`;
  }
  return `${sign}${Math.round(abs)} m`;
}

/**
 * Manages the live 3D Title Screen (#intro), minimalist gameplay HUD,
 * transparent top-left leaderboard, bottom-center tachometer/speedometer,
 * chat overlay, slatted touch controls, and native <dialog> settings drawer.
 */
export class HudController {
  private readonly callbacks: HudCallbacks;

  // Loading overlay
  private readonly loadBar: HTMLElement;
  private readonly loadText: HTMLElement;

  // Title screen elements
  private readonly tabWeave: HTMLButtonElement;
  private readonly tabDrift: HTMLButtonElement;
  private readonly btnPlayOnline: HTMLButtonElement;
  private readonly btnSolo: HTMLButtonElement;
  private readonly btnLobby: HTMLButtonElement;
  private readonly btnChangeCar: HTMLButtonElement;
  private readonly lobbyPicker: HTMLElement;

  // Gameplay HUD elements
  private readonly leaderboardList: HTMLElement;
  private readonly scoreNowEl: HTMLElement;
  private readonly overtakeHintEl: HTMLElement;
  private readonly nearMissPopEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly notesEl: HTMLElement;

  // Bottom-center tachometer & speed
  private readonly igniteBtn: HTMLButtonElement;
  private readonly igniteLabelEl: HTMLElement;
  private readonly dialEl: HTMLElement;
  private readonly dialArc: SVGCircleElement;
  private readonly gearEl: HTMLElement;
  private readonly speedValueEl: HTMLElement;

  // Chat overlay
  private readonly chatOverlay: HTMLElement;
  private readonly chatLines: HTMLElement;
  private readonly chatForm: HTMLFormElement;
  private readonly chatInput: HTMLInputElement;

  // Drawer
  private readonly openMenuBtn: HTMLButtonElement;
  private readonly drawer: HTMLDialogElement;
  private readonly drawerScroller: HTMLElement;
  private readonly drawerSheet: HTMLElement;
  private readonly drawerCloseBtn: HTMLButtonElement;
  private readonly drawerLightsBtn: HTMLButtonElement;
  private readonly nickInput: HTMLInputElement;

  // Touch steering containers
  private readonly steerArrowsEl: HTMLElement;
  private readonly steerWheelWrapEl: HTMLElement;
  private readonly steerSliderWrapEl: HTMLElement;

  // Form inputs
  private readonly toggleSportInput: HTMLInputElement;
  private readonly volumeSlider: HTMLInputElement;
  private readonly volumeValueEl: HTMLElement;
  private readonly toggleMirrorInput: HTMLInputElement;
  private readonly toggleForceTouchInput: HTMLInputElement;

  private currentLang: LanguageCode = 'en';
  private nickname = 'Heyyyy';
  private statusTimeout: number | null = null;
  private nearMissTimeout: number | null = null;
  private lastCornerKey = '';
  private lastGearText = 'P';
  private lastSpeedText = '0';
  private lastScoreText = '0';
  private leaderboardFrameCounter = 0;

  constructor(initialSettings: GameSettings, callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.currentLang = initialSettings.language;
    this.nickname = initialSettings.nickname;

    this.loadBar = document.getElementById('loadBar')!;
    this.loadText = document.getElementById('loadText')!;

    this.tabWeave = document.getElementById('tabWeave') as HTMLButtonElement;
    this.tabDrift = document.getElementById('tabDrift') as HTMLButtonElement;
    this.btnPlayOnline = document.getElementById('btnPlayOnline') as HTMLButtonElement;
    this.btnSolo = document.getElementById('btnSolo') as HTMLButtonElement;
    this.btnLobby = document.getElementById('btnLobby') as HTMLButtonElement;
    this.btnChangeCar = document.getElementById('btnChangeCar') as HTMLButtonElement;
    this.lobbyPicker = document.getElementById('lobbyPicker')!;

    this.leaderboardList = document.getElementById('leaderboardList')!;
    this.scoreNowEl = document.getElementById('scoreNow')!;
    this.overtakeHintEl = document.getElementById('overtakeHint')!;
    this.nearMissPopEl = document.getElementById('nearMissPop')!;
    this.statusEl = document.getElementById('status')!;
    this.notesEl = document.getElementById('notes')!;

    this.igniteBtn = document.getElementById('ignite') as HTMLButtonElement;
    this.igniteLabelEl = document.getElementById('igniteLabel')!;
    this.dialEl = document.getElementById('dial')!;
    this.dialArc = document.getElementById('dialArc') as unknown as SVGCircleElement;
    this.gearEl = document.getElementById('gear')!;
    this.speedValueEl = document.getElementById('speedValue')!;

    this.chatOverlay = document.getElementById('chatOverlay')!;
    this.chatLines = document.getElementById('chatLines')!;
    this.chatForm = document.getElementById('chatForm') as HTMLFormElement;
    this.chatInput = document.getElementById('chatInput') as HTMLInputElement;

    this.openMenuBtn = document.getElementById('openMenu') as HTMLButtonElement;
    this.drawer = document.getElementById('menuDrawer') as HTMLDialogElement;
    this.drawerScroller = this.drawer.querySelector('.Drawer-scroller')!;
    this.drawerSheet = this.drawer.querySelector('.Drawer-sheet')!;
    this.drawerCloseBtn = document.getElementById('drawerClose') as HTMLButtonElement;
    this.drawerLightsBtn = document.getElementById('drawerLightsBtn') as HTMLButtonElement;
    this.nickInput = document.getElementById('nickInput') as HTMLInputElement;

    this.steerArrowsEl = document.getElementById('steerArrows')!;
    this.steerWheelWrapEl = document.getElementById('steerWheelWrap')!;
    this.steerSliderWrapEl = document.getElementById('steerSliderWrap')!;

    this.toggleSportInput = document.getElementById('toggleSport') as HTMLInputElement;
    this.volumeSlider = document.getElementById('volumeSlider') as HTMLInputElement;
    this.volumeValueEl = document.getElementById('volumeValue')!;
    this.toggleMirrorInput = document.getElementById('toggleMirror') as HTMLInputElement;
    this.toggleForceTouchInput = document.getElementById('toggleForceTouch') as HTMLInputElement;

    const plateMake = document.getElementById('plateMake');
    const plateModel = document.getElementById('plateModel');
    const plateSpec = document.getElementById('plateSpec');
    if (plateMake) plateMake.textContent = VEHICLE_CONFIG.make;
    if (plateModel) plateModel.textContent = VEHICLE_CONFIG.model;
    if (plateSpec) plateSpec.textContent = VEHICLE_CONFIG.specLine;

    this.bindIntroControls();
    this.bindGameplayControls();
    this.setupDrawer();
    this.setupSettingsControls(initialSettings);
    this.applySettings(initialSettings);
  }

  private bindIntroControls(): void {
    // Language pills
    document.querySelectorAll<HTMLButtonElement>('.lang-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lang = btn.dataset['lang'] as LanguageCode;
        document.querySelectorAll('.lang-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onSettingsChange({ language: lang });
      });
    });

    // Mode tabs (Weave / Drift)
    const setMode = (mode: GameMode): void => {
      this.tabWeave.classList.toggle('active', mode === 'weave');
      this.tabWeave.setAttribute('aria-selected', String(mode === 'weave'));
      this.tabDrift.classList.toggle('active', mode === 'drift');
      this.tabDrift.setAttribute('aria-selected', String(mode === 'drift'));
      this.callbacks.onSettingsChange({ mode, sportMode: mode === 'drift' });
    };
    this.tabWeave.addEventListener('click', () => setMode('weave'));
    this.tabDrift.addEventListener('click', () => setMode('drift'));

    // Title action buttons
    this.btnPlayOnline.addEventListener('click', () => {
      this.lobbyPicker.hidden = true;
      this.callbacks.onEnterDriving('Midnight Bay Bridge #1');
    });

    this.btnSolo.addEventListener('click', () => {
      this.lobbyPicker.hidden = true;
      this.callbacks.onEnterDriving(null);
    });

    this.btnLobby.addEventListener('click', () => {
      this.lobbyPicker.hidden = !this.lobbyPicker.hidden;
    });

    document.getElementById('closeLobbyPicker')?.addEventListener('click', () => {
      this.lobbyPicker.hidden = true;
    });

    this.lobbyPicker.querySelectorAll<HTMLButtonElement>('.lobby-row').forEach((row) => {
      row.addEventListener('click', () => {
        const lobby = row.dataset['lobby'] ?? 'Midnight Bay Bridge #1';
        this.lobbyPicker.hidden = true;
        this.callbacks.onEnterDriving(lobby);
      });
    });

    this.btnChangeCar.addEventListener('click', () => {
      void this.openDrawer();
    });

    // Title top-right 5 outline icons
    document.getElementById('introCamBtn')?.addEventListener('click', () => this.callbacks.onCycleCamera());
    document.getElementById('introResetBtn')?.addEventListener('click', () => this.callbacks.onReset());
    document.getElementById('introBattlesBtn')?.addEventListener('click', () => {
      this.callbacks.onEnterDriving('Battles Arena');
    });
    document.getElementById('introFriendsBtn')?.addEventListener('click', () => {
      this.lobbyPicker.hidden = !this.lobbyPicker.hidden;
    });
    document.getElementById('introSettingsBtn')?.addEventListener('click', () => {
      void this.openDrawer();
    });
  }

  private bindGameplayControls(): void {
    this.igniteBtn.addEventListener('click', () => this.callbacks.onToggleIgnition());
    document.getElementById('viewButton')?.addEventListener('click', () => this.callbacks.onCycleCamera());
    document.getElementById('resetButton')?.addEventListener('click', () => this.callbacks.onReset());

    document.getElementById('chatButton')?.addEventListener('click', () => this.toggleChat());
    this.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.chatInput.value.trim();
      if (text) {
        this.appendChatLine(this.nickname, text);
        this.chatInput.value = '';
      }
      this.chatInput.blur();
    });

    // Quick controls inside drawer
    document.getElementById('drawerEngineBtn')?.addEventListener('click', () => this.callbacks.onToggleIgnition());
    this.drawerLightsBtn.addEventListener('click', () => this.callbacks.onCycleHeadlights());
    document.getElementById('drawerFullscreenBtn')?.addEventListener('click', () => this.callbacks.onToggleFullscreen());
    document.getElementById('drawerReturnTitleBtn')?.addEventListener('click', () => {
      this.closeDrawer();
      this.callbacks.onReturnToIntro();
    });
  }

  public toggleChat(): void {
    this.chatOverlay.hidden = !this.chatOverlay.hidden;
    if (!this.chatOverlay.hidden) {
      this.chatInput.focus();
    }
  }

  public isChatFocused(): boolean {
    return document.activeElement === this.chatInput || document.activeElement === this.nickInput;
  }

  private appendChatLine(author: string, text: string): void {
    const line = document.createElement('div');
    line.className = 'chat-line';
    const strong = document.createElement('strong');
    strong.textContent = `${author}:`;
    line.appendChild(strong);
    line.appendChild(document.createTextNode(text));
    this.chatLines.appendChild(line);
    while (this.chatLines.children.length > 6) {
      this.chatLines.firstChild?.remove();
    }
    this.chatLines.scrollTop = this.chatLines.scrollHeight;
  }

  /**
   * Native <dialog> + scroll-snap drawer following Modern Web Guidance.
   */
  private setupDrawer(): void {
    const visibleThreshold = 1 / Math.max(320, window.innerWidth);

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry || !this.drawer.open) return;
        if (entry.intersectionRatio < visibleThreshold) {
          this.drawer.close();
          this.openMenuBtn.setAttribute('aria-expanded', 'false');
        } else if (entry.intersectionRatio >= 0.98) {
          this.openMenuBtn.setAttribute('aria-expanded', 'true');
        }
      },
      { root: this.drawer, threshold: [visibleThreshold, 1] },
    );
    observer.observe(this.drawerSheet);

    if (typeof CSS === 'undefined' || !CSS.supports('animation-timeline: scroll()')) {
      this.drawerScroller.addEventListener('scroll', () => {
        const maxScroll = Math.max(1, this.drawerSheet.offsetWidth);
        const ratio = Math.max(0, Math.min(1, this.drawerScroller.scrollLeft / maxScroll));
        this.drawer.style.setProperty('--drawer-backdrop', ratio.toFixed(3));
      });
    }

    this.openMenuBtn.addEventListener('click', () => {
      void this.openDrawer();
    });
    this.drawerCloseBtn.addEventListener('click', () => this.closeDrawer());

    this.drawer.addEventListener('click', (e) => {
      if (e.target instanceof Node && !this.drawerSheet.contains(e.target)) {
        this.closeDrawer();
      }
    });

    this.drawer.addEventListener('cancel', (e) => {
      if (e.cancelable) {
        e.preventDefault();
        this.closeDrawer();
      }
    });
  }

  public isMenuOpen(): boolean {
    return this.drawer.open || this.isChatFocused();
  }

  public async openDrawer(): Promise<void> {
    if (this.drawer.open) return;
    this.drawer.showModal();

    if (typeof CSS === 'undefined' || !CSS.supports('scroll-initial-target', 'nearest')) {
      this.drawerScroller.scrollTo({ left: 0, behavior: 'instant' });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }

    this.drawerScroller.scrollTo({ left: this.drawerScroller.scrollWidth, behavior: 'auto' });
  }

  public closeDrawer(): void {
    if (!this.drawer.open) return;
    this.drawerScroller.scrollTo({ left: 0, behavior: 'auto' });
  }

  public toggleDrawer(): void {
    if (this.drawer.open) {
      this.closeDrawer();
    } else {
      void this.openDrawer();
    }
  }

  private setupSettingsControls(initial: GameSettings): void {
    this.nickInput.value = initial.nickname;
    this.nickInput.addEventListener('input', () => {
      const val = this.nickInput.value.trim() || 'You';
      this.callbacks.onSettingsChange({ nickname: val });
    });

    const swatchContainer = document.getElementById('paintSwatches');
    if (swatchContainer) {
      for (const swatch of PAINT_SWATCHES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `swatch-btn${swatch.id === initial.paintId ? ' active' : ''}`;
        btn.style.background = swatch.color;
        btn.title = swatch.name;
        btn.setAttribute('aria-label', swatch.name);
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(swatch.id === initial.paintId));

        btn.addEventListener('click', () => {
          swatchContainer.querySelectorAll<HTMLButtonElement>('.swatch-btn').forEach((b) => {
            b.classList.remove('active');
            b.setAttribute('aria-checked', 'false');
          });
          btn.classList.add('active');
          btn.setAttribute('aria-checked', 'true');
          this.callbacks.onSettingsChange({ paintId: swatch.id });
        });
        swatchContainer.appendChild(btn);
      }
    }

    this.toggleSportInput.checked = initial.sportMode;
    this.toggleSportInput.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ sportMode: this.toggleSportInput.checked });
    });

    const initialVolPct = Math.round(initial.volume * 100);
    this.volumeSlider.value = String(initialVolPct);
    this.volumeValueEl.textContent = `${initialVolPct}%`;
    this.volumeSlider.style.setProperty('--progress', `${initialVolPct}%`);

    this.volumeSlider.addEventListener('input', () => {
      const pct = Number(this.volumeSlider.value);
      this.volumeValueEl.textContent = `${pct}%`;
      this.volumeSlider.style.setProperty('--progress', `${pct}%`);
      this.callbacks.onSettingsChange({ volume: pct / 100 });
    });

    const lookGroup = document.getElementById('lookGroup');
    lookGroup?.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const look = btn.dataset['look'] as LookPreset;
        lookGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onSettingsChange({ look });
      });
    });

    const weatherGroup = document.getElementById('weatherGroup');
    weatherGroup?.querySelectorAll<HTMLButtonElement>('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const weather = btn.dataset['weather'] as WeatherPreset;
        weatherGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onSettingsChange({ weather });
      });
    });

    const steerGroup = document.getElementById('steerModeGroup');
    steerGroup?.querySelectorAll<HTMLButtonElement>('[data-steer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const steeringMode = btn.dataset['steer'] as SteeringMode;
        steerGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.callbacks.onSettingsChange({ steeringMode });
      });
    });

    this.toggleMirrorInput.checked = initial.mirrorTouch;
    this.toggleMirrorInput.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ mirrorTouch: this.toggleMirrorInput.checked });
    });

    this.toggleForceTouchInput.checked = initial.forceTouch;
    this.toggleForceTouchInput.addEventListener('change', () => {
      this.callbacks.onSettingsChange({ forceTouch: this.toggleForceTouchInput.checked });
    });
  }

  public setScreen(screen: AppScreen): void {
    document.body.classList.toggle('screen-intro', screen === 'intro');
    document.body.classList.toggle('screen-driving', screen === 'driving');
    if (screen === 'intro') {
      this.chatOverlay.hidden = true;
    }
  }

  public applySettings(settings: GameSettings): void {
    this.currentLang = settings.language;
    this.nickname = settings.nickname;

    document.documentElement.lang = this.currentLang;
    document.documentElement.dir = this.currentLang === 'ar' ? 'rtl' : 'ltr';

    const tr = I18N[this.currentLang];
    this.tabWeave.textContent = tr.weave;
    this.tabDrift.textContent = tr.drift;
    this.btnPlayOnline.textContent = tr.playOnline;
    this.btnSolo.textContent = tr.solo;
    this.btnLobby.textContent = tr.chooseLobby;
    this.btnChangeCar.textContent = tr.changeCar;
    this.overtakeHintEl.textContent = tr.overtakeHint;
    this.igniteLabelEl.textContent = tr.startEngine;

    this.steerArrowsEl.hidden = settings.steeringMode !== 'arrows';
    this.steerWheelWrapEl.hidden = settings.steeringMode !== 'wheel';
    this.steerSliderWrapEl.hidden = settings.steeringMode !== 'slider';
    document.body.classList.toggle('mirror-touch', settings.mirrorTouch);
    document.body.classList.toggle('force-touch', settings.forceTouch);
    this.toggleSportInput.checked = settings.sportMode;
  }

  public updateHeadlightLabel(mode: HeadlightMode): void {
    this.drawerLightsBtn.textContent = `Lights: ${mode.toUpperCase()} (L)`;
  }

  public setLoadingProgress(percent: number, message: string): void {
    this.loadBar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
    this.loadText.textContent = message;
  }

  public finishLoading(): void {
    this.setLoadingProgress(100, 'Ready');
    window.setTimeout(() => {
      document.body.classList.remove('loading');
    }, 220);
  }

  public showFatalError(message: string): void {
    this.loadBar.style.width = '0%';
    this.loadText.textContent = message;
  }

  public showToast(message: string): void {
    this.statusEl.textContent = message;
    this.statusEl.classList.add('visible');
    if (this.statusTimeout !== null) {
      window.clearTimeout(this.statusTimeout);
    }
    this.statusTimeout = window.setTimeout(() => {
      this.statusEl.classList.remove('visible');
    }, 2600);
  }

  public showNearMiss(points: number, combo: number): void {
    const word = I18N[this.currentLang].overtakeWord;
    this.nearMissPopEl.textContent = `${word} +${points.toLocaleString()}${combo > 1 ? ` ×${combo}` : ''}`;
    this.nearMissPopEl.classList.add('visible');
    if (this.nearMissTimeout !== null) {
      window.clearTimeout(this.nearMissTimeout);
    }
    this.nearMissTimeout = window.setTimeout(() => {
      this.nearMissPopEl.classList.remove('visible');
    }, 1500);
  }

  private renderPaceNote(corner: UpcomingCorner | null): void {
    if (!corner) {
      if (this.lastCornerKey !== '') {
        this.lastCornerKey = '';
        this.notesEl.innerHTML = '';
      }
      return;
    }

    const roundedDist = Math.ceil(corner.distance / 10) * 10;
    const key = `${corner.severity}-${corner.direction}-${roundedDist}`;
    if (key === this.lastCornerKey) return;
    this.lastCornerKey = key;

    const arrow = corner.direction === 'left' ? '↰' : '↱';
    const title = `${corner.severity.toUpperCase()} ${corner.direction.toUpperCase()}`;
    const distLabel = roundedDist > 0 ? `${roundedDist}m` : 'NOW';

    this.notesEl.innerHTML = `
      <div class="pace-banner ${corner.severity}">
        <span class="pace-chevron" aria-hidden="true">${arrow}</span>
        <span class="pace-label">${title}</span>
        <span class="pace-dist">${distLabel}</span>
      </div>
    `;
  }

  private renderLeaderboard(rivals: readonly RivalDriver[], playerScore: number): void {
    let html = '';
    for (const r of rivals) {
      const distText = r.paused ? 'paused' : formatRelativeDist(r.relativeMeters);
      const filled = r.color === '#ef4444' || r.color === '#eab308';
      html += `
        <li class="lb-row">
          <span class="lb-dot${filled ? ' filled' : ''}" style="color:${r.color}"></span>
          <span class="lb-name">${r.name}</span>
          <span class="lb-dist">${distText}</span>
          <span class="lb-score">${r.score.toLocaleString()}</span>
          <span class="lb-link" aria-hidden="true">↗</span>
        </li>
      `;
    }
    html += `
      <li class="lb-row me">
        <span class="lb-dot" style="color:#ffffff"></span>
        <span class="lb-name">${this.nickname}</span>
        <span class="lb-dist"></span>
        <span class="lb-score">${playerScore.toLocaleString()}</span>
        <span class="lb-link"></span>
      </li>
    `;
    this.leaderboardList.innerHTML = html;
  }

  public updateTelemetry(t: TelemetrySnapshot): void {
    const rpmFrac = Math.max(0, Math.min(1, t.rpm / t.maxRpm));
    const arcLen = rpmFrac * DIAL_ARC_MAX;
    this.dialArc.setAttribute('stroke-dasharray', `${arcLen.toFixed(2)} 188.5`);
    this.dialEl.setAttribute('aria-valuenow', String(Math.round(t.rpm)));

    this.dialEl.classList.toggle('parked', t.gear === 'P');
    this.dialEl.classList.toggle('redline', t.rpm >= t.redlineRpm);
    this.dialEl.classList.toggle('shift-pulse', t.engineRunning && t.rpm >= 6400);

    // Format automatic drive gears as D1..D7 (matching live screenshots!), P, R, N
    const gearLabel = typeof t.gear === 'number' ? `D${t.gear}` : t.gear;
    if (gearLabel !== this.lastGearText) {
      this.lastGearText = gearLabel;
      this.gearEl.textContent = gearLabel;
    }

    const speedStr = String(Math.round(t.speedKmh));
    if (speedStr !== this.lastSpeedText) {
      this.lastSpeedText = speedStr;
      this.speedValueEl.textContent = speedStr;
    }

    this.igniteBtn.hidden = t.engineRunning || t.engineStarting;

    const scoreStr = t.scoreNow.toLocaleString();
    if (scoreStr !== this.lastScoreText) {
      this.lastScoreText = scoreStr;
      this.scoreNowEl.textContent = scoreStr;
    }

    this.renderPaceNote(t.upcomingCorner);

    // Refresh transparent top-left leaderboard ~4x/sec to keep DOM work minimal
    this.leaderboardFrameCounter += 1;
    if (this.leaderboardFrameCounter >= 15) {
      this.leaderboardFrameCounter = 0;
      this.renderLeaderboard(t.rivals, t.scoreNow);
    }
  }
}
