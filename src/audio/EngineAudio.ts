/**
 * Procedural Web Audio API V8 engine, turbo, tire drift screech,
 * impact thud, and near-miss aerodynamic whoosh synthesizer.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private oscBankA: OscillatorNode | null = null;
  private oscBankB: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private burbleLfo: OscillatorNode | null = null;
  private burbleGain: GainNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private volume = 0.65;
  private initialized = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.initialized && this.ctx) {
      this.setupGraph(this.ctx);
      this.initialized = true;
    }

    return this.ctx;
  }

  private setupGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.volume;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Cross-plane V8 dual-bank rumble + sub-bass + resonant exhaust lowpass
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = 'lowpass';
    exhaustFilter.frequency.value = 260;
    exhaustFilter.Q.value = 3.2;

    const waveshaper = ctx.createWaveShaper();
    waveshaper.curve = this.makeSoftClipCurve(24);
    waveshaper.oversample = '2x';

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.0001;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 52;

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.value = 78;
    oscB.detune.value = -14;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.value = 26;

    const bankAGain = ctx.createGain();
    bankAGain.gain.value = 0.42;
    const bankBGain = ctx.createGain();
    bankBGain.gain.value = 0.28;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;

    // LFO modulation for distinctive lumpy V8 idle burble
    const burbleLfo = ctx.createOscillator();
    burbleLfo.type = 'sine';
    burbleLfo.frequency.value = 11;
    const burbleGain = ctx.createGain();
    burbleGain.gain.value = 0.08;
    burbleLfo.connect(burbleGain);
    burbleGain.connect(engineGain.gain);

    oscA.connect(bankAGain);
    oscB.connect(bankBGain);
    oscSub.connect(subGain);
    bankAGain.connect(waveshaper);
    bankBGain.connect(waveshaper);
    subGain.connect(waveshaper);
    waveshaper.connect(exhaustFilter);
    exhaustFilter.connect(engineGain);
    engineGain.connect(master);

    oscA.start();
    oscB.start();
    oscSub.start();
    burbleLfo.start();

    // Twin-turbo spool whistle
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 1200;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0.0001;
    turboOsc.connect(turboGain);
    turboGain.connect(master);
    turboOsc.start();

    // Shared white noise buffer for tire screech & road wind rush
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const screechSource = ctx.createBufferSource();
    screechSource.buffer = noiseBuf;
    screechSource.loop = true;
    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1450;
    screechFilter.Q.value = 7.5;
    const screechGain = ctx.createGain();
    screechGain.gain.value = 0.0001;
    screechSource.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(master);
    screechSource.start();

    const windSource = ctx.createBufferSource();
    windSource.buffer = noiseBuf;
    windSource.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.9;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSource.start();

    this.engineGain = engineGain;
    this.oscBankA = oscA;
    this.oscBankB = oscB;
    this.oscSub = oscSub;
    this.burbleLfo = burbleLfo;
    this.burbleGain = burbleGain;
    this.exhaustFilter = exhaustFilter;
    this.turboOsc = turboOsc;
    this.turboGain = turboGain;
    this.screechFilter = screechFilter;
    this.screechGain = screechGain;
    this.windFilter = windFilter;
    this.windGain = windGain;
  }

  private makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.04);
    }
  }

  /** Plays realistic starter motor pulses followed by a deep V8 ignition bark. */
  public triggerStart(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // 3 quick starter motor cranks
    for (let i = 0; i < 3; i++) {
      const crankOsc = ctx.createOscillator();
      const crankGain = ctx.createGain();
      crankOsc.type = 'sawtooth';
      crankOsc.frequency.setValueAtTime(105 + i * 12, now + i * 0.13);
      crankOsc.frequency.exponentialRampToValueAtTime(145 + i * 16, now + i * 0.13 + 0.09);

      crankGain.gain.setValueAtTime(0.0001, now + i * 0.13);
      crankGain.gain.linearRampToValueAtTime(0.11, now + i * 0.13 + 0.025);
      crankGain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.13 + 0.11);

      const crankFilter = ctx.createBiquadFilter();
      crankFilter.type = 'bandpass';
      crankFilter.frequency.value = 340;
      crankFilter.Q.value = 2.0;

      crankOsc.connect(crankFilter);
      crankFilter.connect(crankGain);
      crankGain.connect(this.masterGain);

      crankOsc.start(now + i * 0.13);
      crankOsc.stop(now + i * 0.13 + 0.12);
    }

    // Ignition bark burst at t + 0.36s
    const barkOsc = ctx.createOscillator();
    const barkGain = ctx.createGain();
    const barkFilter = ctx.createBiquadFilter();
    barkOsc.type = 'sawtooth';
    barkOsc.frequency.setValueAtTime(118, now + 0.36);
    barkOsc.frequency.exponentialRampToValueAtTime(62, now + 0.85);
    barkFilter.type = 'lowpass';
    barkFilter.frequency.setValueAtTime(920, now + 0.36);
    barkFilter.frequency.exponentialRampToValueAtTime(240, now + 0.85);

    barkGain.gain.setValueAtTime(0.0001, now + 0.36);
    barkGain.gain.linearRampToValueAtTime(0.32, now + 0.42);
    barkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);

    barkOsc.connect(barkFilter);
    barkFilter.connect(barkGain);
    barkGain.connect(this.masterGain);

    barkOsc.start(now + 0.36);
    barkOsc.stop(now + 0.92);
  }

  public triggerShiftPop(sportMode: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const popOsc = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    popOsc.type = 'triangle';
    popOsc.frequency.setValueAtTime(sportMode ? 135 : 95, now);
    popOsc.frequency.exponentialRampToValueAtTime(38, now + 0.11);

    popGain.gain.setValueAtTime(sportMode ? 0.24 : 0.1, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    popOsc.connect(popGain);
    popGain.connect(this.masterGain);
    popOsc.start(now);
    popOsc.stop(now + 0.13);
  }

  public triggerImpact(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1, intensity));

    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(110, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + 0.22);

    thudGain.gain.setValueAtTime(0.38 * clamped, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.25);
  }

  public triggerNearMiss(combo: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pitch = Math.min(1100, 440 + combo * 55);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.18, now + 0.14);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public update(params: {
    engineRunning: boolean;
    rpm: number;
    throttle: number;
    speedKmh: number;
    slipIntensity: number;
    sportMode: boolean;
  }): void {
    if (!this.ctx || !this.initialized) return;

    const now = this.ctx.currentTime;
    const { engineRunning, rpm, throttle, speedKmh, slipIntensity, sportMode } = params;

    if (!engineRunning) {
      this.engineGain?.gain.setTargetAtTime(0.0001, now, 0.08);
      this.turboGain?.gain.setTargetAtTime(0.0001, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0.0001, now, 0.06);
      this.windGain?.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }

    const rpmNorm = Math.max(0, Math.min(1, (rpm - 700) / 6300));
    // V8 firing frequency: 4 combustion events per crank revolution
    const firingHz = Math.max(24, (rpm / 60) * 2.15);

    this.oscBankA?.frequency.setTargetAtTime(firingHz, now, 0.028);
    this.oscBankB?.frequency.setTargetAtTime(firingHz * 1.505, now, 0.028);
    this.oscSub?.frequency.setTargetAtTime(firingHz * 0.5, now, 0.028);

    // Deeper idle burble that smooths out at higher revs
    this.burbleLfo?.frequency.setTargetAtTime(9.5 + rpmNorm * 16, now, 0.05);
    this.burbleGain?.gain.setTargetAtTime(0.045 * (1 - rpmNorm * 0.72), now, 0.05);

    // Exhaust filter opens dramatically under throttle and Sport mode
    const cutoff = 185 + rpmNorm * 1150 + throttle * (sportMode ? 760 : 480);
    this.exhaustFilter?.frequency.setTargetAtTime(cutoff, now, 0.035);

    const targetEngineGain = 0.13 + throttle * 0.14 + rpmNorm * 0.11 + (sportMode ? 0.03 : 0);
    this.engineGain?.gain.setTargetAtTime(targetEngineGain, now, 0.04);

    // Twin-turbo spool above 2800 RPM under load
    const turboLevel = Math.max(0, (rpmNorm - 0.25) * throttle) * 0.035;
    this.turboOsc?.frequency.setTargetAtTime(1150 + rpmNorm * 2400, now, 0.05);
    this.turboGain?.gain.setTargetAtTime(turboLevel, now, 0.06);

    // Tire screech on handbrake / drift
    const screech = Math.max(0, Math.min(1, slipIntensity)) * 0.12;
    this.screechFilter?.frequency.setTargetAtTime(1180 + slipIntensity * 620, now, 0.04);
    this.screechGain?.gain.setTargetAtTime(screech, now, 0.04);

    // High-speed bridge wind rush
    const speedNorm = Math.max(0, Math.min(1, speedKmh / 260));
    this.windFilter?.frequency.setTargetAtTime(260 + speedNorm * 720, now, 0.08);
    this.windGain?.gain.setTargetAtTime(speedNorm * speedNorm * 0.11, now, 0.08);
  }
}
