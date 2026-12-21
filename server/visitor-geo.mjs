import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Reader } from 'mmdb-lib';
import { projectRoot } from './config.mjs';

export function describeNetwork(city, asn) {
  const seen = new Set();
  const parts = [];
  for (const place of [city?.country, city?.subdivisions?.[0], city?.city]) {
    const name = place?.names?.['zh-CN'] || place?.names?.en;
    if (!name || seen.has(name)) continue;
    parts.push(name);
    seen.add(name);
    if (place.names.en) seen.add(place.names.en);
  }
  return { region: parts.join(' · '), network: asn?.autonomous_system_organization };
}

// No addresses leave the server. The report still runs if local data is missing.
export async function loadGeolocation(directory = path.join(projectRoot, 'geo')) {
  try {
    const [city, asn] = await Promise.all(['city.mmdb', 'asn.mmdb'].map(async file =>
      new Reader(await readFile(path.join(directory, file)))));
    if (city.metadata.databaseType !== 'DBIP-City-Lite' ||
        !asn.metadata.databaseType.startsWith('DBIP-ASN-Lite')) return null;
    return ip => describeNetwork(city.get(ip), asn.get(ip));
  } catch {
    return null;
  }
}
