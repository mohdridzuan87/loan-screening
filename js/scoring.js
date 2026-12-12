/* Loan Screening: scoring engine.
   Pure functions, no network, no API key. Runs in the browser and in Node (tests).
   Two separate results:
     1. Credit score (300-850, CTOS-style bands): about the PERSON. It does not depend on the car.
     2. Approval chance (%): about THIS loan (car, deposit, tenure) on two routes: local banks and Toyota Capital.
   Everything is an estimate from the documents the customer supplied. It is NOT a CTOS/CCRIS score and not a lender decision. */

export const DEFAULT_CFG = {
  rate: 2.5,            // flat % p.a. used for screening
  bankComfortDsr: 55,   // banks: comfort zone (%)
  bankMaxDsr: 65,       // banks: upper limit for a normal approval (%)
  tcDsr: 65,            // Toyota Capital: standard band (%)
  tcMaxDsr: 72,         // Toyota Capital: upper limit with strong balance (%)
  ezReduction: 22,      // Toyota EZ Beli: initial instalment cut vs the 9-year instalment (%)
  marginMax: 90,        // typical bank margin of financing (%)
  seRecognition: 20,    // self-employed: % of average monthly inflows counted as income
  varRecognition: 50,   // % of overtime / commission / bonus counted as income
  targetProb: 80        // "approved with confidence" target used by recommendations
};

/* CTOS-style bands (public figures: Poor 300-528, Low 529-650, Fair 651-696, Good 697-717, Very Good 718-743, Excellent 744-850) */
export const BANDS = [
  { min: 744, label: 'Excellent', color: '#1f9d55' },
  { min: 718, label: 'Very Good', color: '#34c759' },
  { min: 697, label: 'Good',      color: '#8bc34a' },
  { min: 651, label: 'Fair',      color: '#ffcc00' },
  { min: 529, label: 'Low',       color: '#ff9500' },
  { min: 300, label: 'Poor',      color: '#ff3b30' }
];
export const bandOf = s => BANDS.find(b => s >= b.min) || BANDS[BANDS.length - 1];

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; };
const num = v => (Number.isFinite(+v) ? +v : 0);

/* ---------- profile defaults ---------- */
export function emptyProfile() {
  return {
    employment: 'salaried',          // salaried | fresh_grad | self_employed
    tenureMonths: 24, confirmed: true,
    income: { basic: 0, fixed: 0, variable: 0, statutory: 0, loanDeductions: 0, net: 0 },
    se: { avgInflows: 0, declaredNet: 0 },
    bank: { present: false, months: 0, avgBalance: 0, minBalance: 0, avgCredits: 0, salaryMatches: null,
            unlistedDebits: 0, returned: false, gambling: false, overdraft: false },
    credit: { verified: false, hasHistory: true, ctos: 0, commitments: 0, arrears: 0, saa: false, facilities: 0, bankRefOk: null, accountAgeMonths: 0 },
    docs: { payslips: 0, statementMonths: 0, credit: false, bankRef: false }
  };
}
export function normalizeProfile(raw) {
  const d = emptyProfile(), r = raw || {};
  return {
    employment: r.employment || d.employment,
    tenureMonths: num(r.tenureMonths ?? d.tenureMonths),
    confirmed: r.confirmed ?? d.confirmed,
    income: { ...d.income, ...(r.income || {}) },
    se: { ...d.se, ...(r.se || {}) },
    bank: { ...d.bank, ...(r.bank || {}) },
    credit: { ...d.credit, ...(r.credit || {}) },
    docs: { ...d.docs, ...(r.docs || {}) }
  };
}

/* ---------- hire purchase maths (flat rate, same as the Loan Calculator) ---------- */
export function hpMonthly(principal, ratePct, years) {
  if (principal <= 0 || years <= 0) return 0;
  return (principal + principal * (ratePct / 100) * years) / (years * 12);
}
export function principalFor(monthly, ratePct, years) {
  if (monthly <= 0) return 0;
  return (monthly * years * 12) / (1 + (ratePct / 100) * years);
}

/* ---------- income and commitments ---------- */
export function recognizedIncome(p, cfg = DEFAULT_CFG) {
  p = normalizeProfile(p);
  if (p.employment === 'self_employed') {
    if (p.se.declaredNet > 0) return num(p.se.declaredNet);
    return num(p.se.avgInflows) * (cfg.seRecognition / 100);
  }
  const i = p.income;
  if (i.basic > 0 || i.fixed > 0) {
    return Math.max(0, num(i.basic) + num(i.fixed) + num(i.variable) * (cfg.varRecognition / 100) - num(i.statutory));
  }
  return Math.max(0, num(i.net)); // only the net pay was readable
}
export function commitments(p) {
  p = normalizeProfile(p);
  const bureau = num(p.credit.commitments); // CCRIS figure, or the figure the SA declared when there is no report
  const payslip = num(p.income.loanDeductions), bank = num(p.bank.unlistedDebits);
  const cash = payslip + bank;
  return { bureau, payslip, bank, cash, total: Math.max(bureau, cash) };
}
const confirmedEff = p => (p.employment === 'self_employed' ? p.tenureMonths >= 24 : !!p.confirmed);

export function knockouts(p) {
  p = normalizeProfile(p);
  const r = [];
  if (p.credit.saa) r.push('Special Attention Account / AKPK / legal record');
  if (p.credit.arrears >= 2) r.push(`${p.credit.arrears >= 3 ? '3+' : '2'} months arrears in the last 12 months`);
  if (p.bank.returned) r.push('Returned (bounced) cheques');
  if (p.bank.gambling) r.push('Gambling or unlicensed lender transactions');
  return r;
}

/* ---------- confidence in the result (how much was actually verified) ---------- */
export function confidence(p) {
  p = normalizeProfile(p);
  let pts = 0;
  const hasPay = p.docs.payslips > 0 || p.employment === 'self_employed';
  if (hasPay) pts += p.docs.payslips >= 3 || p.employment === 'self_employed' ? 2 : 1;
  pts += p.docs.statementMonths >= 3 ? 2 : p.docs.statementMonths >= 1 ? 1 : 0;
  pts += p.credit.verified ? 2 : 0;
  const level = pts >= 5 ? 'High' : pts >= 3 ? 'Medium' : 'Low';
  return { level, pts, max: 6 };
}

/* ---------- credit score (300-850), independent of the car ---------- */
export const PILLARS = [
  { id: 'conduct',    label: 'Payment conduct',        weight: 35, hint: 'Arrears, returned cheques, special-attention records' },
  { id: 'debt',       label: 'Existing debt burden',   weight: 25, hint: 'Monthly commitments compared with income' },
  { id: 'cash',       label: 'Cash flow and savings',  weight: 20, hint: 'Balances, salary credits, money left each month' },
  { id: 'employment', label: 'Employment stability',   weight: 15, hint: 'Confirmed staff, years in service' },
  { id: 'depth',      label: 'Credit history depth',   weight: 5,  hint: 'How established the credit file is' }
];

export function creditScore(p, cfg = DEFAULT_CFG, ov = {}) {
  p = normalizeProfile(p);
  const income = ov.income ?? recognizedIncome(p, cfg);
  const existing = ov.existing ?? commitments(p).total;
  const cr = p.credit, bk = p.bank;
  const dsrNow = income > 0 ? (existing / income) * 100 : 100;

  // conduct
  let conduct = 100;
  const arrears = cr.arrears;
  if (arrears === 1) conduct = 60; else if (arrears === 2) conduct = 25; else if (arrears >= 3) conduct = 10;
  if (cr.verified && !cr.hasHistory) conduct = Math.min(conduct, 65);
  if (!cr.verified) conduct = Math.min(conduct, 85); // not verified: cannot be perfect
  if (cr.ctos >= 300) conduct = conduct * 0.7 + 100 * clamp((cr.ctos - 500) / 250) * 0.3;
  if (bk.returned) conduct -= 35;
  if (bk.gambling) conduct -= 40;
  if (bk.overdraft) conduct -= 10;
  if (cr.bankRefOk === false) conduct -= 15;
  if (cr.saa) conduct = 0;
  conduct = clamp(conduct, 0, 100);

  // debt burden: 100 at <=20% DSR, 0 at >=70%
  const debt = 100 * clamp((70 - dsrNow) / 50);

  // cash flow
  const balScore = bk.present ? 100 * clamp(num(bk.avgBalance) / Math.max(1, income * 2)) : 50;
  const ndiScore = 100 * clamp((income - existing) / 3000);
  const salScore = bk.salaryMatches === true ? 100 : bk.salaryMatches === false ? 30 : 60;
  const cash = clamp(0.4 * balScore + 0.3 * ndiScore + 0.3 * salScore, 0, 100);

  // employment
  let emp;
  const t = num(p.tenureMonths);
  if (p.employment === 'self_employed') emp = 40 + 50 * clamp(t / 36);
  else if (p.employment === 'fresh_grad') emp = (p.confirmed ? 55 : 35) + 20 * clamp(t / 12);
  else emp = (p.confirmed ? 60 : 35) + 40 * clamp(t / 24);
  if (bk.salaryMatches === false && p.employment !== 'self_employed') emp -= 15;
  emp = clamp(emp, 0, 100);

  // depth
  let depth = 50;
  if (cr.verified) depth = cr.hasHistory ? clamp(55 + 7 * Math.min(6, num(cr.facilities)) + Math.min(20, num(cr.accountAgeMonths) / 6), 0, 100) : 25;
  else if (cr.accountAgeMonths > 0) depth = clamp(50 + Math.min(30, cr.accountAgeMonths / 6), 0, 100);
  depth = clamp(depth, 0, 100);

  const pillars = { conduct: round(conduct), debt: round(debt), cash: round(cash), employment: round(emp), depth: round(depth) };
  const composite = PILLARS.reduce((s, k) => s + (pillars[k.id] * k.weight) / 100, 0);
  let score = 300 + 550 * Math.pow(composite / 100, 1.15);
  const caps = [];
  if (cr.saa) caps.push(520);
  if (arrears >= 3) caps.push(540); else if (arrears === 2) caps.push(610);
  if (bk.returned || bk.gambling) caps.push(640);
  if (caps.length) score = Math.min(score, ...caps);
  score = Math.round(clamp(score, 300, 850));
  return { score, band: bandOf(score), pillars, composite: round(composite, 1), confidence: confidence(p), capped: caps.length > 0 };
}

/* ---------- approval chance for one loan ---------- */
const tierFor = (prob, knock) => (knock || prob <= 15 ? 'High risk' : prob >= 80 ? 'High' : prob >= 55 ? 'Moderate' : 'Borderline');
const knockoutProb = dsr => round(5 + 10 * clamp((80 - dsr) / 40));

export function approval(p, loan, cfg = DEFAULT_CFG, ov = {}) {
  p = normalizeProfile(p);
  const income = ov.income ?? recognizedIncome(p, cfg);
  const com = commitments(p);
  const existing = ov.existing ?? com.total;
  const price = num(loan.price), deposit = clamp(num(loan.deposit), 0, price);
  const rate = loan.rate ?? cfg.rate;
  const years = loan.ez ? 9 : num(loan.years) || 9;
  const principal = Math.max(0, price - deposit);
  const margin = price > 0 ? (principal / price) * 100 : 0;
  const std = hpMonthly(principal, rate, years);
  const ez = loan.ez ? hpMonthly(principal, rate, 9) * (1 - cfg.ezReduction / 100) : null;
  const instBank = std;                  // banks do not offer EZ Beli
  const instTC = ez ?? std;

  const dsrBank = income > 0 ? ((existing + instBank) / income) * 100 : 999;
  const ndiBank = income - existing - instBank;
  const dsrTC = income > 0 ? ((existing + instTC) / income) * 100 : 999;
  const ndiTC = income - existing - instTC;
  const knock = knockouts(p);
  const cr = p.credit, bk = p.bank;
  const conf = confirmedEff(p);

  /* --- banks --- */
  let bankP, bankReason;
  const thinFile = cr.verified && !cr.hasHistory;
  const unconfirmedGrad = p.employment === 'fresh_grad' && !p.confirmed;
  if (knock.length) { bankP = knockoutProb(dsrBank); bankReason = 'Adverse record: manual appeal or a guarantor is needed'; }
  else {
    const high = dsrBank <= cfg.bankComfortDsr && ndiBank >= 1500 && cr.arrears === 0 && conf && !thinFile;
    const moderate = dsrBank <= cfg.bankMaxDsr && ndiBank >= 1200 && cr.arrears <= 1 && !thinFile && !unconfirmedGrad;
    if (high) {
      bankP = 80 + 12 * clamp((cfg.bankComfortDsr - dsrBank) / 25) + 3 * clamp((ndiBank - 1500) / 3000);
      bankReason = 'Inside the bank DSR comfort zone with clean conduct';
    } else if (moderate) {
      bankP = 55 + 24 * clamp((cfg.bankMaxDsr - dsrBank) / Math.max(1, cfg.bankMaxDsr - cfg.bankComfortDsr));
      if (!conf) bankP -= 6;
      if (cr.arrears === 1) bankP -= 5;
      bankReason = dsrBank > cfg.bankComfortDsr ? `DSR above ${cfg.bankComfortDsr}%: depends on the bank's appetite` : 'Conduct or job status keeps it out of the top tier';
    } else {
      bankP = 54 - 34 * clamp((dsrBank - cfg.bankMaxDsr) / 25);
      if (thinFile) bankP = Math.min(bankP, 45);
      if (unconfirmedGrad) bankP = Math.min(bankP, 40);
      if (ndiBank < 1200) bankP = Math.min(bankP, 45 - 20 * clamp((1200 - ndiBank) / 1200));
      const bits = [];
      if (dsrBank > cfg.bankMaxDsr) bits.push(`DSR above ${cfg.bankMaxDsr}%`);
      if (ndiBank < 1200) bits.push('money left each month is under RM1,200');
      if (thinFile) bits.push('thin credit file');
      if (unconfirmedGrad) bits.push('not yet a confirmed staff');
      if (cr.arrears === 1 && dsrBank > cfg.bankComfortDsr) bits.push('1 month arrears');
      bankReason = bits.length ? 'Low: ' + bits.join(', ') : 'Low bank appetite';
    }
    if (margin > cfg.marginMax) {
      bankP -= Math.min(12, (margin - cfg.marginMax) * 1.2);
      bankReason += `; margin ${round(margin)}% is above the usual ${cfg.marginMax}%`;
    }
    if (!cr.verified) { bankP = Math.min(bankP, 90) - 4; bankReason += '; credit report not seen yet'; }
    bankP = clamp(bankP, 16, 95);
  }
  bankP = round(bankP);

  /* --- Toyota Capital --- */
  let tcP, tcReason;
  const useEz = ez !== null;
  const stdDsr = income > 0 ? ((existing + std) / income) * 100 : 999;
  if (knock.length) { tcP = knockoutProb(dsrTC); tcReason = 'Adverse record: manual appeal or a guarantor is needed'; }
  else {
    const clean = cr.arrears === 0;
    const eff = useEz ? Math.min(stdDsr, dsrTC + 5) : stdDsr;   // EZ Beli threshold is 5 points tighter
    const dsrOk = stdDsr <= cfg.tcDsr || (useEz && dsrTC <= cfg.tcDsr - 5);
    const strongBalance = num(bk.avgBalance) >= 3 * instTC || num(bk.avgBalance) >= 5000;
    if (dsrOk && ndiTC >= 1000 && clean) {
      tcP = 80 + 12 * clamp((cfg.tcDsr - eff) / 30) + 3 * clamp((ndiTC - 1000) / 3000);
      tcReason = useEz ? 'Qualifies on the EZ Beli initial instalment with clean conduct' : 'Inside the Toyota Capital DSR band with clean conduct';
    } else if (eff <= cfg.tcMaxDsr && ndiTC >= 700 && cr.arrears <= 1) {
      tcP = 60 + 19 * clamp((cfg.tcMaxDsr - eff) / Math.max(1, cfg.tcMaxDsr - cfg.tcDsr));
      if (!strongBalance) tcP -= 6;
      if (!clean) tcP -= 5;
      tcReason = strongBalance ? `DSR ${cfg.tcDsr}-${cfg.tcMaxDsr}% supported by a healthy bank balance` : `DSR ${cfg.tcDsr}-${cfg.tcMaxDsr}%: needs a guarantor or a stronger balance`;
    } else {
      tcP = 59 - 39 * clamp((eff - cfg.tcMaxDsr) / 20);
      if (ndiTC < 1000) tcP = Math.min(tcP, 50 - 20 * clamp((1000 - ndiTC) / 1000));
      tcReason = eff > cfg.tcMaxDsr ? `Low: DSR above ${cfg.tcMaxDsr}%` : 'Low: thin money left each month';
    }
    if (!cr.verified) { tcP = Math.min(tcP, 90) - 3; tcReason += '; credit report not seen yet'; }
    tcP = clamp(tcP, 16, 95);
  }
  tcP = round(tcP);

  const best = tcP > bankP ? { route: 'toyota', prob: tcP } : { route: 'bank', prob: bankP };
  return {
    income, existing, commitments: com, principal, margin, years, rate, price, deposit,
    standardInstalment: std, ezInstalment: ez, instalmentTC: instTC,
    bank: { prob: bankP, tier: tierFor(bankP, knock.length > 0), reason: bankReason, dsr: dsrBank, ndi: ndiBank, instalment: instBank },
    toyota: { prob: tcP, tier: tierFor(tcP, knock.length > 0), reason: tcReason, dsr: dsrTC, ndi: ndiTC, instalment: instTC },
    best, knock,
    flags: redFlags(p)
  };
}

export function redFlags(p) {
  p = normalizeProfile(p);
  const f = [];
  if (p.bank.returned) f.push('Returned cheques found in the bank statement');
  if (p.bank.gambling) f.push('Gambling or unlicensed lender transactions found');
  if (p.bank.overdraft) f.push('Overdraft or near-zero balances');
  if (p.bank.salaryMatches === false && p.employment !== 'self_employed') f.push('Salary credited does not match the payslip net pay');
  if (p.credit.saa) f.push('Special Attention Account / AKPK / legal record');
  if (p.credit.arrears >= 1) f.push(`${p.credit.arrears >= 3 ? '3+' : p.credit.arrears} month(s) arrears in the last 12 months`);
  if (p.credit.bankRefOk === false) f.push('Bank reference is not satisfactory');
  return f;
}

/* ---------- what-if search helpers ---------- */
const stepUp = (v, step) => Math.ceil(v / step) * step;
const maxProb = r => r.best.prob;

function findDeposit(p, loan, cfg, target, which) {
  // smallest deposit (RM500 steps) up to 50% of price that reaches the target on a route
  const cap = loan.price * 0.5;
  for (let d = stepUp(Math.max(loan.deposit, 0) + 1, 500); d <= cap; d += 500) {
    const r = approval(p, { ...loan, deposit: d }, cfg);
    const v = which === 'bank' ? r.bank.prob : which === 'toyota' ? r.toyota.prob : r.best.prob;
    if (v >= target) return { deposit: d, result: r };
  }
  return null;
}
function findExtraIncome(p, loan, cfg, target, which) {
  const base = approval(p, loan, cfg);
  for (let extra = 250; extra <= 12000; extra += 250) {
    const r = approval(p, loan, cfg, { income: base.income + extra });
    const v = which === 'bank' ? r.bank.prob : which === 'toyota' ? r.toyota.prob : r.best.prob;
    if (v >= target) return { extra, result: r };
  }
  return null;
}
function findCommitmentCut(p, loan, cfg, target) {
  const base = approval(p, loan, cfg);
  for (let cut = 50; cut <= base.existing; cut += 50) {
    const r = approval(p, loan, cfg, { existing: Math.max(0, base.existing - cut) });
    if (r.best.prob >= target) return { cut, result: r };
  }
  return null;
}

/* highest car price that still reaches the target with the same deposit % and tenure */
export function maxPriceFor(p, loan, cfg, target = cfg.targetProb) {
  const pct = loan.price > 0 ? loan.deposit / loan.price : 0.1;
  let lo = 20000, hi = 600000, ok = 0;
  const probe = price => approval(p, { ...loan, price, deposit: price * pct }, cfg).best.prob >= target;
  if (!probe(lo)) return 0;
  for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (probe(mid)) { ok = mid; lo = mid; } else hi = mid; }
  return Math.floor(ok / 500) * 500;
}

/* variants from the price list that fit (same deposit %, same tenure) */
export function variantsWithin(p, loan, cfg, byGrade, limit = 4) {
  const pct = loan.price > 0 ? loan.deposit / loan.price : 0.1;
  const out = [];
  for (const [name, price] of Object.entries(byGrade || {})) {
    if (!(price > 0) || price === loan.price) continue;
    const r = approval(p, { ...loan, price, deposit: price * pct }, cfg);
    out.push({ name, price, prob: r.best.prob, route: r.best.route, instalment: r.instalmentTC });
  }
  const fits = out.filter(v => v.prob >= cfg.targetProb && v.price <= loan.price * 0.97).sort((a, b) => b.price - a.price);
  return fits.slice(0, limit);
}

/* ---------- recommendations ---------- */
const rm = v => 'RM' + Math.round(v).toLocaleString('en-MY');
const pair = r => ({ bank: r.bank.prob, toyota: r.toyota.prob });
const routeName = k => (k === 'toyota' ? 'Toyota Capital' : 'local banks');

export function recommend(p, loan, cfg = DEFAULT_CFG, prices = {}) {
  p = normalizeProfile(p);
  const base = approval(p, loan, cfg);
  const target = cfg.targetProb;
  const before = pair(base);
  const actions = [];
  const push = a => actions.push(a);
  const act = (id, impact, title, detail, r, extra = {}) => push({ id, impact, title, detail, before, after: r ? pair(r) : null, ...extra });

  if (base.knock.length) {
    act('guarantor', 'high', 'Bring a guarantor with a clean credit record',
      `This profile has an adverse record (${base.knock.join('; ')}), which limits the approval chance to 15% at best. A guarantor with a clean credit record plus a manual appeal is the realistic route.`);
    if (p.credit.arrears >= 1 || p.credit.saa) act('regularise', 'medium', 'Clear the arrears, then re-apply',
      'Settle all overdue instalments and keep 6 to 12 months of clean payment history before applying again.');
    if (p.bank.returned) act('cheque', 'medium', 'Stop returned cheques and insufficient funds',
      'Keep enough balance for every auto-debit and cheque. Banks look for this in the last 6 months.');
    if (p.bank.gambling) act('gambling', 'medium', 'Avoid gambling-related transactions',
      'Underwriters check the last 3 to 6 months of statements for these. Stop them well before applying.');
    return finish(actions);
  }

  const below = k => before[k] < target;
  const anyBelow = below('bank') || below('toyota');

  if (anyBelow) {
    // deposit: one candidate per route that is below target
    const seen = new Set();
    for (const k of ['bank', 'toyota']) {
      if (!below(k)) continue;
      const f = findDeposit(p, loan, cfg, target, k);
      if (!f || seen.has(f.deposit)) continue;
      seen.add(f.deposit);
      const extra = f.deposit - loan.deposit;
      act('deposit-' + k, extra <= loan.price * 0.1 ? 'high' : 'medium', `Increase the deposit by ${rm(extra)}`,
        `A total deposit of ${rm(f.deposit)} brings the instalment to ${rm(f.result.standardInstalment)} a month and ${routeName(k)} to ${f.result[k].prob}%.`,
        f.result, { apply: { deposit: f.deposit }, gain: f.result[k].prob - before[k] });
    }
    // longer tenure
    if (!loan.ez && loan.years < 9) {
      const r = approval(p, { ...loan, years: 9 }, cfg);
      if (r.bank.prob > before.bank || r.toyota.prob > before.toyota) act('tenure', Math.max(r.bank.prob, r.toyota.prob) >= target ? 'high' : 'medium',
        'Extend the tenure to 9 years',
        `The instalment drops to ${rm(r.standardInstalment)} a month (${rm(base.standardInstalment - r.standardInstalment)} less). Total interest is higher, so compare with a bigger deposit.`,
        r, { apply: { years: 9 } });
    }
    // EZ Beli
    if (!loan.ez && below('toyota')) {
      const r = approval(p, { ...loan, ez: true, years: 9 }, cfg);
      if (r.toyota.prob > before.toyota) act('ez', r.toyota.prob >= target ? 'high' : 'medium', 'Use Toyota Capital EZ Beli',
        `The initial instalment is about ${rm(r.ezInstalment)} a month instead of ${rm(base.standardInstalment)}. Confirm that it is available for this model with Toyota Capital.`,
        r, { apply: { ez: true, years: 9 } });
    }
    // reduce commitments
    if (base.existing > 0) {
      const c = findCommitmentCut(p, loan, cfg, target);
      if (c) act('settle', 'medium', `Reduce monthly commitments by ${rm(c.cut)}`,
        `Settle or refinance a personal loan, card balance or BNPL worth ${rm(c.cut)} a month in repayments. The car and deposit stay the same.`, c.result);
    }
    // co-applicant
    const co = findExtraIncome(p, loan, cfg, target, 'best');
    if (co && base.best.prob < 70) act('coapplicant', 'high', 'Apply with a co-applicant or guarantor',
      `A co-applicant adding about ${rm(co.extra)} of net monthly income (after their own commitments) lifts the best route to ${co.result.best.prob}%.`, co.result);
    // cheaper variant
    const fits = variantsWithin(p, loan, cfg, prices, 3);
    if (fits.length) {
      const f = fits[0];
      const dep = Math.round((f.price * (loan.deposit / loan.price)) / 100) * 100;
      const r = approval(p, { ...loan, price: f.price, deposit: dep }, cfg);
      act('variant', 'medium', `Consider ${f.name} (${rm(f.price)})`,
        `Same deposit percentage and tenure: instalment about ${rm(r.instalmentTC)} a month, ${routeName(r.best.route)} at ${r.best.prob}%.`,
        r, { apply: { price: f.price, deposit: dep, name: f.name } });
    }
  }

  /* quality and documentation actions */
  if (!p.credit.verified) act('ccris', 'medium', 'Get your credit report before applying',
    'The banks will see it anyway. Checking first lets you fix arrears or wrong entries early, and this screening becomes more accurate with it.');
  if (p.credit.verified && !p.credit.hasHistory) act('thin', 'medium', 'Build a credit record or go through Toyota Capital',
    'Banks treat a thin file as higher risk. Toyota Capital is usually more open to clean first-time borrowers. A small card used and fully paid for 6 months also helps.');
  if (p.employment !== 'self_employed' && !p.confirmed) act('confirm', 'medium', 'Wait for staff confirmation, or add a guarantor',
    'Probation and contract staff are rated lower. A confirmation letter changes the outcome the most.');
  if (p.bank.salaryMatches === false && p.employment !== 'self_employed') act('salarymismatch', 'medium', 'Explain the salary that does not match',
    'The amount credited differs from the payslip net pay. Ask HR for a salary confirmation letter, or send the account where the salary really goes.');
  if (p.employment === 'self_employed') act('se-docs', 'medium', 'Prepare business proof',
    'SSM profile, latest Form B or BE with tax receipt, 6 months of business and personal statements, and EPF statements if available.');
  if (p.bank.gambling) act('gambling', 'medium', 'Avoid gambling-related transactions',
    'Underwriters check the last 3 to 6 months of statements for these. Stop them well before applying.');
  if (p.bank.overdraft) act('balance', 'low', 'Keep a healthier month-end balance',
    'Near-zero or negative balances worry underwriters. Keep at least 2 to 3 instalments in the account for the next few months.');
  if (p.credit.arrears === 1) act('arrears1', 'medium', 'Keep the next 6 months free of late payments',
    'One month of arrears in the last 12 months is a visible mark. Set auto-debit for every loan and card.');
  if (p.employment !== 'self_employed' && p.docs.payslips < 3) act('payslips', 'low', 'Prepare 3 months of payslips',
    'Lenders ask for the latest 3 months. Add the EA form if there is overtime, commission or bonus so it is counted.');
  if (p.docs.statementMonths < 3) act('statements', 'low', 'Prepare 3 to 6 months of bank statements',
    'Use the account where the salary is credited. Pages must be complete, with the balance column visible.');
  if (base.margin > cfg.marginMax) act('margin', 'low', `Aim for a deposit of at least ${100 - cfg.marginMax}%`,
    `Most banks finance up to about ${cfg.marginMax}% of the price. This setup finances ${round(base.margin)}%.`);

  if (!anyBelow && !actions.some(a => a.impact !== 'low')) {
    act('ready', 'low', 'Profile is strong: submit with complete documents',
      'Both routes are at or above the target. Send payslips, statements and IC together to avoid back-and-forth.');
  }
  return finish(actions);
}

function finish(actions) {
  const order = { high: 0, medium: 1, low: 2 };
  const gain = a => (a.after ? Math.max(a.after.bank - a.before.bank, a.after.toyota - a.before.toyota) : -1);
  return actions.sort((a, b) => order[a.impact] - order[b.impact] || gain(b) - gain(a));
}

/* ---------- route advice (one sentence) ---------- */
export function routeAdvice(r) {
  const b = r.bank.prob, t = r.toyota.prob;
  if (r.knock.length) return 'Both routes need a guarantor or a manual appeal.';
  if (b >= 80 && b >= t - 5) return 'Apply to the banks first (lower rates), with Toyota Capital as the backup.';
  if (t >= 80 && t > b + 5) return 'Go through Toyota Capital first; the banks are less likely at this setup.';
  if (b >= 55 || t >= 55) return t > b ? 'Toyota Capital is the better first try. Improve the setup below before submitting.' : 'Try the banks first, but improve the setup below before submitting.';
  return 'Do not submit yet. Change the setup first, or bring a guarantor.';
}

/* ---------- everything the UI needs in one call ---------- */
export function evaluate(p, loan, cfg = DEFAULT_CFG, prices = {}) {
  const ap = approval(p, loan, cfg);
  return { approval: ap, score: creditScore(p, cfg), actions: recommend(p, loan, cfg, prices), advice: routeAdvice(ap),
    budget: maxPriceFor(p, loan, cfg), alternatives: variantsWithin(p, loan, cfg, prices, 3) };
}
