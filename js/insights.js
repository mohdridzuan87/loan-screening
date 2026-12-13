/* Plain-language strengths and concerns, shared by the result screen and the report. */
import { rm } from './util.js';
import { normalizeProfile, additionalIncome } from './scoring.js';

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
    const d = nBank.dsr, ds = d.toFixed(0) + '%';
    if (d <= cfg.consComfortDsr) good.push(`DSR ${ds} is healthy for every lender (below ${cfg.consComfortDsr}%)`);
    else if (d <= cfg.bankComfortDsr) good.push(`DSR ${ds} is healthy for most banks (below ${cfg.bankComfortDsr}%); conservative banks prefer below ${cfg.consComfortDsr}%`);
    else if (d <= cfg.tcDsr) bad.push(`DSR ${ds} is above the bank comfort zone of ${cfg.bankComfortDsr}%; Toyota Capital still sees it as healthy (below ${cfg.tcDsr}%)`);
    else if (d <= cfg.bankHighDsr) bad.push(`DSR ${ds} is high commitment for conservative banks (above ${cfg.consHighDsr}%); flexible banks and Toyota Capital may still approve`);
    else if (d <= cfg.bankMaxDsr) bad.push(`DSR ${ds} is high commitment for most banks (above ${cfg.bankHighDsr}%); flexible banks (up to ${cfg.bankMaxDsr}%) and Toyota Capital are the realistic routes`);
    else if (d <= cfg.tcMaxDsr) bad.push(`DSR ${ds} is above every bank limit (${cfg.bankMaxDsr}%); only Toyota Capital may approve it (up to ${cfg.tcMaxDsr}%, case by case)`);
    else bad.push(`DSR ${ds} is above what even Toyota Capital accepts (${cfg.tcCaseDsr}% at the very most, case by case)`);
  } else bad.push('No usable income was found');
  if (bestDsr > 0 && ap.income > 0) {
    const left = Math.min(nBank.ndi, nTc.ndi);
    if (left >= 2000) good.push(`${rm(left)} is left each month after the new instalment`);
    else if (left < 1200) bad.push(`Only ${rm(Math.max(0, left))} is left each month after the new instalment`);
  }
  if (ap.existing > 0 && ap.income > 0 && ap.existing / ap.income > 0.4) bad.push(`Existing commitments of ${rm(ap.existing)} use ${Math.round((ap.existing / ap.income) * 100)}% of income`);
  if (ap.existing === 0 && ap.income > 0) good.push('No existing monthly commitments found');

  // additional income counts only when it is valid
  const ai = additionalIncome(p, cfg);
  if (ai.amount > 0) {
    if (ai.valid) good.push(`Additional income of ${rm(ai.amount)} a month is counted (${ai.traced ? `seen in the bank statement in ${ai.hits} of ${ai.months} months` : 'the customer can show proof'})`);
    else bad.push(`Additional income of ${rm(ai.amount)} a month is not counted until the customer shows proof or it appears in the bank statement`);
  }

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

  // a bigger deposit: smaller loan (less lender risk), lower instalment, better terms to ask for
  if (ap.price > 0 && ap.margin <= cfg.marginMax - 10) good.push(`Deposit of ${rm(ap.deposit)} keeps the loan at ${ap.margin.toFixed(0)}% of the price: less risk for the lender, and a stronger case to ask for a better rate`);
  if (ap.margin > cfg.marginMax) bad.push(`Loan is ${ap.margin.toFixed(0)}% of the price, above the usual ${cfg.marginMax}% margin`);
  if (!p.credit.verified) bad.push('No credit report seen yet, so the result is less certain');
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
  if (!p.credit.verified) l.push('Credit report (check and fix errors before applying)');
  if (!p.docs.bankRef) l.push('Bank reference letter, if the bank or Toyota Capital asks for it');
  l.push('Proof of address (latest utility bill)');
  return l;
}
