# Loan Screening

Free car loan pre-screening for Toyota sales advisors. Pick the model, key in the deposit and tenure, add the customer's payslips, bank statements, credit report and bank reference (several files, or one combined PDF), and get:

- an estimated credit score from 300 to 850, using the CTOS score bands;
- the chance of approval for **local banks** and for **Toyota Capital**;
- the next actions to get the loan approved, with the effect of each one;
- a **3-page report** (PDF) for the customer. The last page has the scoring and the next actions.

Live: <https://mohdridzuan87.github.io/loan-screening/>. It also runs inside SA Hub.

## Private and free

- No server, no API key, no sign-up. Everything is read **in the browser**: text PDFs with pdf.js, scans and photos with Tesseract OCR. The files are vendored in `vendor/`, so it also works offline after the first visit.
- Documents are never uploaded or stored. Only the figures you confirm are saved (history on the device, and in your own Google Drive if you sign in).
- The score is an **estimate**. It is not a CTOS, CCRIS or bank score and it is not a lender decision. The Review step lets the advisor correct every figure that was read.

## Lender DSR limits and the deposit

DSR limits are modelled per lender (Settings, Lender rules; defaults from Wan, 13 Dec 2026): conservative banks (Maybank, Public Bank, CIMB) healthy below 50%, high commitment above 60%, highest 65%; flexible banks (RHB, AmBank, Hong Leong) 55 / 65 / 70%; Toyota Capital 60 / 70 / 75%, up to 80% case by case. The headline bank figure is the better of the two bank groups; both are shown. A saved setting that still equals the old default (65 / 65 / 72) moves to the new default.

A higher deposit counts in three ways, in the engine, the What-if panel and the plan of actions: (1) a smaller loan share (LTV) is less lender risk (up to `ltvBonusMax` points, and the existing penalty above the usual margin); (2) a lower instalment lowers the DSR; (3) a smaller loan is a stronger case for better terms, shown as a tier and an example saving for a `rateRelief` cut, never counted as a promise.

## VSO order button

Step 1 has a **VSO order** button. It lists the advisor's orders from the VSO Order app (same site storage on this device, plus the `Data VSO Order` file in Google Drive when signed in; read only) and fills the customer name and the car variant. The VSO variant text (for example `COROLLA 1.8G A/T`) is matched to the Toyota price list in `js/vso.js`; if a variant is not in the price list (GR86, BZ4X and so on) the name is still filled and the price is typed by hand. `tests/vso.test.mjs` checks all 42 VSO variants.

## Bank reference, commitments and additional income

On the Documents screen, **Add bank reference PDF** marks that file as a bank reference, so it is read as one even if the wording is unusual. From it the app reads:

- **Existing monthly commitments**: the monthly instalment of each facility (a table with an instalment column, or one line per facility such as "Housing loan, monthly instalment RM1,850"), or a stated total. The higher of this and the credit report is used, never the two added together.
- **Additional income**: rental, commission, dividend, part-time or "additional income" lines (yearly figures are divided by 12).

Additional income is counted only when it is **valid**: the customer can show proof (switch on the toggle on the Review screen), or the same credit is seen in the bank statement (a credit within 20% of the amount, or credits whose description names an income source such as rental or commission, in at least 60% of the statement months). It is then counted at `addRecognition` (70% by default, changeable in Settings). Until then it is shown as not counted, and the plan asks for proof. Only the amounts of the other credits are kept in the saved figures, never their descriptions.

## Home and saved screenings

The app opens on **Home**: a list of the customers screened before (name, car, score, bank and Toyota Capital approval, date), a big **New screening** button in the bottom bar, search when there are more than four, and an **In progress** card with **Continue** when a screening was started but has not reached the result. Tap a customer to open the result again; the bin icon deletes it. The clock button and the app name at the top, and **Home** (the Back button on the Loan screen), bring you back to Home. A screening is saved when it reaches the result. A **Google Drive** line at the top of Home shows whether the list is synced (ring, last sync time, `Sync now`, or `Sign in with Google` when not connected); the list merges with the copy in Drive on every sync, so customers screened on another phone appear here too. What was typed so far is kept as a draft when you go to Home.

When a newer version of the app has been installed in the background, it is loaded the next time you are on Home (the service worker cache is `loan-screening-v2`, and scripts are fetched with `no-cache`).

## Progress ring

Reading a file and syncing with Google Drive show a round badge (`js/ring.js`, plain SVG, no library). A down arrow turns into a wavy line while a white ring fills around the edge and the percentage sits underneath; the wave settles flat as it reaches 100%, then the line turns into a tick. If it fails, the badge turns red, shakes once and keeps a dash. It is used for each file on the Documents screen (plus a large ring under the list), for the Google Drive line in Settings and for the "checking Google Drive" note in the VSO order list. With "reduce motion" switched on it changes state without the movement.

## Google Drive sync

Same sign-in and file as SA Hub (Google client ID and token Worker are public identifiers, not secrets). History and settings sync as one JSON file, `Data Loan Screening`, in the `SA Hub Data` folder. Report PDFs can optionally be saved in `Loan Screening Reports`.

## Auto-update every 3 days

`.github/workflows/refresh-data.yml` runs on days 1, 4, 7, ... of each month at 21:20 UTC. It downloads the public Toyota prices and rebates published by the Toyota Loan Calculator site into `data/prices.json` and `data/rebates.json`, and writes `data/meta.json`.

It only reads public JSON and only commits inside this repository, with its own `concurrency` group and a time slot no other repo uses, so it cannot overlap with or interfere with other GitHub updates. If a download fails or looks wrong, the old data is kept.

## Develop

```
npm install      # dev tools only (pdf-lib for the sample documents, resvg for icons)
npm run serve    # http://localhost:8090/
npm test         # scoring and document-reading tests
npm run samples  # rebuild the made-up sample documents in samples/
npm run refresh  # fetch prices and rebates now
```

| Path | What it does |
| --- | --- |
| `js/scoring.js` | Score, approval chance, recommendations (DSR, NDI, flat-rate hire purchase, EZ Beli) |
| `js/extract.js`, `js/parse.js` | Read PDFs and photos, classify pages, parse payslips, statements, credit reports |
| `js/report.js`, `js/pdfwrite.js` | The 3-page report and the PDF writer |
| `js/drive.js`, `js/store.js` | Google Drive sync and local storage |
| `js/vso.js` | VSO orders to customer name and price-list variant |
| `js/ring.js` | The progress ring (reading and syncing: wave, tick, dash) |
| `js/steps.js`, `js/result.js`, `js/sheets.js`, `js/app.js` | The screens |

The sample documents use made-up names (SAMPLE CUSTOMER, SAMPLE BANK BERHAD). Third-party code in `vendor/` keeps its own licences.
