import type { RivalDriver } from '../types';

interface InternalRival extends RivalDriver {
  s: number;
  scoreAccum: number;
}

const INITIAL_RIVALS: ReadonlyArray<{
  id: string;
  name: string;
  color: string;
  offsetM: number;
  score: number;
  speedMps: number;
  paused: boolean;
}> = [
  { id: 'r1', name: 'elias', color: '#9ca3af', offsetM: 420, score: 79329, speedMps: 44, paused: false },
  { id: 'r2', name: 'ABO 3ABED', color: '#e5e7eb', offsetM: -1480, score: 67049, speedMps: 52, paused: false },
  { id: 'r3', name: 'pablo', color: '#d1d5db', offsetM: -980, score: 148911, speedMps: 48, paused: false },
  { id: 'r4', name: 'yeaaah', color: '#ef4444', offsetM: -1820, score: 34730, speedMps: 41, paused: false },
  { id: 'r5', name: 'allcash', color: '#3b82f6', offsetM: 615, score: 6418, speedMps: 38, paused: false },
  { id: 'r6', name: 'ismayil', color: '#22c55e', offsetM: -1340, score: 9018, speedMps: 36, paused: false },
  { id: 'r7', name: 'ABAS', color: '#eab308', offsetM: 0, score: 1257, speedMps: 0, paused: true },
];

const EXTRA_NAMES = ['Lewnoizm', 'Kairo99', 'NikoAMG', 'SoraDrift', 'Mert_TR', 'Zaydx'];

/**
 * Simulates lively rival drivers on the endless bridge so the top-left transparent
 * leaderboard displays realistic relative distances, rising scores, and occasional join/leave events.
 */
export class RivalSimulation {
  private readonly rivals: InternalRival[] = [];
  private eventCooldown = 9;
  private extraCursor = 0;

  constructor(initialPlayerS: number) {
    for (const r of INITIAL_RIVALS) {
      this.rivals.push({
        id: r.id,
        name: r.name,
        color: r.color,
        s: initialPlayerS + r.offsetM,
        relativeMeters: r.offsetM,
        score: r.score,
        speedMps: r.speedMps,
        paused: r.paused,
        scoreAccum: 0,
      });
    }
  }

  public reset(playerS: number): void {
    for (let i = 0; i < this.rivals.length; i++) {
      const src = INITIAL_RIVALS[i]!;
      const r = this.rivals[i]!;
      r.s = playerS + src.offsetM;
      r.relativeMeters = src.offsetM;
    }
  }

  public update(dt: number, playerS: number, onActivityEvent: (msg: string) => void): readonly RivalDriver[] {
    for (const r of this.rivals) {
      if (!r.paused) {
        r.s += r.speedMps * dt;
        r.scoreAccum += dt * (18 + (r.speedMps - 30) * 1.4);
        if (r.scoreAccum >= 15) {
          const pts = Math.floor(r.scoreAccum);
          r.score += pts;
          r.scoreAccum -= pts;
        }
      }
      r.relativeMeters = r.s - playerS;
    }

    this.eventCooldown -= dt;
    if (this.eventCooldown <= 0) {
      this.eventCooldown = 14 + Math.random() * 14;
      const name = EXTRA_NAMES[this.extraCursor % EXTRA_NAMES.length]!;
      this.extraCursor += 1;
      const joined = this.extraCursor % 2 === 1;
      onActivityEvent(joined ? `${name} joined` : `${name} left`);
    }

    return this.rivals;
  }

  public getRivals(): readonly RivalDriver[] {
    return this.rivals;
  }
}
