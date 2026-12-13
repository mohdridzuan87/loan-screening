import { approval, creditScore, recommend, evaluate, hpMonthly, depositEffect, emptyProfile, maxPriceFor, bandOf, DEFAULT_CFG as C } from '../js/scoring.js';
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

/* ---- DSR limits by lender (Dec 2026): conservative banks 50/60/65, flexible banks 55/65/70, Toyota Capital 60/70/75 (80 case by case) ---- */
const atDsr = (dsr, inc = 5000, pct = 10) => {
  const inst = (inc * dsr) / 100, principal = (inst * 108) / (1 + 0.025 * 9), price = principal / (1 - pct / 100);
  return approval(strong, { price, deposit: price - principal, years: 9 }, C, { income: inc, existing: 0 });
};
const cons = r => r.bank.types.find(t => t.id === 'cons'), flex = r => r.bank.types.find(t => t.id === 'flex');
assert.ok(cons(atDsr(48)).prob >= 80 && flex(atDsr(48)).prob >= 80, 'DSR 48 is healthy for every lender');
assert.ok(flex(atDsr(53)).prob >= 80 && cons(atDsr(53)).prob < 80, 'DSR 53: flexible banks healthy, conservative banks not');
assert.ok(flex(atDsr(58)).prob < 80 && atDsr(58).toyota.prob >= 80, 'DSR 58: Toyota Capital still healthy (below 60)');
assert.match(cons(atDsr(63)).reason, /high commitment/, 'DSR 63 is high commitment for conservative banks');
assert.ok(cons(atDsr(63)).prob < flex(atDsr(63)).prob, 'flexible banks are kinder than conservative banks at 63');
assert.ok(flex(atDsr(72)).prob <= 54 && /DSR above 70%/.test(flex(atDsr(72)).reason), 'DSR 72 is above every bank limit');
assert.match(atDsr(72).toyota.reason, /high commitment/, 'Toyota Capital calls DSR above 70 high commitment');
assert.ok(atDsr(72).toyota.prob > flex(atDsr(72)).prob, 'only Toyota Capital still has a real chance at 72');
assert.ok(atDsr(78).toyota.prob > atDsr(83).toyota.prob && atDsr(83).toyota.prob <= 30, 'Toyota Capital: case by case up to 80, then very low');
assert.equal(atDsr(53).bank.prob, flex(atDsr(53)).prob, 'the headline bank figure is the better of the two groups');

/* ---- a higher deposit: smaller loan, lower instalment, better terms ---- */
let prev = null;
for (let pct = 0; pct <= 50; pct += 5) {
  const r = approval(mid, { price: 96600, deposit: (96600 * pct) / 100, years: 9 }, C);
  if (prev) { assert.ok(r.bank.prob >= prev.bank.prob && r.toyota.prob >= prev.toyota.prob, `more deposit never lowers the chance (${pct}%)`); assert.ok(r.standardInstalment < prev.standardInstalment && r.bank.dsr < prev.bank.dsr, 'instalment and DSR fall'); }
  prev = r;
}
const m90 = approval(strong, { price: 100000, deposit: 10000, years: 9 }, C), m60 = approval(strong, { price: 100000, deposit: 40000, years: 9 }, C), m100 = approval(strong, { price: 100000, deposit: 0, years: 9 }, C);
assert.equal(m90.ltvBonus, 0, 'no bonus at the usual margin'); assert.equal(m60.ltvBonus, C.ltvBonusMax, 'full bonus 30 points below the usual margin');
assert.deepEqual([m100, m90, approval(strong, { price: 100000, deposit: 20000, years: 9 }, C), m60].map(r => r.terms.tier), ['weak', 'standard', 'good', 'strong'], 'terms tier follows the loan share');
assert.ok(m60.terms.monthlySaving > 0 && Math.abs(m60.terms.monthlySaving - (hpMonthly(m60.principal, 2.5, 9) - hpMonthly(m60.principal, 2.4, 9))) < 0.01, 'example saving for a rate 0.1% lower');
assert.equal(approval(strong, { price: 100000, deposit: 40000, years: 9 }, { ...C, ltvBonusMax: 0 }).ltvBonus, 0, 'bonus can be switched off in Settings');
const eff = depositEffect(m60, m100);
assert.ok(eff.vs.loan === 40000 && eff.vs.inst > 0 && eff.vs.dsrBank > 0 && eff.vs.bank >= 0, 'depositEffect compares with the original setup');
assert.ok(Math.abs(eff.perStep - hpMonthly(5000, 2.5, 9)) < 0.01, 'every RM5,000 of deposit');
// the plan: when below target, the deposit step explains all three effects
const low = recommend(mid, { price: 96600, deposit: 0, years: 9 }, C, prices).filter(a => a.id.startsWith('deposit'));
assert.ok(low.length >= 1 && /less risk for the lender/.test(low[0].detail) && /DSR falls from/.test(low[0].detail) && /better rate/.test(low[0].detail), 'plan: bigger deposit step names smaller loan, lower DSR and better terms');
// already at the target with a thin deposit: a bigger deposit is still offered as good practice
const thin = recommend(strong, { price: 96600, deposit: 9660, years: 9 }, C, prices);
assert.ok(thin.some(a => a.id === 'deposit-terms' && a.impact === 'low' && a.apply.deposit > 9660), 'plan: offered even when already approved');
console.log('OK deposit and DSR limits');

/* ---- additional income: counted only with proof, or when the same credit is seen in the bank statement ---- */
import { additionalIncome, recognizedIncome } from '../js/scoring.js';
const salaried = (extra = {}, bank = {}) => mk({ tenureMonths: 36, income: { basic: 4000, fixed: 200, variable: 0, statutory: 600, loanDeductions: 0, ...extra }, bank: { present: true, months: 3, avgBalance: 6000, minBalance: 2000, salaryMatches: true, unlistedDebits: 0, ...bank }, credit: { verified: true, hasHistory: true, commitments: 500, facilities: 2 }, docs: { payslips: 3, statementMonths: 3, credit: true } });
const rental = [{ m: 202610, a: 800, k: 1 }, { m: 202611, a: 800, k: 1 }, { m: 202612, a: 800, k: 1 }];
const base0 = salaried(), notValid = salaried({ additional: 1000 }), withProof = salaried({ additional: 1000, additionalProof: true }), traced = salaried({ additional: 800 }, { otherCredits: rental });
assert.equal(additionalIncome(notValid, C).valid, false, 'additional income with no proof and no credits is not valid');
assert.equal(Math.round(recognizedIncome(notValid, C)), Math.round(recognizedIncome(base0, C)), 'not valid: income unchanged');
assert.equal(additionalIncome(withProof, C).valid, true, 'proof makes it valid');
assert.equal(Math.round(recognizedIncome(withProof, C) - recognizedIncome(base0, C)), Math.round(1000 * C.addRecognition / 100), 'proof: counted at the recognition share');
const t = additionalIncome(traced, C);
assert.ok(t.valid && t.traced && t.hits === 3 && !t.proof, 'matching credits in 3 of 3 months make it valid without proof');
// a similar credit in only one of three months is not a pattern; two of three is
const once = salaried({ additional: 800 }, { otherCredits: [rental[0]] }), twice = salaried({ additional: 800 }, { otherCredits: rental.slice(0, 2) });
assert.equal(additionalIncome(once, C).traced, false, 'seen in 1 of 3 months: not enough');
assert.equal(additionalIncome(twice, C).traced, true, 'seen in 2 of 3 months: enough');
// credits of a different size do not count; a credit of about the same size does, named or not
const other = salaried({ additional: 800 }, { otherCredits: [{ m: 202610, a: 150, k: 0 }, { m: 202611, a: 300, k: 0 }, { m: 202612, a: 2400, k: 0 }] });
assert.equal(additionalIncome(other, C).traced, false, 'credits of other sizes do not prove it');
const unnamed = salaried({ additional: 800 }, { otherCredits: [{ m: 202610, a: 760, k: 0 }, { m: 202611, a: 830, k: 0 }, { m: 202612, a: 800, k: 0 }] });
assert.equal(additionalIncome(unnamed, C).traced, true, 'similar credits count even without a description');
// no bank statement: only proof can validate it
const noBank = salaried({ additional: 800 }, { present: false, otherCredits: rental });
assert.equal(additionalIncome(noBank, C).valid, false, 'no statement supplied: not traced');
// DSR and approval follow the counted income only
const loanX = { price: 96600, deposit: 5000, years: 9 };
assert.equal(approval(notValid, loanX, C).income, approval(base0, loanX, C).income, 'approval ignores additional income that is not valid');
assert.ok(approval(withProof, loanX, C).income > approval(base0, loanX, C).income && approval(withProof, loanX, C).bank.dsr < approval(base0, loanX, C).bank.dsr, 'valid additional income raises income and lowers the DSR');
// the plan asks for proof when it is not counted, and asks to bring it when it is only claimed
const planNo = recommend(notValid, loanX, C, prices), planProof = recommend(withProof, loanX, C, prices), planTraced = recommend(traced, loanX, C, prices);
const need = planNo.find(x => x.id === 'add-proof');
assert.ok(need && /not counted yet/i.test(need.detail) && /DSR moves from/.test(need.detail) && need.after, 'plan: show proof of the additional income');
assert.ok(planProof.some(x => x.id === 'add-bring' && x.impact === 'low') && !planProof.some(x => x.id === 'add-proof'), 'plan: bring the proof when only claimed');
assert.ok(!planTraced.some(x => x.id.startsWith('add-')), 'plan: nothing to add when the statement already shows it');
// self-employed: added on top of the recognised business income
const se = mk({ employment: 'self_employed', tenureMonths: 48, se: { avgInflows: 10000 }, income: { additional: 1000, additionalProof: true } });
assert.equal(Math.round(recognizedIncome(se, C)), Math.round(10000 * C.seRecognition / 100 + 1000 * C.addRecognition / 100), 'self-employed: additional income is added');
// a profile saved before this field existed still works
const old = { employment: 'salaried', tenureMonths: 24, income: { basic: 3000 }, bank: { present: true, months: 3 } };
assert.equal(additionalIncome(old, C).amount, 0, 'old saved profile: no additional income');
console.log('OK additional income');
