export function serviceJson(row) {
  return {
    id: row.id,
    category: row.category,
    nameEn: row.name_en,
    nameZh: row.name_zh,
    descriptionEn: row.description_en,
    descriptionZh: row.description_zh,
    prices: { sedan: row.price_sedan, suv: row.price_suv, truckVan: row.price_truck_van },
    sortOrder: row.sort_order,
    active: !!row.active,
  };
}

export function orderJson(db, id) {
  const o = db.prepare(`
    SELECT o.*, c.name AS c_name, c.phone AS c_phone, v.make_model, v.make, v.model, v.size
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN vehicles v ON v.id = o.vehicle_id
    WHERE o.id = ?`).get(id);
  if (!o) return null;
  const items = db.prepare('SELECT id, service_id, name_en, name_zh, price FROM order_items WHERE order_id = ? ORDER BY id')
    .all(id)
    .map((i) => ({ id: i.id, serviceId: i.service_id, nameEn: i.name_en, nameZh: i.name_zh, price: i.price }));
  return {
    id: o.id,
    status: o.status,
    total: o.total,
    customerNotes: o.customer_notes,
    staffNotes: o.staff_notes,
    inspectionNotes: o.inspection_notes,
    signedAt: o.signed_at,
    disclaimerText: o.disclaimer_text,
    hasSignature: !!o.signature_path,
    createdAt: o.created_at,
    completedAt: o.completed_at,
    customer: { id: o.customer_id, name: o.c_name, phone: o.c_phone },
    vehicle: { id: o.vehicle_id, makeModel: o.make_model, make: o.make, model: o.model, size: o.size },
    items,
  };
}
