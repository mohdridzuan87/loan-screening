/* Loan Screening: turn page text into numbers. Pure functions (browser + Node). No AI, no network.
   Page = { file, pageNo, via, lines: string[], text }.
   Pipeline: classify pages -> parse payslips / bank statements / credit report -> one profile for the scoring engine.
   Parsers are rule-based (labels in English and Bahasa Malaysia). Real documents vary, so every value is
   shown to the advisor for checking before it is used. */

import { emptyProfile, additionalIncome } from './scoring.js';

const MON = { jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };
export const monthNum = s => MON[String(s).slice(0, 3).toLowerCase()] || 0;
const MON_RE = '(?:jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch)?|mac|apr(?:il)?|may|mei|jun(?:e)?|jul(?:y|ai)?|aug(?:ust)?|ogos|sep(?:t(?:ember)?)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dis(?:ember)?)';
export const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ---------------- numbers ---------------- */
const MONEY_G = /(?<![\w.,])(?:RM\s?)?[-(]?\d{1,3}(?:,\d{3})*\.\d{2}\)?(?:\s?(?:CR|DR)\b)?[+-]?(?![\w])|(?<![\w.,])(?:RM\s?)?[-(]?\d+\.\d{2}\)?(?:\s?(?:CR|DR)\b)?[+-]?(?![\w])/gi;
export function moneyTokens(s) {
  const out = [];
  for (const m of String(s).matchAll(MONEY_G)) {
    const raw = m[0], n = raw.match(/(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})/);
    if (!n) continue;
    const v = parseFloat(n[0].replace(/,/g, ''));
    const lead = /^(?:RM\s?)?[-(]/i.test(raw), trail = raw.match(/([+-])$/), cr = /CR$/i.test(raw.replace(/[+-]$/, '').trim()), dr = /DR$/i.test(raw.replace(/[+-]$/, '').trim());
    out.push({ v, idx: m.index, end: m.index + raw.length, neg: lead, sfx: trail ? trail[1] : cr ? 'cr' : dr ? 'dr' : null, raw });
  }
  return out;
}
const first = (s, re) => { const m = String(s).match(re); return m ? m : null; };

/* ---------------- dates ---------------- */
const yy = y => (y < 100 ? 2000 + y : y);
/* Parse a date anywhere in s (first match). Returns {y,m,d} (y may be 0 when the text has no year). */
export function findDate(s) {
  let m = s.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = s.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { y: yy(+m[3]), m: +m[2], d: +m[1] };
  m = s.match(new RegExp(`\\b(\\d{1,2})[\\s\\-]*(${MON_RE})[a-z]*\\.?[\\s,\\-]*(\\d{2,4})\\b`, 'i'));
  if (m) return { y: yy(+m[3]), m: monthNum(m[2]), d: +m[1] };
  return null;
}
function findMonthYear(s) {
  let m = s.match(new RegExp(`\\b(${MON_RE})[a-z]*[\\s,.\\-/]*(20\\d{2})\\b`, 'i'));
  if (m) return { y: +m[2], m: monthNum(m[1]) };
  m = s.match(/\b(0?[1-9]|1[0-2])\s*[/\-]\s*(20\d{2})\b/);
  if (m) return { y: +m[2], m: +m[1] };
  m = s.match(/\b\d{1,2}[/\-.](0?[1-9]|1[0-2])[/\-.](20\d{2})\b/);
  if (m) return { y: +m[2], m: +m[1] };
  return null;
}

/* ---------------- page classification ---------------- */
const BANKS = [['Maybank', /maybank|malayan\s*banking/i], ['CIMB', /\bcimb\b/i], ['Public Bank', /public\s*bank|public\s*islamic/i], ['RHB', /\brhb\b/i],
  ['Hong Leong', /hong\s*leong|\bhlb\b|\bhlbb\b/i], ['AmBank', /ambank|am\s*bank/i], ['Bank Islam', /bank\s*islam/i], ['Affin', /affin/i], ['Alliance', /alliance\s*bank/i],
  ['BSN', /\bbsn\b|bank\s*simpanan/i], ['Bank Rakyat', /bank\s*rakyat/i], ['Agrobank', /agrobank/i], ['OCBC', /\bocbc\b/i], ['UOB', /\buob\b/i], ['HSBC', /\bhsbc\b/i],
  ['Standard Chartered', /standard\s*chartered/i], ['MBSB', /\bmbsb\b/i], ['Bank Muamalat', /muamalat/i]];
export const bankName = text => { const b = BANKS.find(([, re]) => re.test(text)); return b ? b[0] : ''; };

const KW = {
  payslip: [/pay\s*slip|slip\s*gaji|penyata\s*gaji|salary\s*slip/i, /basic\s*(salary|pay|wages?)|gaji\s*(pokok|asas)/i, /net\s*(pay|salary|wages?|income)|nett\s*pay|gaji\s*bersih|take\s*home/i,
    /\b(epf|kwsp)\b/i, /\b(socso|perkeso)\b/i, /\b(eis|sip)\b/i, /\b(pcb|mtd)\b/i, /deductions?|potongan/i, /earnings?|pendapatan|allowance|elaun/i, /gross\s*(pay|salary|income)?|gaji\s*kasar/i],
  statement: [/statement\s*of\s*account|account\s*statement|penyata\s*akaun|penyata\s*bank|e-?statement/i, /(opening|beginning|closing|ending)\s*balance|baki\s*(awal|penutup|bawa)|balance\s*(b\/f|c\/f)/i,
    /\b(debit|credit|withdrawals?|deposits?|kredit|pengeluaran)\b/i, /transaction|urusniaga|description|butiran/i],
  ccris: [/\bccris\b/i, /central\s*credit\s*reference/i, /credit\s*report|laporan\s*kredit/i, /\bctos\b|i-?score/i, /installment\s*amount|instalment\s*amount|ansuran/i, /special\s*attention/i, /conduct\s*of\s*account/i, /outstanding\s*credit|credit\s*facilit/i],
  bankref: [/bank\s*reference|rujukan\s*bank|surat\s*pengesahan/i, /to\s*whom\s*it\s*may\s*concern|kepada\s*sesiapa/i, /maintained\s*an?\s*(current|savings|account)|has\s*maintained|account\s*(was\s*)?opened|account\s*since/i, /conduct\s*of\s*(the\s*)?account|good\s*standing|satisfactory|memuaskan/i, /average\s*balance|purata\s*baki/i],
  ea: [/borang\s*ea|form\s*ea|\bea\s*form\b|penyata\s*saraan|remuneration\s*statement/i],
  id: [/\bmykad\b|kad\s*pengenalan|identity\s*card/i]
};
const dateRowRe = /^\s*(?:\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?|\d{1,2}\s*[A-Za-z]{3,9}\.?(?:\s*\d{2,4})?|20\d{2}-\d{2}-\d{2})\s/;
export function dateRows(lines) { return lines.filter(l => dateRowRe.test(l) && moneyTokens(l).length >= 1).length; }

export const TYPES = { payslip: 'Payslip', statement: 'Bank statement', ccris: 'CCRIS / CTOS report', bankref: 'Bank reference', ea: 'EA form', id: 'ID card', other: 'Other' };
export function classifyPage(page) {
  const t = page.text, sc = {};
  for (const k of Object.keys(KW)) sc[k] = KW[k].reduce((n, re) => n + (re.test(t) ? 1 : 0), 0);
  const rows = dateRows(page.lines);
  sc.statement += rows >= 3 ? 3 : rows >= 1 ? 1 : 0;
  if (/\bccris\b|central\s*credit\s*reference|\bctos\b/i.test(t)) sc.ccris += 2;
  let type = 'other', best = 0;
  const need = { payslip: 3, statement: 3, ccris: 3, bankref: 2, ea: 1, id: 1 };
  for (const k of ['ccris', 'payslip', 'bankref', 'statement', 'ea', 'id']) {
    if (sc[k] >= need[k] && sc[k] > best) { best = sc[k]; type = k; }
  }
  // many dated rows with balances beat payslip keywords (statements mention "salary", "credit")
  if (rows >= 6 && sc.statement >= 3 && sc.payslip < 6) type = 'statement';
  return { type, scores: sc, rows, bank: type === 'statement' ? bankName(t) : '' };
}
export function classifyAll(pages) {
  const out = [];
  pages.forEach((p, i) => {
    const c = classifyPage(p);
    let type = c.type;
    const prev = out[i - 1];
    // continuation page of a statement or credit report
    if (type === 'other' && prev && prev.file === p.file) {
      if (prev.type === 'statement' && dateRows(p.lines) >= 3) type = 'statement';
      else if (prev.type === 'ccris' && /conduct|facilit|outstanding|\bccris\b/i.test(p.text)) type = 'ccris';
    }
    out.push({ ...p, type, scores: c.scores, bank: c.bank });
  });
  return out;
}

/* ---------------- payslip ---------------- */
const LABELS = [
  ['net', /\b(?:net\s*(?:pay|salary|wages?|income|amount|take[\s-]*home)|nett\s*(?:pay|salary)|take[\s-]*home(?:\s*pay)?|gaji\s*bersih|bayaran\s*bersih|jumlah\s*bersih)\b/i],
  ['gross', /\b(?:gross\s*(?:pay|salary|income|earnings?|wages?)?|gaji\s*kasar|total\s*(?:earnings?|income|gross)|jumlah\s*(?:pendapatan|kasar|gaji))\b/i],
  ['basic', /\b(?:basic\s*(?:salary|pay|wages?)?|gaji\s*(?:pokok|asas)|monthly\s*salary|gaji\s*bulanan)\b/i],
  ['epf', /\b(?:epf|kwsp)\b/i],
  ['socso', /\b(?:socso|perkeso)\b/i],
  ['eis', /\b(?:eis|sip)\b/i],
  ['pcb', /\b(?:pcb|mtd|income\s*tax|cukai(?:\s*pendapatan)?)\b/i],
  ['variable', /\b(?:over\s*time|overtime|ot|lebih\s*masa|commissions?|komisen|bonus|incentives?|insentif|piece\s*rate)\b/i],
  ['allow', /\b(?:allowances?|elaun|transport(?:ation)?|travel(?:ling)?|petrol|housing|phone|handphone|meal|shift|parking|cost\s*of\s*living|cola)\b/i],
  ['loan', /\b(?:angkasa|koperasi|co-?op(?:erative)?|ptptn|pinjaman|loans?|financing|pembiayaan|hire\s*purchase|mortgage|advance|panjar)\b/i]
];
const PRIORITY = ['net', 'gross', 'basic', 'loan', 'variable', 'epf', 'socso', 'eis', 'pcb', 'allow'];
const EMPLOYER_RE = /employer|majikan|company|syarikat/i;
const TOTAL_RE = /\b(total|jumlah|subtotal)\b/i;

export function parsePayslip(page) {
  const r = { file: page.file, pageNo: page.pageNo, month: null, basic: 0, allow: [], variable: [], gross: 0, epf: 0, socso: 0, eis: 0, pcb: 0, net: 0, loans: [], joined: null, status: null };
  const text = page.text;
  r.month = findMonthYear(first(text, /(?:month|bulan|period|tempoh|pay\s*date|for\s*the\s*month)[^\n]{0,40}/i)?.[0] || '') || findMonthYear(text);
  const j = first(text, /(?:date\s*(?:joined|of\s*join(?:ing)?|of\s*employment|of\s*hire|commenced)|join(?:ed|ing)?\s*date|tarikh\s*(?:mula|lantikan|pelantikan|masuk|bekerja)|start\s*date|hire\s*date|doj)\s*[:\-]?\s*([^\n]{0,24})/i);
  if (j) r.joined = findDate(j[1]);
  if (/probation|percubaan|\bcontract\b|kontrak|temporary|sementara|part[\s-]*time/i.test(text)) r.status = 'unconfirmed';
  else if (/\b(confirmed|permanent|tetap|disahkan)\b/i.test(text)) r.status = 'confirmed';

  for (const line of page.lines) {
    const ms = [];
    for (const [k, re] of LABELS) {
      const g = new RegExp(re.source, 'ig');
      for (const m of line.matchAll(g)) ms.push({ k, idx: m.index, end: m.index + m[0].length, text: m[0] });
    }
    ms.sort((a, b) => a.idx - b.idx || b.end - a.end);
    // drop labels that overlap an earlier (longer) one
    const keep = [];
    for (const m of ms) { const last = keep[keep.length - 1]; if (last && m.idx < last.end) continue; keep.push(m); }
    let pending = [];
    keep.forEach((m, i) => {
      pending.push(m);
      const stop = i + 1 < keep.length ? keep[i + 1].idx : line.length;
      const region = line.slice(m.end, stop);
      const mt = moneyTokens(region);
      if (!mt.length) return;                         // stacked labels share the next amount
      const kind = PRIORITY.find(k => pending.some(p => p.k === k));
      const labelText = line.slice(pending[0].idx, m.end + (region.slice(0, mt[0].idx).length));
      const amt = mt[0].v;
      const lineTotal = TOTAL_RE.test(labelText);
      const employer = EMPLOYER_RE.test(labelText);
      const label = labelText.replace(/\s+/g, ' ').trim();
      pending = [];
      if (employer) return;
      switch (kind) {
        case 'net': r.net = amt; break;
        case 'gross': if (amt > r.gross) r.gross = amt; break;
        case 'basic': if (!r.basic) r.basic = amt; break;
        case 'epf': if (!r.epf) r.epf = amt; break;
        case 'socso': if (!r.socso) r.socso = amt; break;
        case 'eis': if (!r.eis) r.eis = amt; break;
        case 'pcb': if (!r.pcb) r.pcb = amt; break;
        case 'variable': if (!lineTotal) r.variable.push({ label, amount: amt }); break;
        case 'allow': if (!lineTotal) r.allow.push({ label, amount: amt }); break;
        case 'loan': if (!lineTotal && !/interest\s*benefit|allowance/i.test(label)) r.loans.push({ label, amount: amt }); break;
      }
    });
    pending = [];
  }
  const sum = a => a.reduce((s, x) => s + x.amount, 0);
  r.fixed = sum(r.allow); r.var = sum(r.variable); r.loan = sum(r.loans);
  r.statutory = r.epf + r.socso + r.eis + r.pcb;
  if (!r.gross && r.basic) r.gross = r.basic + r.fixed + r.var;
  if (!r.net && r.gross) r.net = Math.max(0, r.gross - r.statutory - r.loan);
  return r;
}
const slipKey = s => (s.month ? s.month.y * 100 + s.month.m : 0);
/* A month can span two pages: merge pages that share a month and file */
export function parsePayslips(pages) {
  const raw = pages.map(parsePayslip), out = [];
  for (const s of raw) {
    const prev = out[out.length - 1];
    if (prev && s.month && prev.month && slipKey(prev) === slipKey(s) && prev.file === s.file) {
      for (const k of ['basic', 'gross', 'epf', 'socso', 'eis', 'pcb', 'net']) if (!prev[k]) prev[k] = s[k];
      prev.allow.push(...s.allow); prev.variable.push(...s.variable); prev.loans.push(...s.loans);
      prev.fixed = prev.allow.reduce((a, x) => a + x.amount, 0); prev.var = prev.variable.reduce((a, x) => a + x.amount, 0); prev.loan = prev.loans.reduce((a, x) => a + x.amount, 0);
      prev.statutory = prev.epf + prev.socso + prev.eis + prev.pcb;
    } else out.push(s);
  }
  out.sort((a, b) => slipKey(a) - slipKey(b));
  return out;
}

/* ---------------- bank statement ---------------- */
const OPEN_RE = /\b(?:opening|beginning|brought\s*forward)\s*balance|baki\s*(?:awal|bawa\s*kehadapan)|balance\s*b\/f|bal\s*b\/f/i;
const CLOSE_RE = /\b(?:closing|ending|carried\s*forward)\s*balance|baki\s*(?:penutup|akhir)|balance\s*c\/f|bal\s*c\/f/i;
const SKIP_RE = /\b(?:total\s*(?:debit|credit|withdrawal|deposit)|jumlah\s*(?:debit|kredit|pengeluaran|deposit)|page\s*total|summary|ringkasan)\b/i;
const NUM_DATE = /^\s*(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?(?=\s)/;
const TXT_DATE = new RegExp(`^\\s*(\\d{1,2})[\\s\\-]?(${MON_RE})[a-z]*\\.?(?:[\\s\\-,]*(\\d{2,4}))?(?=\\s)`, 'i');
const ISO_DATE = /^\s*(20\d{2})-(\d{2})-(\d{2})(?=\s)/;
function rowDate(line) {
  let m = line.match(ISO_DATE); if (m) return { y: +m[1], m: +m[2], d: +m[3], rest: line.slice(m[0].length) };
  m = line.match(NUM_DATE);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return { y: m[3] ? yy(+m[3]) : 0, m: +m[2], d: +m[1], rest: line.slice(m[0].length) };
  m = line.match(TXT_DATE);
  if (m) return { y: m[3] ? yy(+m[3]) : 0, m: monthNum(m[2]), d: +m[1], rest: line.slice(m[0].length) };
  return null;
}
const stripSecondDate = rest => rest.replace(/^\s*(?:\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?|20\d{2}-\d{2}-\d{2})(?=\s)/, '');

const KINDS = [
  ['loan', /LOAN|FINANC|PEMBIAYAAN|PINJAMAN|HIRE\s*PURCHASE|\bHP\b|INSTAL+MENT|ANSURAN|MORTGAGE|HOUSING|PTPTN|LEAS(?:E|ING)|TOYOTA\s*CAPITAL|AEON\s*CREDIT|CAR\s*LOAN/i],
  ['bnpl', /ATOME|GRAB\s*PAY\s*LATER|PAYLATER|SPAYLATER|SHOPEE\s*PAY\s*LATER|BOOST\s*PAYFLEX|HOOLAH|KREDIVO|AKULAKU/i],
  ['card', /CREDIT\s*CARD|KAD\s*KREDIT|\bCC\b\s*(?:PAY|BILL)|CARD\s*(?:PAY|BILL)|MASTERCARD|\bAMEX\b|\bCCARD\b/i]
];
const RETURNED_RE = /RETURN(?:ED)?\s*(?:CHQ|CHEQUE)|CHQ\s*RTN|CHEQUE\s*RETURN|INWARD\s*RETURN|DISHONOU?R|UNPAID\s*CHEQUE|CHQ\s*RET\b|REJECTED\s*CHQ|BOUNCED|INSUFFICIENT\s*FUNDS?/i;
const GAMBLING_RE = /\b(?:TOTO|MAGNUM\s*4D|DAMACAI|GD\s*LOTTO|LOTTO|CASINO|1XBET|BET365|SPORTSBET|SBOBET|M8BET|MEGA888|918KISS|KISS918|PUSSY888|LIVE22|JOKER123)\b/i;
const UNLICENSED_RE = /\bAH\s*LONG\b|LOAN\s*SHARK|PINJAMAN\s*TIDAK\s*BERLESEN/i;
const SALARY_RE = /SALARY|GAJI|PAYROLL|WAGES|\bSAL\b|PAY\s*ROLL/i;
/* credits whose description names an income source (used to trace additional income in the statement) */
const INCOME_SRC_RE = /\bRENT(?:AL)?\b|SEWA|COMMISSION|KOMISEN|DIVIDEN?D?|BONUS|ALLOWANCE|ELAUN|FREELANCE|PART\s*TIME|HONORARIUM|CONSULT|PAYOUT|PENDAPATAN|INCOME/i;
const CREDIT_HINT = /\b(?:CR|IBG\s*CR|CREDIT|DEPOSIT|TRANSFER\s*FROM|TRF\s*FROM|FROM|INWARD|PROFIT|INTEREST|DIVIDEND|REFUND|REVERSAL|SALARY|GAJI)\b/i;
const DEBIT_HINT = /\b(?:DR|DEBIT|WITHDRAW\w*|ATM|POS|PURCHASE|PAYMENT|PYMT|CHARGE|FEE|CHQ|CHEQUE|TRANSFER\s*TO|TRF\s*TO|FPX|BILL|INSTALMENT|INSTALLMENT|LOAN)\b/i;
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function parseStatements(pages, opts = {}) {
  const lines = pages.flatMap(p => p.lines.map(l => ({ l, file: p.file })));
  const all = pages.map(p => p.text).join('\n');
  // year hint for dates that have none
  const hdr = first(all, /(?:statement\s*date|tarikh\s*penyata|period|tempoh|statement\s*period)[^\n]{0,60}/i);
  let hint = (hdr && (findDate(hdr[0]) || findMonthYear(hdr[0]))) || null;
  const yearHint = (hint && hint.y) || (first(all, /\b(20[12]\d)\b/) ? +first(all, /\b(20[12]\d)\b/)[1] : new Date().getFullYear());
  const hintMonth = hint && hint.m ? hint.m : 0;

  const rows = [];
  let cur = null, openBal = null, closeBal = null, prevBal = null;
  const signed = t => (t.dr || t.sfx === 'dr' || t.neg ? -t.v : t.v);
  for (const { l: line } of lines) {
    if (OPEN_RE.test(line)) { const t = moneyTokens(line); if (t.length) { const b = signed(t[t.length - 1]); openBal = b; prevBal = b; } cur = null; continue; }
    if (CLOSE_RE.test(line)) { const t = moneyTokens(line); if (t.length) closeBal = signed(t[t.length - 1]); cur = null; continue; }
    if (SKIP_RE.test(line)) { cur = null; continue; }
    const d = rowDate(line);
    if (!d) {
      if (cur && !moneyTokens(line).length && line.trim().length < 80 && !/^\s*(page|date|tarikh)\b/i.test(line)) cur.desc += ' ' + line.trim();
      continue;
    }
    const rest = stripSecondDate(d.rest);
    const toks = moneyTokens(rest);
    const desc = (toks.length ? rest.slice(0, toks[0].idx) : rest).replace(/\s+/g, ' ').trim();
    cur = { date: d, desc, toks, raw: line };
    rows.push(cur);
  }
  // resolve amount / balance / direction
  let byBalance = 0, resolved = 0;
  for (const r of rows) {
    const t = r.toks;
    if (!t.length) { r.skip = true; continue; }
    let amt, bal = null, sfxTok;
    if (t.length >= 2) { bal = signed(t[t.length - 1]); const a = t[t.length - 2]; amt = a.v; sfxTok = a.sfx; } else { amt = t[0].v; sfxTok = t[0].sfx; }
    r.amt = amt; r.bal = bal; r.dir = null;
    if (bal != null && prevBal != null) {
      const delta = Math.round((bal - prevBal) * 100) / 100;
      if (Math.abs(Math.abs(delta) - amt) < 0.021) { r.dir = delta > 0 ? 'c' : 'd'; byBalance++; }
    }
    if (!r.dir && sfxTok) r.dir = sfxTok === '+' || sfxTok === 'cr' ? 'c' : sfxTok === '-' || sfxTok === 'dr' ? 'd' : null;
    if (!r.dir) { if (SALARY_RE.test(r.desc) || (CREDIT_HINT.test(r.desc) && !DEBIT_HINT.test(r.desc))) r.dir = 'c'; else if (DEBIT_HINT.test(r.desc)) r.dir = 'd'; }
    if (r.dir) resolved++;
    if (bal != null) prevBal = bal; else if (prevBal != null && r.dir) prevBal = Math.round((prevBal + (r.dir === 'c' ? amt : -amt)) * 100) / 100;
  }
  const tx = rows.filter(r => !r.skip && r.amt != null);
  // dates: fill missing year, handle year wrap (statement in Jan listing Dec rows)
  for (const r of tx) {
    let y = r.date.y || yearHint;
    if (!r.date.y && hintMonth && r.date.m > hintMonth + 1) y = yearHint - 1;
    r.ym = y * 100 + r.date.m;
  }
  const byMonth = new Map();
  for (const r of tx) {
    if (!byMonth.has(r.ym)) byMonth.set(r.ym, { ym: r.ym, credits: 0, debits: 0, end: null, min: Infinity, n: 0 });
    const m = byMonth.get(r.ym); m.n++;
    if (r.dir === 'c') m.credits += r.amt; else if (r.dir === 'd') m.debits += r.amt;
    if (r.bal != null) { m.end = r.bal; m.min = Math.min(m.min, r.bal); }
  }
  const months = [...byMonth.values()].sort((a, b) => a.ym - b.ym).filter(m => m.n >= 2);
  const ends = months.map(m => m.end).filter(v => v != null);
  const allBal = tx.map(r => r.bal).filter(v => v != null);
  const minBalance = allBal.length ? Math.min(...allBal) : 0;
  const avgEnd = ends.length ? mean(ends) : (closeBal ?? 0);

  // salary credits
  const salaryRows = [], salaryPicked = new Set();
  for (const m of months) {
    const credits = tx.filter(r => r.ym === m.ym && r.dir === 'c');
    let pick = credits.filter(r => SALARY_RE.test(r.desc)).sort((a, b) => b.amt - a.amt)[0];
    if (!pick) pick = credits.filter(r => r.amt >= 800).sort((a, b) => b.amt - a.amt)[0];
    if (pick) { salaryRows.push({ ym: m.ym, amount: pick.amt, desc: pick.desc, labelled: SALARY_RE.test(pick.desc) }); salaryPicked.add(pick); }
  }
  /* the other credits (everything except the salary credit of each month): kept as amounts only, no descriptions */
  const monthSet = new Set(months.map(m => m.ym));
  const otherCredits = tx.filter(r => r.dir === 'c' && monthSet.has(r.ym) && !salaryPicked.has(r) && r.amt >= 50)
    .slice(0, 150).map(r => ({ m: r.ym, a: Math.round(r.amt * 100) / 100, k: INCOME_SRC_RE.test(r.desc) ? 1 : 0 }));
  let salaryMatches = null;
  if (opts.net > 0 && salaryRows.length) {
    const hits = salaryRows.filter(s => Math.abs(s.amount - opts.net) <= Math.max(100, opts.net * 0.08)).length;
    salaryMatches = hits >= Math.ceil(salaryRows.length / 2);
  }

  // recurring commitments seen in debits
  const debits = tx.filter(r => r.dir === 'd');
  const groups = new Map();
  for (const r of debits) {
    const k = KINDS.find(([, re]) => re.test(r.desc));
    if (!k) continue;
    const key = k[0] + '|' + (k[0] === 'card' ? 'card' : r.desc.toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(w => w.length > 2).slice(0, 3).join(' '));
    if (!groups.has(key)) groups.set(key, { kind: k[0], label: r.desc, byMonth: new Map() });
    const g = groups.get(key); g.byMonth.set(r.ym, (g.byMonth.get(r.ym) || 0) + r.amt);
  }
  const nMonths = Math.max(1, months.length);
  const recurring = [];
  for (const g of groups.values()) {
    const vals = [...g.byMonth.values()];
    const need = g.kind === 'card' ? 1 : Math.min(2, nMonths);
    if (vals.length < need) continue;
    recurring.push({ kind: g.kind, label: g.label.slice(0, 40), amount: g.kind === 'card' ? mean(vals) : median(vals), months: vals.length });
  }
  const unlistedDebits = recurring.reduce((s, x) => s + x.amount, 0);

  const evid = re => [...new Set(tx.filter(r => re.test(r.desc)).map(r => r.desc.slice(0, 50)))].slice(0, 3);
  const returned = evid(RETURNED_RE), gambling = evid(GAMBLING_RE).concat(evid(UNLICENSED_RE));
  const overdraft = minBalance < 0 || (ends.length > 0 && Math.min(...ends) < 100 && avgEnd < 500);

  return {
    present: tx.length > 0, rows: tx.length, months: months.length, monthKeys: months.map(m => m.ym),
    bank: bankName(all), avgBalance: Math.round(avgEnd), minBalance: Math.round(minBalance),
    avgCredits: Math.round(mean(months.map(m => m.credits))), avgDebits: Math.round(mean(months.map(m => m.debits))),
    salaryRows, salaryMatches, otherCredits, recurring, unlistedDebits: Math.round(unlistedDebits),
    returned, gambling, overdraft, openBal, closeBal,
    quality: tx.length ? Math.round((resolved / tx.length) * 100) / 100 : 0, byBalance: tx.length ? byBalance / tx.length : 0
  };
}

/* ---------------- credit report / bank reference ---------------- */
export function parseCredit(pages) {
  const text = pages.map(p => p.text).join('\n'), lines = pages.flatMap(p => p.lines);
  const r = { verified: false, bankRef: false, hasHistory: true, ctos: 0, commitments: 0, arrears: 0, saa: false, saaUnsure: false, facilities: 0, accountAgeMonths: 0, bankRefOk: null, facilityRows: [], arrearsFound: false };
  const hasReport = pages.some(p => p.type === 'ccris') || /\bccris\b|central\s*credit\s*reference|\bctos\b/i.test(text);
  r.verified = hasReport; r.bankRef = pages.some(p => p.type === 'bankref');
  if (!text.trim()) return r;

  const sc = first(text, /(?:ctos\s*)?(?:credit\s*)?score\D{0,30}\b([3-8]\d{2})\b/i);
  if (sc) r.ctos = +sc[1];

  // special attention / AKPK / legal
  const flagLine = (re, yes = /\b(yes|ya|enrolled|active|aktif|listed|found)\b/i, no = /\b(none|tiada|no|nil|not\s*found)\b|[:\-]\s*0\s*$|[:\-]\s*-\s*$/i) => {
    let state = 'none';
    for (const l of lines) {
      if (!re.test(l)) continue;
      const tail = l.replace(re, '');
      if (yes.test(tail)) return 'yes';
      if (no.test(tail) || /^[\s:.\-]*$/.test(tail)) state = state === 'yes' ? 'yes' : 'none';
      else state = 'unsure';
    }
    return state;
  };
  const saa = flagLine(/special\s*attention\s*accounts?/i), akpk = flagLine(/\bakpk\b/i), legal = flagLine(/legal\s*(?:action|status)|tindakan\s*undang|bankrupt|muflis/i);
  r.saa = saa === 'yes' || akpk === 'yes' || legal === 'yes';
  r.saaUnsure = !r.saa && (saa === 'unsure' || akpk === 'unsure' || legal === 'unsure');

  // 12-month conduct rows: six or more single digits in a row
  const digitRows = lines.map(l => (l.match(/(?:^|[\s:])(\d)(?=(?:\s+\d){5,}\s*$)/) ? l.match(/(?:\s|:)\d(?:\s+\d){5,}\s*$/) : null)).filter(Boolean);
  if (digitRows.length) { r.arrearsFound = true; r.arrears = Math.min(3, Math.max(...digitRows.flatMap(m => m[0].match(/\d/g).map(Number)))); }

  // facilities: map money columns using the header order
  // (a bank reference has its own facility list, read by parseBankRef, so its pages are not mixed in here)
  const fl = pages.filter(p => p.type !== 'bankref').flatMap(p => p.lines);
  const head = fl.findIndex(l => /(?:install?ment|ansuran)/i.test(l) && /(?:limit|outstanding|facility|baki)/i.test(l));
  if (head >= 0) {
    const h = fl[head];
    const cols = [...h.matchAll(/limit|outstanding|install?ment(?:\s*amount)?|ansuran|baki/gi)].map(m => (/limit/i.test(m[0]) ? 'limit' : /outstanding|baki/i.test(m[0]) ? 'outstanding' : 'inst'));
    for (const l of fl.slice(head + 1)) {
      if (/conduct|legal|akpk/i.test(l) && !/hire|housing|personal|card|loan|financ|overdraft/i.test(l)) continue;
      if (!/hire\s*purchase|housing|mortgage|personal|credit\s*card|card|loan|financ|overdraft|leasing|term|ptptn|asb|pembiayaan/i.test(l)) continue;
      const t = moneyTokens(l).map(x => x.v);
      const row = { name: l.slice(0, (moneyTokens(l)[0] || { idx: 30 }).idx).trim().slice(0, 40), limit: 0, outstanding: 0, inst: 0, card: /card|kad/i.test(l) };
      if (t.length === cols.length) cols.forEach((c, i) => { row[c] = t[i]; });
      else if (t.length === cols.length - 1 && cols[cols.length - 1] === 'inst') cols.slice(0, -1).forEach((c, i) => { row[c] = t[i]; });
      else if (t.length) { row.outstanding = t[Math.min(1, t.length - 1)]; }
      r.facilityRows.push(row);
    }
    r.facilities = r.facilityRows.length;
    r.commitments = Math.round(r.facilityRows.reduce((s, x) => s + (x.card ? x.outstanding * 0.05 + x.inst : x.inst), 0));
  }
  if (/no\s*(?:credit\s*)?(?:record|facilit)|tiada\s*rekod|no\s*adverse\s*record\s*found\s*and\s*no\s*facilit/i.test(text)) r.hasHistory = false;

  // bank reference letter
  if (r.bankRef || /maintained\s*an?\s*\w*\s*account|account\s*since/i.test(text)) {
    const since = first(text, /(?:since|sejak|opened\s*(?:on)?|dibuka\s*(?:pada)?)\s*[:\-]?\s*([^\n]{0,28})/i);
    const d = since && findDate(since[1]);
    if (d && d.y) { const now = new Date(); r.accountAgeMonths = Math.max(0, (now.getFullYear() - d.y) * 12 + (now.getMonth() + 1 - d.m)); }
    if (/unsatisfactory|tidak\s*memuaskan|dishonou?red|returned\s*cheques?/i.test(text)) r.bankRefOk = false;
    else if (/satisfactory|memuaskan|good\s*standing|baik/i.test(text)) r.bankRefOk = true;
  }
  return r;
}

/* ---------------- bank reference: monthly commitments and additional income ---------------- */
const FAC_RE = /housing|home\s*loan|mortgage|hire\s*purchase|\bhp\b|car\s*loan|vehicle|auto\s*(?:loan|financ)|personal\s*(?:loan|financ)|term\s*(?:loan|financ)|overdraft|credit\s*card|\bcard\b|ptptn|\basb\b|asnb|pembiayaan|pinjaman|rumah|kenderaan|sewa\s*beli|kad\s*kredit|financing|\bloan\b|leasing/i;
const INST_RE = /instal?ments?|ansuran|repayments?|bayaran\s*bulanan|monthly\s*(?:payment|commitment)|minimum\s*payment|komitmen/i;
const COMMIT_TOTAL_RE = /total\s*(?:monthly\s*)?(?:commitments?|instal?ments?|repayments?|obligations?)|jumlah\s*(?:komitmen|ansuran|bayaran)/i;
const ARREARS_RE = /arrears|tunggakan|overdue/i;
const COL_RE = /(?:credit\s*)?limit|outstanding(?:\s*balance)?|balance|baki|(?:monthly\s*)?(?:instal?ments?|repayments?)(?:\s*amount)?|ansuran(?:\s*bulanan)?|minimum\s*payment/gi;
const ADD_INC_RE = /(?:additional|other|extra|secondary|supplementary|side)\s*(?:monthly\s*)?income|pendapatan\s*(?:tambahan|lain|sampingan)|rental\s*income|rent(?:al)?\s*received|pendapatan\s*sewa|hasil\s*sewa|commission|komisen|dividend|dividen|part[\s-]*time|freelance/i;
const ADD_TOTAL_RE = /total\s*(?:additional|other|extra)\s*(?:monthly\s*)?income|jumlah\s*pendapatan\s*(?:tambahan|lain)/i;
const PER_YEAR_RE = /annual|yearly|per\s*(?:annum|year)|a\s*year|\/\s*year|\bp\.a\b|tahunan|setahun/i;
const PER_QTR_RE = /quarter|suku\s*tahun/i;
const labelBefore = (l, i) => l.slice(0, i).replace(/\s*RM\s*$/i, '').replace(/[:\-–|\s]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 48);
const afterMatch = (l, m) => moneyTokens(l).filter(t => t.idx >= m.index);

/* Reads a bank reference letter or facility list. Wording differs between banks, so the advisor checks the figures on the Review screen. */
export function parseBankRef(pages) {
  const lines = pages.flatMap(p => p.lines);
  const r = { commitRows: [], commitTotal: 0, commitments: 0, addRows: [], addTotal: 0, additional: 0, found: false };
  const used = new Set();

  // 1. a table with a monthly instalment column
  const head = lines.findIndex(l => INST_RE.test(l) && !moneyTokens(l).length && /limit|outstanding|balance|baki|facility|fasiliti|jenis|type/i.test(l));
  if (head >= 0) {
    const cols = [...lines[head].matchAll(COL_RE)].map(m => (INST_RE.test(m[0]) || /ansuran/i.test(m[0]) ? 'inst' : 'o'));
    const ii = cols.indexOf('inst');
    if (ii >= 0) {
      for (let i = head + 1; i < lines.length; i++) {
        const l = lines[i];
        if (COMMIT_TOTAL_RE.test(l) || ADD_TOTAL_RE.test(l)) break;
        const t = moneyTokens(l);
        if (r.commitRows.length && !t.length && l.length > 50) break;      // prose after the table
        if (!FAC_RE.test(l) || !t.length || ARREARS_RE.test(l)) continue;
        const v = t.length === cols.length ? t[ii].v : ii === cols.length - 1 ? t[t.length - 1].v : t[Math.min(ii, t.length - 1)].v;
        r.commitRows.push({ label: labelBefore(l, t[0].idx) || 'Facility', amount: v }); used.add(i);
      }
    }
  }
  // 2. one line per facility: "Housing loan, monthly instalment RM 1,850.00"
  lines.forEach((l, i) => {
    if (used.has(i) || !INST_RE.test(l) || ARREARS_RE.test(l)) return;
    const m = l.match(INST_RE), t = afterMatch(l, m);
    if (!t.length) return;
    if (COMMIT_TOTAL_RE.test(l)) { r.commitTotal = Math.max(r.commitTotal, t[0].v); return; }
    r.commitRows.push({ label: labelBefore(l, m.index) || 'Facility', amount: t[0].v });
  });
  r.commitments = Math.max(r.commitTotal, r.commitRows.reduce((s, x) => s + x.amount, 0));

  // additional income
  lines.forEach(l => {
    const tot = l.match(ADD_TOTAL_RE);
    if (tot) { const t = afterMatch(l, tot); if (t.length) r.addTotal = Math.max(r.addTotal, t[0].v); return; }
    const m = l.match(ADD_INC_RE);
    if (!m || INST_RE.test(l)) return;
    const t = afterMatch(l, m); if (!t.length) return;
    const per = PER_YEAR_RE.test(l) ? 12 : PER_QTR_RE.test(l) ? 3 : 1;
    r.addRows.push({ label: labelBefore(l, t[0].idx) || 'Additional income', amount: t[0].v / per });
  });
  r.additional = Math.max(r.addTotal, r.addRows.reduce((s, x) => s + x.amount, 0));
  r.found = r.commitments > 0 || r.additional > 0;
  return r;
}

/* ---------------- everything together ---------------- */
const rmTxt = v => 'RM' + Math.round(v).toLocaleString('en-MY');
const monthsBetween = (a, b) => (b.y - a.y) * 12 + (b.m - a.m);
export function analyse(allPages, opts = {}) {
  const pages = classifyAll(allPages).map((p, i) => (opts.types && opts.types[i] ? { ...p, type: opts.types[i] } : p));
  const of = t => pages.filter(p => p.type === t);
  const slips = parsePayslips(of('payslip'));
  const latest = slips[slips.length - 1] || null;
  const st = parseStatements(of('statement'), { net: latest ? latest.net : 0 });
  const cr = parseCredit([...of('ccris'), ...of('bankref')]);
  const notes = [], ev = {};

  const p = emptyProfile();
  p.employment = opts.employment || 'salaried';
  if (latest) {
    const n = Math.min(3, slips.length), recent = slips.slice(-n);
    p.income = { ...p.income, basic: latest.basic, fixed: Math.round(latest.fixed), variable: Math.round(mean(recent.map(s => s.var))), statutory: Math.round(latest.statutory), loanDeductions: Math.round(latest.loan), net: latest.net };
    ev.basic = latest.basic ? 'auto' : 'missing'; ev.statutory = latest.statutory ? 'auto' : 'check'; ev.net = latest.net ? 'auto' : 'check';
    if (latest.joined && latest.joined.y) {
      const ref = latest.month || { y: new Date().getFullYear(), m: new Date().getMonth() + 1 };
      p.tenureMonths = Math.max(0, monthsBetween(latest.joined, ref)); ev.tenure = 'auto';
    } else ev.tenure = 'check';
    if (latest.status) { p.confirmed = latest.status === 'confirmed'; ev.confirmed = 'auto'; } else ev.confirmed = 'check';
    const names = slips.filter(s => s.month).map(s => `${MONTH_NAMES[s.month.m]} ${s.month.y}`);
    notes.push(`Payslips read: ${slips.length}${names.length ? ' (' + names.join(', ') + ')' : ''}.`);
    for (const s of slips) if (!s.basic) notes.push(`Basic salary not found on the ${s.month ? MONTH_NAMES[s.month.m] + ' ' : ''}payslip. Please check.`);
    p.docs.payslips = new Set(slips.map(s => slipKey(s) || s.pageNo)).size;
  } else { ev.basic = 'missing'; ev.statutory = 'missing'; }

  if (p.employment === 'self_employed' && st.present) { p.se.avgInflows = st.avgCredits; ev.se = 'check'; }
  if (st.present) {
    p.bank = { present: true, months: st.months, avgBalance: st.avgBalance, minBalance: st.minBalance, avgCredits: st.avgCredits, salaryMatches: st.salaryMatches,
      unlistedDebits: st.unlistedDebits, returned: st.returned.length > 0, gambling: st.gambling.length > 0, overdraft: st.overdraft, otherCredits: st.otherCredits };
    p.docs.statementMonths = st.months;
    ev.bank = 'auto';
    notes.push(`Bank statement${st.bank ? ' (' + st.bank + ')' : ''}: ${st.rows} transactions over ${st.months} month${st.months === 1 ? '' : 's'}.`);
    if (st.quality < 0.8) notes.push('Some transaction directions could not be confirmed from the balance column. Please check the totals.');
  } else if (of('statement').length) notes.push('A bank statement page was found, but no transactions could be read. Enter the balances manually.');

  if (cr.verified || cr.bankRef) {
    p.credit = { verified: cr.verified, hasHistory: cr.hasHistory, ctos: cr.ctos, commitments: cr.commitments, arrears: cr.arrears, saa: cr.saa, facilities: cr.facilities, bankRefOk: cr.bankRefOk, accountAgeMonths: cr.accountAgeMonths };
    p.docs.credit = cr.verified; p.docs.bankRef = cr.bankRef;
    if (cr.verified) { notes.push(`Credit report read: ${cr.facilities} facilit${cr.facilities === 1 ? 'y' : 'ies'}, ${cr.arrearsFound ? 'worst arrears ' + (cr.arrears >= 3 ? '3+' : cr.arrears) + ' month(s)' : 'arrears not detected, please confirm'}.`); ev.credit = cr.arrearsFound ? 'auto' : 'check'; }
    if (cr.saaUnsure) notes.push('The report mentions Special Attention / AKPK / legal records. Please confirm none are active.');
    if (cr.bankRef) notes.push(`Bank reference found${cr.accountAgeMonths ? ': account about ' + Math.round(cr.accountAgeMonths / 12) + ' year(s) old' : ''}${cr.bankRefOk === true ? ', conduct satisfactory' : cr.bankRefOk === false ? ', conduct NOT satisfactory' : ''}.`);
  }
  /* bank reference: existing monthly commitments, and additional income that counts only with proof or credits in the statement */
  const br = parseBankRef(of('bankref'));
  if (br.commitments > 0) {
    p.credit.commitments = Math.max(p.credit.commitments || 0, Math.round(br.commitments)); ev.commitments = 'auto';
    const n = br.commitRows.length;
    notes.push(`Bank reference: monthly commitments of ${rmTxt(br.commitments)} read${n ? ` from ${n} line${n === 1 ? '' : 's'}` : ''}. The higher of this and the credit report is used.`);
  }
  if (br.additional > 0) {
    p.income.additional = Math.round(br.additional); ev.additional = 'auto';
    const ai = additionalIncome(p);
    notes.push(`Bank reference: additional income of ${rmTxt(br.additional)} a month. ` + (ai.traced
      ? `Matching credits are in the bank statement in ${ai.hits} of ${ai.months} months, so it is counted.`
      : st.present ? 'No matching credits were found in the bank statement, so it is counted only if the customer can show proof.'
        : 'It is counted only if the customer can show proof, or a bank statement shows it.'));
  }
  const unknown = pages.filter(x => x.type === 'other' || x.type === 'id' || x.type === 'ea');
  if (unknown.length) notes.push(`${unknown.length} page(s) were not recognised as payslip, statement or credit report, or are supporting documents. Change the type under Documents if needed.`);

  return { profile: p, evidence: ev, notes, pages, slips, statement: st, credit: cr, bankRef: br };
}
