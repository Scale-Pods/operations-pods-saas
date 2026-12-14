/** What differs between industries: units, how goods are tracked, expiry, certificates and extra fields. */

export const KEY_TYPES = {
  batch: 'Batch / lot no.',
  serial: 'Serial no.',
  heat: 'Heat no.',
  plate: 'Plate no.',
  none: 'No tracking number'
};

const preset = (label, keyType, unit, expiry, splitting, certTypes, fields) => ({
  label,
  default_key_type: keyType,
  default_unit: unit,
  expiry_mode: expiry,
  splitting,
  cert_types: certTypes,
  custom_fields: fields
});

export const INDUSTRIES = {
  general: preset('General trading & distribution', 'batch', 'pcs', 'optional', true, ['Quality certificate', 'Warranty'], []),
  metals: preset('Metals & engineering', 'heat', 'kg', 'off', true, ['MTC', 'Consignment MTC', 'IBR certificate'], ['Grade', 'Size']),
  pharma_food: preset('Pharma, food & cosmetics', 'batch', 'pcs', 'required', true, ['Certificate of analysis', 'Licence'], ['Manufacturer', 'MRP']),
  electronics: preset('Electronics & equipment', 'serial', 'pcs', 'off', false, ['Warranty card', 'Test report'], ['Brand', 'Model']),
  textiles: preset('Textiles', 'batch', 'm', 'off', true, ['Test report'], ['Colour', 'Width', 'Shade']),
  chemicals: preset('Chemicals & polymers', 'batch', 'kg', 'optional', true, ['Certificate of analysis', 'Safety data sheet'], ['Grade', 'Packing']),
  retail: preset('Retail & consumer goods', 'none', 'pcs', 'optional', false, ['Invoice copy'], ['Brand', 'Size', 'Colour'])
};

// family -> how many base units one of this unit is
const UNITS = {
  kg: ['weight', 1], g: ['weight', 0.001], t: ['weight', 1000], qtl: ['weight', 100], lb: ['weight', 0.45359237],
  m: ['length', 1], cm: ['length', 0.01], mm: ['length', 0.001], ft: ['length', 0.3048],
  l: ['liquid', 1], ml: ['liquid', 0.001],
  sqm: ['area', 1], sqft: ['area', 0.09290304],
  cbm: ['volume', 1],
  pcs: ['count', 1], dozen: ['count', 12]
};
const ALIASES = {
  kgs: 'kg', kilogram: 'kg', kilograms: 'kg', gm: 'g', gms: 'g', gram: 'g', grams: 'g',
  mt: 't', mts: 't', ton: 't', tons: 't', tonne: 't', tonnes: 't', quintal: 'qtl', quintals: 'qtl', lbs: 'lb', pound: 'lb', pounds: 'lb',
  mtr: 'm', mtrs: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm', feet: 'ft',
  ltr: 'l', ltrs: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  sqmtr: 'sqm', sft: 'sqft', m3: 'cbm',
  nos: 'pcs', no: 'pcs', pc: 'pcs', piece: 'pcs', pieces: 'pcs', unit: 'pcs', units: 'pcs', each: 'pcs', ea: 'pcs', qty: 'pcs', dzn: 'dozen', doz: 'dozen',
  boxes: 'box', rolls: 'roll', bags: 'bag', sets: 'set', pairs: 'pair', cartons: 'carton', drums: 'drum', pkts: 'packet', pkt: 'packet', packets: 'packet', bottles: 'bottle', btl: 'bottle'
};
export const UNIT_CHOICES = ['pcs', 'kg', 'g', 't', 'm', 'ft', 'sqm', 'sqft', 'cbm', 'l', 'ml', 'box', 'carton', 'bag', 'roll', 'set', 'pair', 'bottle', 'packet', 'drum', 'dozen'];

/** Organisations store "INR (₹)", "usd" or just a symbol; formatting money needs the three-letter code. */
export function currencyCode(value) {
  const text = String(value ?? '').toUpperCase();
  const code = text.match(/\b[A-Z]{3}\b/)?.[0];
  if (code) return code;
  return { $: 'USD', '€': 'EUR', '£': 'GBP' }[text.trim()[0]] || 'INR';
}

/** "MT", "Nos", "Ltr" -> the short form used in stock. Unknown units are kept as written. */
export function normalizeUnit(unit) {
  const u = String(unit ?? '').trim().toLowerCase().replace(/[.\s]/g, '').slice(0, 12);
  return ALIASES[u] || u;
}

/** Converts between units of the same kind. Null when they cannot be converted (kg to pieces). */
export function convertQty(qty, from, to) {
  const a = normalizeUnit(from) || normalizeUnit(to);
  const b = normalizeUnit(to);
  if (qty === null || qty === undefined || !Number.isFinite(Number(qty))) return null;
  if (a === b) return Number(qty);
  if (!UNITS[a] || !UNITS[b] || UNITS[a][0] !== UNITS[b][0]) return null;
  return Math.round(((Number(qty) * UNITS[a][1]) / UNITS[b][1]) * 1e6) / 1e6;
}
