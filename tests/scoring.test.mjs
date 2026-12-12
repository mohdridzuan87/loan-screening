import { approval, creditScore, recommend, evaluate, hpMonthly, emptyProfile, maxPriceFor, bandOf, DEFAULT_CFG as C } from '../js/scoring.js';
import assert from 'node:assert/strict';
const prices = JSON.parse((await import('node:fs')).readFileSync(new URL('../data/prices.json', import.meta.url))).byGrade;
const mk = o => { const p = emptyProfile(); for (const k in o) { if (typeof o[k] === 'object' && !Array.isArray(o[k])) Object.assign(p[k], o[k]); else p[k] = o[k]; } return p; };

// flat-rate maths match the Loan Calculator: RM100,000 @2.3% 9y => (100000+100000*.023*9)/108
assert.equal(Math.round(hpMonthly(100000, 2.3, 9)), Math.round((100000 + 100000 * .023 * 9) / 108));
assert.equal(bandOf(744).label, 'Excellent'); assert.equal(bandOf(528).label, 'Poor'); assert.equal(bandOf(650).label, 'Low'); assert.equal(bandOf(651).label, 'Fair');

const strong = mk({ tenureMonths: 60, income: { basic: 6000, fixed: 500, variable: 600, statutory: 1000, loanDeductions: 0 }, bank: { present: true, months: 3, avgBalance: 15000, minBalance: 6000, salaryMatches: true, unlistedDebits: 0 }, credit: { verified: true, hasHistory: true, commitments: 800, facilities: 3 }, docs: { payslips: 3, statementMonths: 3, credit: true } });
const mid = mk({ tenureMonths: 18, income: { basic: 3500, fixed: 200, variable: 0, statutory: 600, loanDeductions: 300 }, bank: { present: true, months: 3, avgBalance: 2500, minBalance: 300, salaryMatches: true, unlistedDebits: 400 }, credit: { verified: true, hasHistory: true, commitments: 0, facilities: 2 }, docs: { payslips: 3, statementMonths: 3, credit: true } });
const bad = mk({ tenureMonths: 10, confirmed: false, income: { basic: 2800, fixed: 0, variable: 0, statutory: 400 }, bank: { present: true, months: 3, avgBalance: 300, minBalance: -50, salaryMatches: false, unlistedDebits: 600, overdraft: true, returned: true }, credit: { verified: true, hasHistory: true, commitments: 900, arrears: 2, facilities: 4 }, docs: { payslips: 2, statementMonths: 3, credit: true } });

const show = (n, p, loan) => { const e = evaluate(p, loan, C, prices); console.log(`\n== ${n}: price ${loan.price} dep ${loan.deposit} ${loan.years}y`); console.log('score', e.score.score, e.score.band.label, JSON.stringify(e.score.pillars), 'conf', e.score.confidence.level);
  console.log('income', Math.round(e.approval.income), 'existing', Math.round(e.approval.existing), 'inst', Math.round(e.approval.standardInstalment), 'DSR bank', e.approval.bank.dsr.toFixed(1), 'NDI', Math.round(e.approval.bank.ndi));
  console.log('bank', e.approval.bank.prob, e.approval.bank.tier, '|', e.approval.bank.reason); console.log('toyota', e.approval.toyota.prob, e.approval.toyota.tier, '|', e.approval.toyota.reason);
  console.log('advice:', e.advice, '| budget', e.budget);
  for (const a of e.actions) console.log(' -', a.impact, a.title, a.before != null ? `(${a.before}->${a.after})` : ''); return e; };

const a = show('strong', strong, { price: 96600, deposit: 9660, years: 9 });
const b = show('mid', mid, { price: 96600, deposit: 5000, years: 9 });
const c = show('bad', bad, { price: 96600, deposit: 5000, years: 9 });
assert.ok(a.score.score > b.score.score && b.score.score > c.score.score, 'score ordering');
assert.ok(a.approval.bank.prob >= 80, 'strong gets bank high');
assert.ok(c.approval.bank.prob <= 20 && c.score.score <= 610, 'bad is knocked out');
assert.ok(a.score.score >= 700 && a.score.score <= 850);
// more deposit never lowers chance
const lo = approval(mid, { price: 96600, deposit: 5000, years: 9 }, C), hi = approval(mid, { price: 96600, deposit: 15000, years: 9 }, C);
assert.ok(hi.best.prob >= lo.best.prob);
// shorter tenure never raises chance
assert.ok(approval(mid, { price: 96600, deposit: 5000, years: 5 }, C).best.prob <= lo.best.prob);
console.log('\nOK scoring');
