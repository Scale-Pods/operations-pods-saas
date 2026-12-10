/**
 * Learns, from an organisation's own history, how likely each customer is to order in the next period.
 *
 * Time is cut into periods (calendar months for monthly summary data, otherwise 30-day blocks counted
 * back from the end of the data). For every past period the model sees what each customer had done
 * until then and whether they ordered next, and fits a logistic regression to those examples.
 * It is then applied to what each customer has done up to today's data.
 */

const DAY = 86400000;
const PERIOD_DAYS = 30;
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthIndex = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));

const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const validDate = (o) => {
  const d = String(o.order_date || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(toMs(d)) ? d : null;
};

/** True when the data is a monthly summary: (almost) every row is dated the 1st. */
export function isMonthlyData(orders) {
  const dates = orders.map(validDate).filter(Boolean);
  if (dates.length === 0) return false;
  return dates.filter((d) => d.endsWith('-01')).length / dates.length >= 0.95;
}

/**
 * The date up to which the order data is complete. A customer cannot be called late for a period
 * the data does not cover. A few stray later rows (tests, advance entries) are ignored.
 */
export function findDataEnd(orders, today) {
  const dates = orders.map(validDate).filter((d) => d && d <= today).sort();
  if (dates.length === 0) return today;

  const perMonth = new Map();
  for (const d of dates) perMonth.set(d.slice(0, 7), (perMonth.get(d.slice(0, 7)) || 0) + 1);
  const months = [...perMonth.keys()].sort();
  const typical = median(months.slice(-12).map((m) => perMonth.get(m)));
  const lastFull = [...months].reverse().find((m) => perMonth.get(m) >= typical * 0.1) || months[months.length - 1];
  const last = [...dates].reverse().find((d) => d.slice(0, 7) <= lastFull);

  if (!isMonthlyData(orders)) return last;
  // A monthly row stands for the whole month
  const [y, m] = last.split('-').map(Number);
  const monthEnd = toIso(Date.UTC(y, m, 0));
  return monthEnd < today ? monthEnd : today;
}

/** How many periods before the end of the data a date falls (0 = the latest period). */
function periodsBack(date, dataEnd, monthly) {
  return monthly
    ? monthIndex(dataEnd) - monthIndex(date)
    : Math.floor((toMs(dataEnd) - toMs(date)) / DAY / PERIOD_DAYS);
}

/** Facts about a customer's activity, as a list of 1/0 per period from their first order. */
function features(active) {
  const n = active.reduce((s, v) => s + v, 0);
  const since = active.length - 1 - active.lastIndexOf(1);
  let recent = 0;
  let weight = 0;
  for (let i = 0; i < 6 && i < active.length; i++) {
    const w = 0.7 ** i;
    recent += w * active[active.length - 1 - i];
    weight += w;
  }
  const gaps = [];
  let previous = -1;
  active.forEach((v, i) => {
    if (!v) return;
    if (previous >= 0) gaps.push(i - previous);
    previous = i;
  });
  const usualGap = gaps.length ? median(gaps) : 2;

  return [
    1,
    Math.log1p(since),
    recent / weight,
    Math.log1p(n),
    (n + 0.5) / (active.length + 1),
    Math.min(3, (since + 1) / usualGap),
    active[active.length - 1],
    active[active.length - 2] ?? 0
  ];
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

function fit(X, y, { iterations = 800, rate = 0.5, penalty = 1 } = {}) {
  const w = new Array(X[0].length).fill(0);
  for (let it = 0; it < iterations; it++) {
    const gradient = w.map((v, j) => (j ? (penalty * v) / X.length : 0));
    for (let i = 0; i < X.length; i++) {
      const miss = (sigmoid(dot(X[i], w)) - y[i]) / X.length;
      for (let j = 0; j < w.length; j++) gradient[j] += miss * X[i][j];
    }
    for (let j = 0; j < w.length; j++) w[j] -= rate * gradient[j];
  }
  return w;
}

/**
 * @param ordersByCustomer Map of customer id -> order rows
 * @returns { probability(orders) -> 0..1, examples } or null when there is not enough history to learn from
 */
export function trainReorderModel(ordersByCustomer, { dataEnd }) {
  const all = [...ordersByCustomer.values()].flat();
  const monthly = isMonthlyData(all);

  /** Activity per period, oldest first, from the customer's first order to the end of the data. */
  const timeline = (orders) => {
    const back = orders
      .map(validDate)
      .filter((d) => d && d <= dataEnd)
      .map((d) => periodsBack(d, dataEnd, monthly));
    if (back.length === 0) return null;
    const first = Math.max(...back);
    const active = new Array(first + 1).fill(0);
    for (const b of back) active[first - b] = 1;
    return active;
  };

  const X = [];
  const y = [];
  for (const orders of ordersByCustomer.values()) {
    const active = timeline(orders);
    if (!active) continue;
    // Each past period is one example; the latest 12 are plenty and keep old habits from dominating
    for (let cut = Math.max(1, active.length - 12); cut < active.length; cut++) {
      X.push(features(active.slice(0, cut)));
      y.push(active[cut]);
    }
  }

  const yes = y.reduce((s, v) => s + v, 0);
  if (X.length < 60 || yes < 10 || X.length - yes < 10) return null;

  // Very large histories are sampled evenly so training stays fast
  const step = Math.max(1, Math.floor(X.length / 6000));
  const weights = fit(
    X.filter((_, i) => i % step === 0),
    y.filter((_, i) => i % step === 0)
  );

  return {
    examples: X.length,
    probability(orders) {
      const active = timeline(orders);
      return active ? sigmoid(dot(features(active), weights)) : null;
    }
  };
}
