// Generates SYNTHETIC sample documents (fake person, fake company, generic "Sample Bank") for testing and the in-app demo.
// Nothing here is a real person, bank statement or credit report.  Run: node scripts/make-samples.mjs
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fs from 'node:fs';
import path from 'node:path';

const out = path.join(import.meta.dirname, '..', 'samples');
fs.mkdirSync(out, { recursive: true });
const fmt = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const grey = rgb(0.4, 0.4, 0.4);

async function newDoc() { const d = await PDFDocument.create(); d.f = await d.embedFont(StandardFonts.Helvetica); d.b = await d.embedFont(StandardFonts.HelveticaBold); return d; }
function page(d) {
  const p = d.addPage([595, 842]);
  p.txt = (t, x, y, o = {}) => p.drawText(String(t), { x, y, size: o.size || 9, font: o.bold ? d.b : d.f, color: o.color || rgb(0, 0, 0) });
  p.right = (t, xr, y, o = {}) => { const s = String(t), w = (o.bold ? d.b : d.f).widthOfTextAtSize(s, o.size || 9); p.txt(s, xr - w, y, o); };
  p.txt('SAMPLE DOCUMENT - FAKE DATA FOR TESTING ONLY', 40, 20, { size: 7, color: grey });
  return p;
}

/* ---------- payslips ---------- */
const slips = [
  { m: 'SEPTEMBER 2026', ot: 380 }, { m: 'OCTOBER 2026', ot: 520 }, { m: 'NOVEMBER 2026', ot: 450 }
].map(s => {
  const basic = 3800, transport = 200, gross = basic + transport + s.ot;
  const epf = Math.round((basic + s.ot) * 0.11 * 100) / 100, socso = 19.75, eis = 7.9, pcb = 45, angkasa = 350;
  const ded = epf + socso + eis + pcb + angkasa;
  return { ...s, basic, transport, gross, epf, socso, eis, pcb, angkasa, ded, net: Math.round((gross - ded) * 100) / 100 };
});
async function payslip(d, s) {
  const p = page(d);
  p.txt('SAMPLE ENTERPRISE SDN BHD', 40, 790, { size: 13, bold: true });
  p.txt('PAYSLIP / SLIP GAJI', 40, 772, { size: 10, bold: true });
  p.txt('Employee Name : SAMPLE CUSTOMER', 40, 745); p.txt('Month / Bulan : ' + s.m, 330, 745);
  p.txt('Department : SALES', 40, 731); p.txt('Date Joined : 15/03/2023', 330, 731);
  p.txt('Position : EXECUTIVE', 40, 717); p.txt('Status : CONFIRMED', 330, 717);
  p.txt('EARNINGS / PENDAPATAN', 40, 690, { bold: true }); p.txt('DEDUCTIONS / POTONGAN', 310, 690, { bold: true });
  const L = [['Basic Salary', s.basic], ['Transport Allowance', s.transport], ['Overtime', s.ot]];
  const R = [['EPF (Employee) 11%', s.epf], ['SOCSO', s.socso], ['EIS', s.eis], ['PCB / MTD', s.pcb], ['Angkasa Loan', s.angkasa]];
  let y = 672; L.forEach(([a, b]) => { p.txt(a, 40, y); p.right(fmt(b), 250, y); y -= 15; });
  y = 672; R.forEach(([a, b]) => { p.txt(a, 310, y); p.right(fmt(b), 540, y); y -= 15; });
  p.txt('Gross Pay', 40, 585, { bold: true }); p.right(fmt(s.gross), 250, 585, { bold: true });
  p.txt('Total Deductions', 310, 585, { bold: true }); p.right(fmt(s.ded), 540, 585, { bold: true });
  p.txt('NET PAY / GAJI BERSIH', 40, 560, { bold: true, size: 11 }); p.right('RM ' + fmt(s.net), 250, 560, { bold: true, size: 11 });
  p.txt('Employer contributions: EPF 13% ' + fmt((s.basic + s.ot) * 0.13) + '   SOCSO ' + fmt(69.05) + '   EIS 7.90', 40, 520, { color: grey });
  return p;
}

/* ---------- bank statement (suffix style: amount ends with + or -) ---------- */
function monthTx(i) {
  const s = slips[i];
  return [
    [2, 'HIRE PURCHASE REPAYMENT 88123', 612, '-'], [5, 'CREDIT CARD PAYMENT', [300, 280, 320][i], '-'], [7, 'FPX PAYMENT SHOPEE', 85.5, '-'],
    [10, 'SALARY SAMPLE ENTERPRISE SDN BHD', s.net, '+'], [11, 'ATM CASH WITHDRAWAL', 500, '-'], [12, 'DUITNOW TRANSFER TO AHMAD', 150, '-'],
    [15, 'ATOME PAYMENT 99231', 120, '-'], [18, 'POS DEBIT PETRONAS', [80, 70, 90][i], '-'], [20, 'TNG EWALLET RELOAD', 100, '-'],
    [22, 'RENTAL INCOME SAMPLE TENANT', 800, '+'], [24, 'GROCERY MYDIN SUBANG', 210.4, '-'], [27, 'TNB UTILITY PAYMENT', 130.2, '-'], [28, 'UNIFI BROADBAND', 129, '-']
  ];
}
async function statementSuffix(d) {
  let bal = 4200.0;
  const rows = [];
  rows.push({ head: true });
  [['09', 'SEP'], ['10', 'OCT'], ['11', 'NOV']].forEach(([mm], i) => {
    monthTx(i).forEach(([day, desc, amt, sg]) => {
      bal = Math.round((bal + (sg === '+' ? amt : -amt)) * 100) / 100;
      rows.push({ date: `${String(day).padStart(2, '0')}/${mm}/26`, desc, amt: fmt(amt) + sg, bal: fmt(bal) });
    });
  });
  let pg = null, y = 0, pageNo = 0;
  const newPage = () => {
    pg = page(d); pageNo++;
    pg.txt('SAMPLE BANK BERHAD', 40, 800, { size: 13, bold: true }); pg.txt('STATEMENT OF ACCOUNT / PENYATA AKAUN', 40, 783, { bold: true });
    pg.txt('SAMPLE CUSTOMER', 40, 765); pg.txt('Account No : 5123 4567 8901', 40, 752); pg.txt('STATEMENT DATE : 30/11/26', 380, 765); pg.txt('Page ' + pageNo, 380, 752);
    pg.txt('DATE', 40, 725, { bold: true }); pg.txt('TRANSACTION DESCRIPTION', 100, 725, { bold: true }); pg.right('AMOUNT', 430, 725, { bold: true }); pg.right('BALANCE', 540, 725, { bold: true });
    y = 708;
  };
  newPage();
  pg.txt('BEGINNING BALANCE', 100, y); pg.right(fmt(4200), 540, y); y -= 14;
  for (const r of rows.slice(1)) {
    if (y < 60) newPage();
    pg.txt(r.date, 40, y); pg.txt(r.desc, 100, y); pg.right(r.amt, 430, y); pg.right(r.bal, 540, y); y -= 14;
  }
  pg.txt('ENDING BALANCE', 100, y - 6, { bold: true }); pg.right(fmt(bal), 540, y - 6, { bold: true });
  return { endBal: bal };
}

/* ---------- bank statement (separate Debit / Credit / Balance columns) ---------- */
async function statementColumns(d) {
  const pg = page(d);
  pg.txt('SAMPLE BANK BERHAD', 40, 800, { size: 13, bold: true }); pg.txt('ACCOUNT STATEMENT', 40, 783, { bold: true });
  pg.txt('SAMPLE CUSTOMER', 40, 765); pg.txt('Statement Period : 01/11/2026 - 30/11/2026', 330, 765);
  ['DATE', 'DESCRIPTION'].forEach((h, i) => pg.txt(h, [40, 110][i], 725, { bold: true }));
  pg.right('DEBIT', 380, 725, { bold: true }); pg.right('CREDIT', 460, 725, { bold: true }); pg.right('BALANCE', 540, 725, { bold: true });
  let bal = 3150.0, y = 708;
  pg.txt('Opening Balance', 110, y); pg.right(fmt(bal), 540, y); y -= 14;
  const tx = [['03/11/2026', 'IBG CR SALARY SAMPLE ENTERPRISE', 3559.85, 'c'], ['04/11/2026', 'HP INSTALMENT 7788', 612, 'd'], ['06/11/2026', 'CREDIT CARD BILL PAYMENT', 300, 'd'],
    ['09/11/2026', 'POS PURCHASE GIANT', 186.3, 'd'], ['12/11/2026', 'ATM WITHDRAWAL', 400, 'd'], ['20/11/2026', 'CASH DEPOSIT', 200, 'c']];
  for (const [dt, ds, a, t] of tx) {
    bal = Math.round((bal + (t === 'c' ? a : -a)) * 100) / 100;
    pg.txt(dt, 40, y); pg.txt(ds, 110, y); if (t === 'd') pg.right(fmt(a), 380, y); else pg.right(fmt(a), 460, y); pg.right(fmt(bal), 540, y); y -= 14;
  }
  pg.txt('Closing Balance', 110, y - 6, { bold: true }); pg.right(fmt(bal), 540, y - 6, { bold: true });
}

/* ---------- CCRIS-style report ---------- */
async function ccris(d) {
  const p = page(d);
  p.txt('CCRIS - CENTRAL CREDIT REFERENCE INFORMATION SYSTEM (SAMPLE REPORT)', 40, 800, { size: 11, bold: true });
  p.txt('Name : SAMPLE CUSTOMER', 40, 775); p.txt('Report Date : 10/12/2026', 380, 775);
  p.txt('Special Attention Account : NONE', 40, 755);
  p.txt('SUMMARY OF CREDIT FACILITIES', 40, 725, { bold: true });
  p.txt('Facility', 40, 705, { bold: true }); p.right('Limit', 300, 705, { bold: true }); p.right('Outstanding', 390, 705, { bold: true }); p.right('Installment Amount', 520, 705, { bold: true });
  const rows = [['Hire Purchase', 45000, 28500, 612], ['Personal Financing (Cooperative)', 12000, 7800, 350], ['Credit Card', 8000, 2400, null]];
  let y = 688;
  rows.forEach(([n, l, o, i]) => { p.txt(n, 40, y); p.right(fmt(l), 300, y); p.right(fmt(o), 390, y); if (i) p.right(fmt(i), 520, y); else p.right('-', 520, y); y -= 14;
    p.txt('Conduct of account (last 12 months) :  0  0  0  0  0  0  0  0  0  0  0  0', 60, y, { color: grey }); y -= 18; });
  p.txt('Legal action : NONE        AKPK : NONE', 40, y - 6);
  return p;
}

/* ---------- bank reference letter ---------- */
async function bankRef(d) {
  const p = page(d);
  p.txt('SAMPLE BANK BERHAD', 40, 790, { size: 13, bold: true });
  p.txt('BANK REFERENCE LETTER / SURAT RUJUKAN BANK', 40, 770, { bold: true });
  p.txt('10 December 2026', 40, 740);
  p.txt('To Whom It May Concern', 40, 715);
  const lines = ['We confirm that Mr SAMPLE CUSTOMER has maintained a Current Account with us since 12 March 2018.',
    'The conduct of the account has been satisfactory. The average balance for the last 6 months is RM 4,850.00.'];
  lines.forEach((l, i) => p.txt(l, 40, 690 - i * 15));
  // facilities held with this bank: the monthly instalments are the customer's commitments
  p.txt('Facility', 40, 640, { bold: true }); p.right('Outstanding', 300, 640, { bold: true }); p.right('Monthly Instalment', 440, 640, { bold: true });
  [['Hire Purchase', 28500, 612], ['Credit Card (minimum payment)', 2400, 120]].forEach(([n, o, i], k) => { p.txt(n, 40, 624 - k * 14); p.right(fmt(o), 300, 624 - k * 14); p.right(fmt(i), 440, 624 - k * 14); });
  p.txt('Additional income credited to this account: Rental income RM 800.00 per month.', 40, 580);
  p.txt('This letter is issued at the request of the customer without any liability on our part.', 40, 550);
  return p;
}

async function save(d, name) { fs.writeFileSync(path.join(out, name), await d.save()); console.log('wrote', name); }

const parts = {};
for (const [i, s] of slips.entries()) { const d = await newDoc(); await payslip(d, s); await save(d, `payslip-${['sep', 'oct', 'nov'][i]}.pdf`); parts['slip' + i] = d; }
{ const d = await newDoc(); await statementSuffix(d); await save(d, 'bank-statement-3-months.pdf'); parts.st = d; }
{ const d = await newDoc(); await statementColumns(d); await save(d, 'bank-statement-debit-credit.pdf'); }
{ const d = await newDoc(); await ccris(d); await save(d, 'ccris-report.pdf'); parts.cc = d; }
{ const d = await newDoc(); await bankRef(d); await save(d, 'bank-reference.pdf'); parts.br = d; }

// one combined PDF: 3 payslips + statements + CCRIS + bank reference letter
const all = await PDFDocument.create();
for (const k of ['slip0', 'slip1', 'slip2', 'st', 'cc', 'br']) {
  const src = await PDFDocument.load(await parts[k].save());
  const pages = await all.copyPages(src, src.getPageIndices());
  pages.forEach(pg => all.addPage(pg));
}
fs.writeFileSync(path.join(out, 'combined-sample.pdf'), await all.save()); console.log('wrote combined-sample.pdf', all.getPageCount(), 'pages');
fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify({ slips, note: 'Ground truth for tests: payslips Sep-Nov 2026, statement salary credits equal net pay.' }, null, 1));
