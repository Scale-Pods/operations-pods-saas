/**
 * Reorder prediction engine (pure, deterministic).
 *
 * For each customer it tries several forecasting methods against that customer's own history
 * (walk-forward backtest: predict order N using only orders before N) and uses whichever was
 * most accurate.
 *
 * "Confidence" is the chance the customer orders in the next period, learned across all customers
 * (see reorderModel.mjs). When there is too little data to learn from, it falls back to how well
 * the methods did on this customer's own history.
 */

const DAY = 86400000;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
const round = (n, dp = 2) => Number(n.toFixed(dp));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

export function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function weightedMedian(values) {
  const window = values.slice(-8);
  const items = window.map((v, i) => ({ v, w: i + 1 })).sort((a, b) => a.v - b.v);
  const half = items.reduce((s, i) => s + i.w, 0) / 2;
  let acc = 0;
  for (const item of items) {
    acc += item.w;
    if (acc >= half) return item.v;
  }
  return items[items.length - 1].v;
}

const ewma = (alpha) => (values) => values.reduce((level, v) => alpha * v + (1 - alpha) * level);

// Order matters: on a tie (or too little history to compare) the first, most robust method wins.
const METHODS = {
  'recent median': (v) => median(v.slice(-6)),
  'weighted median': weightedMedian,
  'smoothed average': ewma(0.4),
  'last 3 average': (v) => mean(v.slice(-3)),
  'long-run median': (v) => median(v),
  'most recent': (v) => v[v.length - 1]
};

/** Walk-forward backtest over a numeric series; returns the winning method, forecast and error. */
export function forecastSeries(series) {
  if (series.length === 0) return null;
  const start = Math.max(2, series.length - 12);
  let best = null;
  for (const [name, fn] of Object.entries(METHODS)) {
    const errors = [];
    for (let i = start; i < series.length; i++) {
      errors.push(Math.abs(fn(series.slice(0, i)) - series[i]));
    }
    const error = errors.length ? mean(errors) : null;
    if (!best || (error !== null && error < best.error - 1e-9)) {
      best = { method: name, fn, error, tests: errors.length };
    }
  }
  return { method: best.method, value: best.fn(series), error: best.error, tests: best.tests };
}

/**
 * Order size: the customer's typical (geometric mean) size over their last 6 orders.
 * Order sizes are lopsided - a few very large ones pull a plain average up - and backtests on
 * real data showed this runs far less high than averages or picking a method per customer,
 * while following customers whose volumes rise or fall.
 */
export function forecastQuantity(series) {
  const sizes = series.filter((v) => v > 0);
  if (sizes.length === 0) return null;
  const typical = (s) => Math.exp(mean(s.slice(-6).map(Math.log)));
  const errors = [];
  for (let i = Math.max(2, sizes.length - 12); i < sizes.length; i++) {
    errors.push(Math.abs(typical(sizes.slice(0, i)) - sizes[i]));
  }
  return {
    method: sizes.length > 1 ? 'typical size of recent orders' : 'based on the only order so far',
    value: typical(sizes),
    error: errors.length ? mean(errors) : null,
    tests: errors.length
  };
}

/** Relative error 0..1: from the backtest when possible, otherwise from how scattered the data is. */
function relativeError(series, forecast) {
  if (!forecast || !forecast.value) return 1;
  if (forecast.error !== null && forecast.tests >= 2) return clamp(forecast.error / Math.abs(forecast.value), 0, 1);
  if (series.length < 2) return 0.7;
  const m = median(series);
  const mad = median(series.map((v) => Math.abs(v - m)));
  return clamp(m ? mad / Math.abs(m) + 0.2 : 1, 0, 1);
}

/** Combine order lines into one purchase event per date. */
export function toEvents(orders) {
  const unitCounts = new Map();
  for (const o of orders) {
    if (Number(o.quantity) > 0) {
      const unit = String(o.quantity_unit || 'units').trim() || 'units';
      unitCounts.set(unit, (unitCounts.get(unit) || 0) + 1);
    }
  }
  // Quantities in different units cannot be added; forecast in the customer's usual unit
  const unit = [...unitCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'units';

  const byDate = new Map();
  for (const o of orders) {
    if (!o.order_date || !Number.isFinite(toMs(String(o.order_date).slice(0, 10)))) continue;
    const date = String(o.order_date).slice(0, 10);
    const event = byDate.get(date) || { date, qty: 0, value: 0, pricedQty: 0, pricedValue: 0, products: [] };
    const qty = Number(o.quantity) || 0;
    const price = Number(o.unit_price) || 0;
    const value = Number(o.total_amount) || (qty > 0 ? qty * price : 0);
    const sameUnit = (String(o.quantity_unit || 'units').trim() || 'units') === unit;
    if (qty > 0 && sameUnit) event.qty += qty;
    if (value > 0) {
      event.value += value;
      if (qty > 0 && sameUnit) {
        event.pricedQty += qty;
        event.pricedValue += value;
      }
    }
    if (o.product_name) event.products.push(o.product_name);
    byDate.set(date, event);
  }
  return { unit, events: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return toIso(target.getTime());
}

const monthIndex = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));

function mostLikelyProduct(events) {
  const score = new Map();
  events.forEach((e, i) => {
    for (const p of e.products) score.set(p, (score.get(p) || 0) + 1 + i / events.length);
  });
  return [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

function detectTrend(series) {
  if (series.length < 4) return 'stable';
  const half = Math.floor(series.length / 2);
  const before = mean(series.slice(0, half));
  const after = mean(series.slice(-half));
  if (before <= 0) return 'stable';
  if (after > before * 1.15) return 'growing';
  if (after < before * 0.85) return 'declining';
  return 'stable';
}

/**
 * @param orders rows with order_date, quantity, quantity_unit, unit_price, total_amount, product_name
 * @param options.dataEnd the date up to which the organisation's data is complete (default: today).
 *        Lateness is judged against it, so old data does not make every customer look lost.
 * @param options.probability learned chance (0..1) of an order in the next period, if available
 * @returns prediction, or null when the customer has no dated order
 */
export function predictCustomer(orders, { today, windowDays = 7, dataEnd, probability = null, monthlyData } = {}) {
  const todayIso = today || toIso(Date.now());
  const asOf = dataEnd && dataEnd < todayIso ? dataEnd : todayIso;
  const { unit, events: all } = toEvents(orders);
  const events = all.filter((e) => e.date <= todayIso);
  if (events.length === 0) return null;

  const last = events[events.length - 1];
  // Monthly summary data: every row is dated the 1st, so reason in whole months
  const monthly = monthlyData ?? (events.length >= 2 && events.every((e) => e.date.endsWith('-01')));

  const gaps = [];
  for (let i = 1; i < events.length; i++) {
    gaps.push(
      monthly
        ? monthIndex(events[i].date) - monthIndex(events[i - 1].date)
        : Math.round((toMs(events[i].date) - toMs(events[i - 1].date)) / DAY)
    );
  }
  const gapForecast = forecastSeries(gaps);
  const step = gapForecast ? Math.max(1, Math.round(gapForecast.value)) : monthly ? 1 : 30;
  const intervalDays = monthly ? Math.round(step * 30.44) : step;

  const advance = (n) => (monthly ? addMonths(last.date, step * n) : toIso(toMs(last.date) + step * n * DAY));
  let cycles = 1;
  while (advance(cycles) <= todayIso) cycles++;
  const nextDate = advance(cycles);
  const missedCycles = cycles - 1;
  const daysUntil = Math.round((toMs(nextDate) - toMs(todayIso)) / DAY);

  const qtySeries = events.map((e) => e.qty).filter((q) => q > 0);
  const valueSeries = events.map((e) => e.value).filter((v) => v > 0);
  const qtyForecast = forecastQuantity(qtySeries);
  const quantity = qtyForecast ? round(qtyForecast.value) : null;

  // Money is only predicted when the customer's own data contains money
  const priced = events.filter((e) => e.pricedQty > 0);
  const unitPrice = priced.length ? round(median(priced.slice(-3).map((e) => e.pricedValue / e.pricedQty))) : null;
  let value = null;
  if (unitPrice && quantity) value = round(unitPrice * quantity);
  else if (valueSeries.length) value = round(forecastQuantity(valueSeries).value);

  const sizeSeries = qtySeries.length ? qtySeries : valueSeries;
  const trend = detectTrend(sizeSeries);

  // Silence measured against this customer's own rhythm, up to where the data ends
  const daysSinceLast = Math.round((toMs(todayIso) - toMs(last.date)) / DAY);
  const silentDays = monthly
    ? Math.max(0, monthIndex(asOf) - monthIndex(last.date)) * 30.44
    : Math.max(0, Math.round((toMs(asOf) - toMs(last.date)) / DAY));
  const lateness = silentDays / Math.max(intervalDays, 1);
  const dormant = lateness > 3 && silentDays > 45;
  const churnRisk = dormant ? 'high' : lateness > 1.75 || trend === 'declining' ? 'medium' : 'low';

  const dateError = gaps.length ? relativeError(gaps, gapForecast) : 1;
  const sizeError = sizeSeries.length ? relativeError(sizeSeries, forecastSeries(sizeSeries)) : 1;
  const evidence = 0.5 + 0.5 * clamp(gaps.length / 6, 0, 1);
  const stale = dormant ? 0.35 : 1 / (1 + 0.3 * Math.max(0, lateness - 1));
  let confidence = Math.round(100 * (0.65 * (1 - dateError) + 0.35 * (1 - sizeError)) * evidence * stale);
  if (events.length < 3) confidence = Math.min(confidence, 40);
  if (events.length < 2) confidence = Math.min(confidence, 20);
  if (probability !== null) confidence = Math.round(100 * probability);
  confidence = clamp(confidence, 3, 97);
  const dataIsOld = (toMs(todayIso) - toMs(asOf)) / DAY > 45;

  const alertType = dormant
    ? 'dormant_winback'
    : lateness > 1.25
    ? 'overdue'
    : daysUntil <= windowDays
    ? 'reorder_due'
    : 'upcoming';

  const cadence =
    events.length < 2
      ? 'Single order so far'
      : intervalDays <= 10
      ? `Weekly (~${intervalDays} days)`
      : intervalDays <= 20
      ? `Fortnightly (~${intervalDays} days)`
      : intervalDays <= 45
      ? `Monthly (~${intervalDays} days)`
      : intervalDays <= 120
      ? `Quarterly (~${intervalDays} days)`
      : `Every ~${intervalDays} days`;

  const reasons = [];
  if (events.length < 2) {
    reasons.push(`Only one order on record (${last.date}), so a 30-day cycle is assumed until there is more history.`);
  } else {
    reasons.push(
      `${events.length} orders; typically every ${monthly ? `${step} month(s)` : `${step} days`}` +
        (gapForecast.tests >= 2 ? `, past timing predictions were off by ${round(gapForecast.error, 1)} ${monthly ? 'month(s)' : 'day(s)'} on average` : '') +
        '.'
    );
    if (quantity) reasons.push(`Expected quantity ${quantity} ${unit} (${qtyForecast.method}), trend ${trend}.`);
  }
  if (probability !== null) {
    reasons.push(`Customers with a similar buying pattern ordered in the following month about ${confidence}% of the time.`);
  }
  const silent = Math.round(silentDays);
  if (dormant) reasons.push(`No order for ${silent} days, far beyond the usual cycle.`);
  else if (lateness > 1.25) reasons.push(`Overdue: ${silent} days without an order.`);
  if (dataIsOld) reasons.push(`Your order data ends on ${asOf}; add newer orders for an up-to-date view.`);

  const activeMonths = new Set(events.map((e) => e.date.slice(0, 7))).size;
  const spanMonths = monthIndex(last.date) - monthIndex(events[0].date) + 1;

  return {
    lastOrderDate: last.date,
    lastOrderQuantity: round(last.qty),
    lastOrderValue: last.value > 0 ? round(last.value) : null,
    averageOrderQuantity: qtySeries.length ? round(mean(qtySeries)) : null,
    intervalDays,
    nextDate,
    daysUntil,
    missedCycles,
    daysSinceLast,
    quantity,
    quantityUnit: unit,
    unitPrice,
    predictedValue: value,
    hasMoney: valueSeries.length > 0,
    trend,
    churnRisk,
    confidence,
    alertType,
    cadence,
    reasoning: reasons.join(' '),
    actionMessage: dormant
      ? 'Win-back call: ask why orders stopped'
      : alertType === 'overdue'
      ? 'Follow up now: reorder is overdue'
      : alertType === 'reorder_due'
      ? 'Send reorder check-in this week'
      : `Schedule reorder check-in before ${nextDate}`,
    primaryProduct: mostLikelyProduct(events.slice(-6)),
    totalOrders: events.length,
    totalVolume: round(qtySeries.reduce((s, v) => s + v, 0)),
    activeMonths,
    consistencyPct: Math.round((activeMonths / Math.max(spanMonths, 1)) * 100),
    timingErrorDays: gapForecast && gapForecast.tests >= 2 ? round(gapForecast.error * (monthly ? 30.44 : 1), 1) : null,
    quantityErrorPct: qtyForecast && qtyForecast.tests >= 2 && qtyForecast.value ? Math.round((qtyForecast.error / qtyForecast.value) * 100) : null
  };
}
