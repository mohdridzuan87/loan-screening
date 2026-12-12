/* Plain-language strengths and concerns, shared by the result screen and the report. */
import { rm } from './util.js';
import { normalizeProfile } from './scoring.js';

export function insights(profile, ap, cfg) {
  const p = normalizeProfile(profile);
  const good = [], bad = [];
  const inst = ap.standardInstalment, nBank = ap.bank, nTc = ap.toyota;
  const bestDsr = Math.min(nBank.dsr, nTc.dsr);

  // conduct
  if (p.credit.verified && p.credit.arrears === 0 && !p.credit.saa) good.push('Clean credit report: no arrears in the last 12 months');
  if (p.credit.arrears >= 1) bad.push(`${p.credit.arrears >= 3 ? '3 or more' : p.credit.arrears} month(s) of arrears in the last 12 months`);
  if (p.credit.saa) bad.push('Special Attention Account, AKPK or legal record');
  if (p.bank.returned) bad.push('Returned cheques seen in the bank statement');
  if (p.bank.gambling) bad.push('Gambling or unlicensed lender transactions seen');
  if (p.bank.overdraft) bad.push('Account often near zero or overdrawn');
  if (p.credit.bankRefOk === false) bad.push('Bank reference is not satisfactory');
  if (p.credit.bankRefOk === true) good.push('Bank reference confirms satisfactory conduct');

  // debt service
  if (ap.income > 0) {
    if (nBank.dsr <= cfg.bankComfortDsr) good.push(`DSR ${nBank.dsr.toFixed(0)}% is inside the bank comfort zone (up to ${cfg.bankComfortDsr}%)`);
    else if (nBank.dsr <= cfg.bankMaxDsr) bad.push(`DSR ${nBank.dsr.toFixed(0)}% is above the bank comfort zone of ${cfg.bankComfortDsr}%`);
    else bad.push(`DSR ${nBank.dsr.toFixed(0)}% is above what most banks accept (${cfg.bankMaxDsr}%)`);
  } else bad.push('No usable income was found');
  if (bestDsr > 0 && ap.income > 0) {
    const left = Math.min(nBank.ndi, nTc.ndi);
    if (left >= 2000) good.push(`${rm(left)} is left each month after the new instalment`);
    else if (left < 1200) bad.push(`Only ${rm(Math.max(0, left))} is left each month after the new instalment`);
  }
  if (ap.existing > 0 && ap.income > 0 && ap.existing / ap.income > 0.4) bad.push(`Existing commitments of ${rm(ap.existing)} use ${Math.round((ap.existing / ap.income) * 100)}% of income`);
  if (ap.existing === 0 && ap.income > 0) good.push('No existing monthly commitments found');

  // cash and job
  if (p.bank.present) {
    if (p.bank.salaryMatches === true) good.push('Salary credits in the bank match the payslips');
    if (p.bank.salaryMatches === false && p.employment !== 'self_employed') bad.push('Salary in the bank does not match the payslip net pay');
    if (inst > 0 && p.bank.avgBalance >= 3 * inst) good.push(`Average balance of ${rm(p.bank.avgBalance)} covers about ${Math.floor(p.bank.avgBalance / inst)} instalments`);
    else if (inst > 0 && p.bank.avgBalance < inst) bad.push(`Average balance of ${rm(p.bank.avgBalance)} is below one instalment`);
  }
  if (p.employment === 'self_employed') {
    if (p.tenureMonths >= 24) good.push(`Business running for ${Math.floor(p.tenureMonths / 12)} year(s)`);
    else bad.push('Business is less than 2 years old');
  } else if (p.confirmed && p.tenureMonths >= 24) good.push(`Confirmed staff, ${Math.floor(p.tenureMonths / 12)} year(s) in service`);
  else if (!p.confirmed) bad.push('Not yet a confirmed staff (probation or contract)');
  else if (p.tenureMonths < 12) bad.push('Less than 12 months with the current employer');

  if (ap.margin > cfg.marginMax) bad.push(`Loan is ${ap.margin.toFixed(0)}% of the price, above the usual ${cfg.marginMax}% margin`);
  if (!p.credit.verified) bad.push('No CCRIS or CTOS report seen yet, so the result is less certain');
  return { good: good.slice(0, 5), bad: bad.slice(0, 5) };
}

/* documents the customer should bring, based on what is missing */
export function bringList(profile) {
  const p = normalizeProfile(profile);
  const l = ['IC (front and back) and a valid driving licence'];
  if (p.employment === 'self_employed') {
    l.push('SSM profile and the latest Form B or BE with tax receipt');
    l.push('6 months of business and personal bank statements');
  } else {
    l.push(`${p.docs.payslips >= 3 ? 'Latest 3 months of payslips (have)' : 'Latest 3 months of payslips'}`);
    l.push('EA form, if overtime, commission or bonus should be counted');
    l.push(`${p.docs.statementMonths >= 3 ? '3 to 6 months of bank statements (have)' : '3 to 6 months of bank statements (salary account)'}`);
  }
  if (!p.credit.verified) l.push('CCRIS or CTOS report (check and fix errors before applying)');
  if (!p.docs.bankRef) l.push('Bank reference letter, if the bank or Toyota Capital asks for it');
  l.push('Proof of address (latest utility bill)');
  return l;
}
