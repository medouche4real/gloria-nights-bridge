# Gloria Nights — Endless Night Bridge

A clean-room Three.js + Vite + TypeScript recreation of an endless midnight bay bridge driving game.

## Features
- **Live 3D Title Screen**: Low-angle 3/4 front-left hero camera of the black G63 with glowing circular white LED DRL halos and lit suspension bridge tower, language switcher (`English` / `العربية` / `Türkçe`), `Weave` & `Drift` mode tabs, `Play online`, `Solo`, `Choose a lobby`, `Change car`, and Discord buttons.
- **Endless Midnight Bay Bridge**: Procedurally recycled 4-lane highway bridge with sweeping, `SHARP`, and `HAIRPIN` curves, concrete side barriers, glossy semi-wet asphalt with warm streetlight reflections, deep midnight-blue sky gradient, rippling dark bay water, sparkling shoreline city lights, snow-capped dark mountain silhouettes, and illuminated suspension towers.
- **Player Vehicle & Drop-in `.glb` Support**: Procedural Mercedes-AMG G63 SUV with circular LED headlights, volumetric road cones, dynamic brake lights, rear-mounted spare tire cover, turning wheels, and suspension body roll. Set `VEHICLE_CONFIG.customModelUrl` in `src/vehicle/vehicleConfig.ts` to swap in a custom `.glb`.
- **AI Traffic & Collision Recovery**: Multi-lane delivery vans, box trucks, sedans, and coupes with temporary semi-transparent ghosting on collision recovery.
- **AWD Physics & Procedural V8 Web Audio**: 7-speed automatic/Sport transmission (`P`/`R`/`D1`–`D7`), handbrake drifting, near-miss overtake scoring, simulated rival leaderboard, and procedural Web Audio API V8 engine synthesis.
- **Minimalist HUD & Mobile Landscape Controls**: Bottom-center tachometer + digital `km/h`, top-center overtake score & callouts, top-left transparent leaderboard, 4-icon top-right bar, and mobile landscape outline arrow buttons + realistic translucent slatted gas/brake pedals + circular `((P))` handbrake.

## Local Development
```bash
npm install
npm run dev
```

## Production Build
```bash
npx tsc --noEmit
npm run build
npx vite preview --host --port 4173
```
