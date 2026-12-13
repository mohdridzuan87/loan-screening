/* Runs the real document pipeline (pdf.js -> lines -> parsers) in Node over the generated sample PDFs. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from '../js/extract.js';
import { analyse, classifyPage, moneyTokens, findDate, parseBankRef } from '../js/parse.js';
import { additionalIncome } from '../js/scoring.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const samples = path.join(here, '..', 'samples');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('  ok', m); };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (got ${a}, want ${b} ±${tol})`);

async function pagesOf(name) {
  const buf = fs.readFileSync(path.join(samples, name));
  const file = new File([buf], name, { type: 'application/pdf' });
  return readFile(file, {});
}

/* ---- unit: number / date helpers ---- */
console.log('helpers');
ok(moneyTokens('SALARY 1,234.50 CR 9,999.00').length === 2, 'two money tokens');
ok(moneyTokens('1,234.50+')[0].sfx === '+', 'plus suffix');
ok(moneyTokens('RM 4,850.00')[0].v === 4850, 'RM prefix');
ok(moneyTokens('Page 3 of 4 ref 12345')[0] === undefined, 'no money in plain integers');
const d = findDate('15/03/2023'); ok(d && d.y === 2023 && d.m === 3 && d.d === 15, 'dd/mm/yyyy');
const d2 = findDate('15 Mar 2023'); ok(d2 && d2.y === 2023 && d2.m === 3, 'dd Mon yyyy');

/* ---- single-doc classification ---- */
console.log('classification');
const ex = JSON.parse(fs.readFileSync(path.join(samples, 'expected.json'), 'utf8'));
const files = { sep: 'payslip-sep.pdf', oct: 'payslip-oct.pdf', nov: 'payslip-nov.pdf', st: 'bank-statement-3-months.pdf', st2: 'bank-statement-debit-credit.pdf', cr: 'ccris-report.pdf', br: 'bank-reference.pdf', all: 'combined-sample.pdf' };
const P = {};
for (const [k, f] of Object.entries(files)) P[k] = await pagesOf(f);
ok(P.sep.every(p => p.via === 'text' && p.lines.length > 5), 'payslip has a text layer');
ok(classifyPage(P.sep[0]).type === 'payslip', 'payslip classified');
ok(P.st.every(p => classifyPage(p).type === 'statement'), 'statement classified');
ok(P.st2.every(p => classifyPage(p).type === 'statement'), 'debit/credit statement classified');
ok(P.cr.some(p => classifyPage(p).type === 'ccris'), 'ccris classified');
ok(P.br.some(p => classifyPage(p).type === 'bankref'), 'bank reference classified');
ok(P.all.length === 6, 'combined has 6 pages');
const types = P.all.map(p => classifyPage(p).type).join(',');
console.log('   combined page types:', types);
ok(types === 'payslip,payslip,payslip,statement,ccris,bankref', 'combined page types in order');

/* ---- payslips ---- */
console.log('payslips');
const a = analyse([...P.sep, ...P.oct, ...P.nov]);
ok(a.slips.length === 3, '3 payslips read');
a.slips.forEach((s, i) => {
  const e = ex.slips[i];
  near(s.basic, e.basic, 0.01, `slip ${i + 1} basic`);
  near(s.net, e.net, 0.01, `slip ${i + 1} net`);
  near(s.epf, e.epf, 0.01, `slip ${i + 1} epf`);
  near(s.pcb, e.pcb, 0.01, `slip ${i + 1} pcb`);
  near(s.loan, e.angkasa, 0.01, `slip ${i + 1} loan deduction`);
  near(s.var, e.ot, 0.01, `slip ${i + 1} overtime`);
  near(s.fixed, e.transport, 0.01, `slip ${i + 1} fixed allowance`);
});
console.log('   months:', a.slips.map(s => s.month && s.month.y + '-' + s.month.m).join(', '));
ok(a.slips.every(s => s.month && s.month.y === 2026), 'payslip months read');
ok(a.profile.income.basic === 3800, 'profile basic 3800');
ok(a.profile.income.loanDeductions === 350, 'profile loan deduction 350');
near(a.profile.income.variable, (380 + 520 + 450) / 3, 1, 'profile variable = 3-month average');
ok(a.profile.confirmed === true, 'confirmed status read');
ok(a.profile.tenureMonths === 44, `tenure 44 months, joined 15/03/2023 to Nov 2026 (${a.profile.tenureMonths})`);

/* ---- statements ---- */
console.log('bank statements');
const s1 = analyse([...P.sep, ...P.oct, ...P.nov, ...P.st]);
const st = s1.statement;
console.log('   ', JSON.stringify({ rows: st.rows, months: st.months, bank: st.bank, avg: st.avgBalance, min: st.minBalance, credits: st.avgCredits, unlisted: st.unlistedDebits, sal: st.salaryMatches, q: st.quality }));
ok(st.present && st.months === 3, '3 statement months');
ok(st.bank === 'Sample Bank' || st.bank === '', 'bank name not invented');
ok(st.salaryMatches === true, 'salary credits match payslip net pay');
ok(st.salaryRows.length === 3 && st.salaryRows.every(r => r.labelled), '3 labelled salary credits');
ok(st.unlistedDebits >= 700 && st.unlistedDebits <= 1300, `recurring debits found (${st.unlistedDebits}), expect ~612 HP + ~120 BNPL + card`);
ok(st.recurring.some(r => r.kind === 'loan' && Math.abs(r.amount - 612) < 1), 'HP repayment 612 detected');
ok(st.recurring.some(r => r.kind === 'bnpl'), 'BNPL detected');
ok(st.recurring.some(r => r.kind === 'card'), 'credit card payment detected');
ok(!st.returned.length && !st.gambling.length && !st.overdraft, 'no returned cheque / gambling / overdraft');
ok(st.quality >= 0.9, `directions resolved (${st.quality})`);

console.log('debit/credit column statement');
const s2 = analyse([...P.st2]).statement;
console.log('   ', JSON.stringify({ rows: s2.rows, months: s2.months, avg: s2.avgBalance, min: s2.minBalance, credits: s2.avgCredits, q: s2.quality, byBal: s2.byBalance }));
ok(s2.present && s2.rows === 6, `6 rows read (${s2.rows})`);
ok(s2.quality >= 0.9, `directions resolved from balance delta (${s2.quality})`);
ok(s2.avgCredits > 3000, `credits found (${s2.avgCredits})`);

/* ---- credit report + bank reference ---- */
console.log('credit report');
const c = analyse([...P.cr, ...P.br]);
const cr = c.credit;
console.log('   ', JSON.stringify({ ver: cr.verified, fac: cr.facilities, com: cr.commitments, arr: cr.arrears, found: cr.arrearsFound, saa: cr.saa, unsure: cr.saaUnsure, ref: cr.bankRef, ok: cr.bankRefOk, age: cr.accountAgeMonths }));
ok(cr.verified, 'credit report recognised');
ok(cr.facilities === 3, `3 facilities (${cr.facilities})`);
near(cr.commitments, 612 + 350 + Math.round(2400 * 0.05), 2, 'commitments = HP 612 + PF 350 + 5% card outstanding');
ok(cr.arrears === 0 && cr.arrearsFound, 'no arrears');
ok(!cr.saa && !cr.saaUnsure, 'no special attention / AKPK / legal');
ok(cr.bankRef && cr.bankRefOk === true, 'bank reference satisfactory');
ok(cr.accountAgeMonths >= 100, `account age (${cr.accountAgeMonths} months)`);


/* ---- bank reference: existing commitments and additional income ---- */
console.log('bank reference');
const br = parseBankRef(P.br.map(p => ({ ...p, type: 'bankref' })));
ok(br.commitRows.length === 2 && br.commitments === 732, `commitments read from the facility table (${br.commitments})`);
ok(br.commitRows.some(r => r.amount === 612) && br.commitRows.some(r => r.amount === 120), 'hire purchase 612 and card minimum 120');
ok(br.additional === 800 && br.addRows.length === 1, `additional income read (${br.additional})`);
const line = (...l) => [{ file: 'x.pdf', pageNo: 1, via: 'text', lines: l, text: l.join('\n'), type: 'bankref' }];
const t1 = parseBankRef(line('Housing Loan - Monthly Instalment : RM 1,850.00', 'Hire Purchase Loan monthly instalment RM 640.00 (outstanding RM 30,000.00)', 'Rental income RM 1,200.00 per month'));
ok(t1.commitments === 2490 && t1.additional === 1200, `one line per facility (${t1.commitments}, ${t1.additional})`);
const t2 = parseBankRef(line('Total monthly commitments: RM 3,000.00', 'Housing Loan monthly instalment RM 1,850.00', 'Commission income RM 6,000.00 per year'));
ok(t2.commitments === 3000, 'a stated total is not lower than the rows');
near(t2.additional, 500, 0.01, 'a yearly amount is turned into a monthly one');
const t3 = parseBankRef(line('Ansuran bulanan pembiayaan rumah RM 1,100.00', 'Pendapatan tambahan RM 700.00'));
ok(t3.commitments === 1100 && t3.additional === 700, 'Bahasa Malaysia labels');
const t4 = parseBankRef(line('The conduct of the account has been satisfactory.', 'Average balance RM 4,850.00'));
ok(!t4.found, 'a plain reference letter gives no commitments or income');

/* the combined sample: the commitments in the letter are lower than the credit report, so the credit report figure stays; the rental income is seen in the statement */
const ab = analyse(P.all), pb = ab.profile;
ok(pb.credit.commitments === 1082, `commitments: highest of report and letter (${pb.credit.commitments})`);
ok(pb.income.additional === 800, 'additional income read from the letter');
ok(pb.bank.otherCredits.length >= 3 && pb.bank.otherCredits.every(c => c.a > 0 && c.m > 202600 && !('desc' in c)), 'other credits kept as amounts only');
const aiSample = additionalIncome(pb);
ok(aiSample.traced && aiSample.hits === 3 && aiSample.valid, `rental income traced in the statement (${aiSample.hits} of ${aiSample.months} months)`);
ok(ab.notes.some(n => /additional income of RM800/.test(n) && /counted/.test(n)), 'a note says the additional income is counted');
ok(!ab.profile.bank.otherCredits.some(c => c.a > 3000), 'the salary credit is not in the other credits');
// no statement: the same letter is not enough on its own
const nb = analyse([...P.cr, ...P.br]);
ok(nb.profile.income.additional === 800 && additionalIncome(nb.profile).valid === false, 'letter without a statement: not counted until proof');
ok(nb.notes.some(n => /counted only if the customer can show proof/.test(n)), 'a note asks for proof');
// forcing a file to be a bank reference (the Add bank reference button)
const forced = analyse(P.br.map(p => ({ ...p, text: p.text.replace(/bank reference/ig, 'letter') })), { types: { 0: 'bankref' } });
ok(forced.profile.docs.bankRef && forced.bankRef.commitments === 732, 'a page marked as bank reference is read as one');

/* ---- one combined PDF ---- */
console.log('combined PDF');
const all = analyse(P.all);
const p = all.profile;
console.log('   ', all.notes.join(' | '));
ok(all.slips.length === 3 && p.income.basic === 3800, 'combined: payslips');
ok(all.statement.present, 'combined: statement');
ok(p.credit.verified && p.docs.bankRef, 'combined: credit + bank reference');
ok(p.docs.payslips === 3 && p.docs.statementMonths >= 1, 'combined: doc counts');

/* ---- negative cases: junk must not crash ---- */
console.log('robustness');
const junk = analyse([{ file: 'x.pdf', pageNo: 1, via: 'text', lines: ['Hello world', 'Nothing useful here'], text: 'Hello world\nNothing useful here' }]);
ok(junk.slips.length === 0 && !junk.statement.present && !junk.credit.verified, 'junk page produces nothing');
const empty = analyse([]);
ok(empty.profile && empty.notes.length === 0, 'empty input is fine');

if (fails) { console.error(`\n${fails} FAILED`); process.exit(1); }
console.log('\nOK parse');
