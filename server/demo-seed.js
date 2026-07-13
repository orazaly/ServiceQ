import { getSetting } from './db.js';

export function seedDemo(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM customers').get().n > 0) return;
  const svc = (nameEn) => db.prepare('SELECT * FROM services WHERE name_en = ?').get(nameEn);
  const addCustomer = db.prepare('INSERT INTO customers (name, phone) VALUES (?,?)');
  const addVehicle = db.prepare('INSERT INTO vehicles (customer_id, make_model, size) VALUES (?,?,?)');
  const addOrder = db.prepare(`
    INSERT INTO orders (customer_id, vehicle_id, status, total, completed_at)
    VALUES (?,?,?,?, CASE WHEN ? = 'done' THEN datetime('now','localtime') ELSE NULL END)`);
  const addItem = db.prepare('INSERT INTO order_items (order_id, service_id, name_en, name_zh, price) VALUES (?,?,?,?,?)');

  const PEOPLE = [
    { name: 'Ronny Chen', phone: '4379731413', vehicle: ['Tesla Model 3', 'sedan'], status: 'waiting', services: ['Interior + Exterior Wash', 'Wax'] },
    { name: 'Zoe Li', phone: '6479270135', vehicle: ['Mercedes G63', 'suv'], status: 'in_progress', services: ['Full Detail', 'Leather Care'] },
    { name: 'Adam Park', phone: '6479918068', vehicle: ['Porsche 911', 'sedan'], status: 'done', services: ['Exterior Wash'] },
  ];

  db.transaction(() => {
    for (const p of PEOPLE) {
      const c = addCustomer.run(p.name, p.phone);
      const v = addVehicle.run(c.lastInsertRowid, p.vehicle[0], p.vehicle[1]);
      const col = p.vehicle[1] === 'suv' ? 'price_suv' : 'price_sedan';
      const rows = p.services.map(svc);
      const total = rows.reduce((s, r) => s + r[col], 0);
      const o = addOrder.run(c.lastInsertRowid, v.lastInsertRowid, p.status, total, p.status);
      for (const r of rows) addItem.run(o.lastInsertRowid, r.id, r.name_en, r.name_zh, r[col]);
    }

    db.prepare(`UPDATE orders SET inspection_notes = ?, disclaimer_text = ?, signed_at = datetime('now','localtime')
                WHERE status = 'done'`)
      .run('Pre-existing scratch on rear bumper (noted at intake).', getSetting(db, 'disclaimer_en'));
  })();
}
