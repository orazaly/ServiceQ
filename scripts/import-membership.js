// One-time import of historical membership data from "2025 year summary.xlsx"
// into data/yst.db. Reads a pre-cleaned JSON file (produced by a Python transform
// of the Membership sheet) and inserts customers, vehicles, and memberships.
//
// Usage: node scripts/import-membership.js <path-to-membership_clean.json> [--dry-run]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDb } from '../server/db.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const jsonPath = process.argv[2];
const dryRun = process.argv.includes('--dry-run');

if (!jsonPath) {
  console.error('Usage: node scripts/import-membership.js <path-to-membership_clean.json> [--dry-run]');
  process.exit(1);
}

const { customers } = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
const db = createDb(path.join(root, '..', 'data', 'yst.db'));

const findCustomer = db.prepare('SELECT id FROM customers WHERE phone = ?');
const insertCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)');
const findVehicle = db.prepare(
  'SELECT id FROM vehicles WHERE customer_id = ? AND lower(make_model) = lower(?)',
);
const insertVehicle = db.prepare(
  'INSERT INTO vehicles (customer_id, make_model, size) VALUES (?, ?, ?)',
);
const insertMembership = db.prepare(`
  INSERT INTO memberships (customer_id, vehicle_id, plan_amount, start_date, end_date, remaining_services, notes)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

let newCustomers = 0;
let skippedExisting = 0;
let newVehicles = 0;
let newMemberships = 0;

const run = db.transaction(() => {
  for (const c of customers) {
    const existing = findCustomer.get(c.phone);
    if (existing) {
      skippedExisting += 1;
      continue; // customer already in the live db (e.g. re-running this script) — don't duplicate
    }
    const info = insertCustomer.run(c.name, c.phone);
    const customerId = Number(info.lastInsertRowid);
    newCustomers += 1;

    const vehicleIdByKey = {};
    for (const v of c.vehicles) {
      const key = v.makeModel.toLowerCase();
      let row = findVehicle.get(customerId, v.makeModel);
      if (!row) {
        const vi = insertVehicle.run(customerId, v.makeModel, v.size);
        row = { id: Number(vi.lastInsertRowid) };
        newVehicles += 1;
      }
      vehicleIdByKey[key] = row.id;
    }

    for (const m of c.memberships) {
      const vehicleId = m.vehicle ? vehicleIdByKey[m.vehicle.toLowerCase()] ?? null : null;
      insertMembership.run(
        customerId, vehicleId, m.planAmount, m.startDate, m.endDate, m.remainingServices, m.notes,
      );
      newMemberships += 1;
    }
  }
});

if (dryRun) {
  console.log(`Dry run: would import ${customers.length} customers (${customers.reduce((s, c) => s + c.vehicles.length, 0)} vehicles, ${customers.reduce((s, c) => s + c.memberships.length, 0)} memberships).`);
} else {
  run();
  console.log('Import complete.');
  console.log({ newCustomers, skippedExisting, newVehicles, newMemberships });
}

db.close();
