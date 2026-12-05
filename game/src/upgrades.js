// Ship upgrades earned by scanning anomalies. Each one changes the next move:
// a longer, faster scan surveys from a safer distance; a fuel scoop turns every
// planet into a slow refuel, so planet-hopping beats depot detours; storm
// plating halves hull damage, so storms and asteroid fields become shortcuts
// instead of walls. Pure data and effect lookups — world.js applies them.

export const UPGRADE_ARRAY = 'array';
export const UPGRADE_SCOOP = 'scoop';
export const UPGRADE_PLATING = 'plating';

const DEFS = [
  {
    id: UPGRADE_ARRAY,
    name: 'Long-Range Array',
    site: 'Pulsar Lumen-9',
    blurb: 'Scan range 110 → 190, scan time 2.6s → 1.8s. Survey from a safer distance.',
    scanRange: 190,
    scanSeconds: 1.8,
  },
  {
    id: UPGRADE_SCOOP,
    name: 'Fuel Scoop',
    site: 'Comet Veyra',
    blurb: 'Skim any planet to collect fuel slowly. Planet-hopping beats depot detours.',
    scoopRate: 2.4,
    scoopRange: 320,
  },
  {
    id: UPGRADE_PLATING,
    name: 'Storm Plating',
    site: 'Derelict SS Hesperus',
    blurb: 'Hull damage halved. Storms and asteroid fields become shortcuts.',
    damageFactor: 0.5,
  },
];

export function createUpgrades() {
  const owned = new Set();
  const bySite = new Map(DEFS.map((d) => [d.site, d]));
  const defOf = (id) => DEFS.find((d) => d.id === id);

  return {
    // Grant the upgrade a scanned site carries; returns its def, or null.
    grant(siteName) {
      const def = bySite.get(siteName);
      if (!def || owned.has(def.id)) return null;
      owned.add(def.id);
      return def;
    },
    has(id) { return owned.has(id); },
    list() { return DEFS.filter((d) => owned.has(d.id)); },
    scanRange(base) { return owned.has(UPGRADE_ARRAY) ? defOf(UPGRADE_ARRAY).scanRange : base; },
    scanSeconds(base) { return owned.has(UPGRADE_ARRAY) ? defOf(UPGRADE_ARRAY).scanSeconds : base; },
    scoopRate() { return owned.has(UPGRADE_SCOOP) ? defOf(UPGRADE_SCOOP).scoopRate : 0; },
    scoopRange() { return defOf(UPGRADE_SCOOP).scoopRange; },
    damageFactor() { return owned.has(UPGRADE_PLATING) ? defOf(UPGRADE_PLATING).damageFactor : 1; },
  };
}
