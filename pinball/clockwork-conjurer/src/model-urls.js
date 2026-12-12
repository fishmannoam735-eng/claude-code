// The six hero models and five props, embedded. A separate module so the site can load it after the table.
import dragonUrl from './assets/models/c1-dragon.glb';
import grimoireUrl from './assets/models/c2-grimoire.glb';
import reactorUrl from './assets/models/c3-reactor.glb';
import coilUrl from './assets/models/c4-coil.glb';
import boilerUrl from './assets/models/c5-boiler.glb';
import orreryUrl from './assets/models/c6-orrery.glb';
import vatUrl from './assets/models/p-vat.glb';
import lanternUrl from './assets/models/p-lantern.glb';
import clockUrl from './assets/models/p-clock.glb';
import inkwellUrl from './assets/models/p-inkwell.glb';
import bottlesUrl from './assets/models/p-bottles.glb';

export const URLS = { dragon: dragonUrl, grimoire: grimoireUrl, reactor: reactorUrl, coil: coilUrl, boiler: boilerUrl, orrery: orreryUrl,
  vat: vatUrl, lantern: lanternUrl, clock: clockUrl, inkwell: inkwellUrl, bottles: bottlesUrl };
