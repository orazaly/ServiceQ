// Regenerate the bundled vehicle list:  node scripts/build-vehicle-list.js
// Source: NHTSA vPIC (public domain). Network required only when regenerating.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, '..', 'client', 'src', 'data', 'vehicles.json');

// Curated common consumer makes sold in North America.
const MAKES = [
  'Acura', 'Audi', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Fiat', 'Ford',
  'Genesis', 'GMC', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Jeep', 'Kia', 'Land Rover', 'Lexus',
  'Lincoln', 'Mazda', 'Mercedes-Benz', 'Mini', 'Mitsubishi', 'Nissan', 'Polestar', 'Porsche', 'Ram',
  'Rivian', 'Subaru', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo',
];

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function modelsForMake(make) {
  const url = `https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMake/${encodeURIComponent(make)}?format=json`;
  const data = await getJson(url);
  const names = [...new Set((data.Results || []).map((r) => r.Model_Name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return names;
}

async function main() {
  const out = [];
  for (const make of MAKES) {
    process.stdout.write(`Fetching ${make}… `);
    const models = await modelsForMake(make);
    console.log(`${models.length} models`);
    if (models.length) out.push({ make, models });
  }
  out.sort((a, b) => a.make.localeCompare(b.make));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 0) + '\n');
  console.log(`\nWrote ${out.length} makes to ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
