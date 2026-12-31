import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDevotechCmdRecipes,
  DevotechDumpCollector,
  mergeById,
  unescapePgCopyField,
} from './devotechImportEngine.ts';

test('unescapePgCopyField handles SQL nulls, tabs, newlines and backslashes', () => {
  assert.equal(unescapePgCopyField('\\N'), '');
  assert.equal(unescapePgCopyField('Hello\\tWorld\\nLine2'), 'Hello\tWorld\nLine2');
  assert.equal(unescapePgCopyField('E:\\\\Backup\\\\ali.sql'), 'E:\\Backup\\ali.sql');
  assert.equal(unescapePgCopyField('  UBL BANK   '), 'UBL BANK');
});

test('DevotechDumpCollector auto-detects bank from heads/cash_deps, rolls forward opening balances, and maps all 6 areas', () => {
  const dump = `
COPY public.heads (headid, headname, type, opening) FROM stdin;
101\tAL-MADINA PHARMACY\tparties\t1000
201\tGUL TAJ\tsalemen\t500
301\tDR AHMED MR\tmedreps\t-200
342\tUBL BANK\theads\t0
401\tLISKO PHARMA\tcomps\t0
501\tEXPENSE\theads\t0
\\.
COPY public.areas (areaid, areaname, cityid) FROM stdin;
1\tTHALL\t1
\\.
COPY public.cities (cityid, cityname, regid) FROM stdin;
1\tKOHAT\t1
\\.
COPY public.pdtls (headid, address, areaid, phone, mobile, person, ntn, code, active, licenceno, licencedate, licenceno2, licencedate2, crlimit, smid, type) FROM stdin;
101\tMain Bazar\t1\t0922\t03001234567\tHaji Sahab\t123456\t4223\tt\tDL-99\t2027-05-01\t\\N\t\\N\t50000\t201\t1
\\.
COPY public.smdtls (headid, address, phone, mobile, active, cnic, crlimit) FROM stdin;
201\tKohat\t\t03110001111\tt\t14301\t100000
\\.
COPY public.mrdtls (headid, grpid, shortname, address, phone, mobile, active, crlimit) FROM stdin;
301\t1\tMR-A\tKohat\t\t03330002222\tt\t25000
\\.
COPY public.compdtls (headid, address, cityid, phone, person, mobile, active, ntn, email, code) FROM stdin;
401\tLahore\t1\t\t\t\tt\t\t\tLSK
\\.
COPY public.grps (grpid, grpname, compid) FROM stdin;
1\tLISKO-A\t401
\\.
COPY public.items (itemid, itemfname, itemname, grpid, code, pprice, tprice, rprice, nprice, compname, packing, active, fridge, drugtype) FROM stdin;
10\tHILIN 75MG\tHILIN\t1\tH75\t80\t85\t100\t75\tLISKO\tTAB\tt\tf\t
\\.
COPY public.batches (batchid, itemid, batchname, date, edate, nprice, tprice, rprice, rmn, opn_bonus, hold) FROM stdin;
50\t10\tB-001\t2025-11-01\t2027-11-01\t75\t85\t100\t20\t2\tf
\\.
COPY public.sales (saleid, invno, date, partyid, smid, acnton, acntid, note, crdays, acntterm, stockamt, netamt, discamt, discamt2, wht_rate, wht_amt, cash, compid, bookerid) FROM stdin;
1\t1001\t2025-12-10\t101\t201\tParty\t101\t\t15\tCredit\t400\t500\t0\t0\t0.5\t2.5\tf\t0\t0
2\t1002\t2026-02-15\t101\t201\tSaleman\t201\t\t0\tCredit\t800\t900\t0\t0\t0\t0\tf\t0\t0
3\t1003\t2026-03-01\t101\t201\tMed.Rep.\t301\t\t0\tCredit\t600\t700\t0\t0\t0\t0\tf\t0\t0
\\.
COPY public.sitems (saleid, sno, itemid, batchid, qty, bqty, price, tprice, discamt, sdiscamt, amt) FROM stdin;
1\t1\t10\t50\t5\t0\t100\t85\t0\t0\t500
2\t1\t10\t50\t9\t1\t100\t85\t0\t0\t900
3\t1\t10\t50\t7\t0\t100\t85\t0\t0\t700
\\.
COPY public.srtrn (srid, saleid, date, return, reason, stockamt, netamt) FROM stdin;
1\t1\t2026-02-20\tfull\texpiry\t100\t150
\\.
COPY public.sritems (srid, sno, qty, bqty, amt) FROM stdin;
1\t1\t2\t0\t150
\\.
COPY public.cash_deps (typeid, bankid, bankno, bankdate, amt) FROM stdin;
1\t342\tSLIP-1\t2026-01-10\t50000
\\.
COPY public.crcpts_misc (typeid, date, headid, reason, amt, term, termno, bankid, bankno, smid, compid, remarks, source, sourceid) FROM stdin;
1\t2026-02-01\t101\tCash recovery\t300\tCash\t\t0\t\t201\t0\t\tcrvs\t1
\\.
COPY public.cpymnts_misc (typeid, date, headid, reason, amt, bankid, bankno, type, remarks, smid, compid, slipno) FROM stdin;
1\t2026-02-05\t501\tOffice tea\t200\t0\t\t1\t\t0\t0\t
2\t2026-02-06\t401\tOnline payment\t10000\t342\tCHQ-9\t1\t\t0\t0\t
\\.
COPY public.crvs (typeid, no, date, smid, remarks) FROM stdin;
99\t99\t2029-12-31\t201\ttypo date
\\.
COPY public.jvs (typeid, title, vno, date) FROM stdin;
7\tAdjustment Entry\t2\t2026-01-07
\\.
COPY public.jvtrans (typeid, sno, mode, headid, detail, amt) FROM stdin;
7\t1\tDebit \t342\tBank in\t1000
7\t2\tCredit\t101\tParty cr\t1000
\\.
COPY public.headled (headid, type, typeid, date, detail, amt, cash) FROM stdin;
101\tsales\t1\t2025-12-10\tINV 1001\t500\tf
101\tcrcpts_misc\t1\t2026-02-01\tCash rec\t-300\tt
201\tsales\t2\t2026-02-15\tINV 1002\t900\tf
301\tsales\t3\t2026-03-01\tINV 1003\t700\tf
342\tcash_deps\t1\t2026-01-10\tDep\t50000\tf
342\tbank-wid\t2\t2026-02-06\tWithdraw\t-10000\tf
\\.
`.trim().split('\n');

  const collector = new DevotechDumpCollector();
  collector.startFile('test_dump.sql');
  for (const line of dump) collector.processLine(line);

  // Filter from 2026-01-01 onwards: INV 1001 (+500 on 2025-12-10) should roll into Party 101 opening!
  const scan = collector.buildScanResult({ preset: '2026', fromDate: '', toDate: '' }, 'Tester');

  assert.equal(scan.totals.banksCount, 1);
  assert.equal(scan.bankSummaries[0].name, 'UBL BANK');
  assert.equal(scan.bankSummaries[0].source, 'heads_auto');
  assert.equal(scan.bankSummaries[0].totalIn, 50000);
  assert.equal(scan.bankSummaries[0].totalOut, 10000);
  assert.equal(scan.bankSummaries[0].closingBalance, 40000);

  // Customer 101: opening 1000 + pre-2026 sale 500 = 1500 opening; -300 receipt = 1200 closing
  const cust = scan.payload.customers[0];
  assert.equal(cust.balance, 1200);
  const custOb = scan.payload.partyLedgerNotes.find((n) => n.id === 'devo_open_p_101');
  assert.equal(custOb?.amount, 1500);

  // Sales in 2026 only (1002 & 1003)
  assert.equal(scan.totals.salesInvoiceCount, 2);
  assert.equal(scan.totals.salesReturnCount, 1);

  // Salesman & MedRep credits separated
  assert.equal(scan.salesmanSummaries[0].closingBalance, 1400); // 500 + 900
  assert.equal(scan.salesmanSummaries[0].salesCount, 1);
  assert.equal(scan.medRepSummaries[0].closingBalance, 500); // -200 + 700
  assert.equal(scan.medRepSummaries[0].salesCount, 1);

  // Balanced JV
  assert.equal(scan.totals.jvCount, 1);
  assert.equal(scan.payload.journalVouchers[0].totalDebit, 1000);
  assert.equal(scan.payload.journalVouchers[0].totalCredit, 1000);

  // Warnings: bankdtls empty + future typo date
  assert.ok(scan.warnings.some((w) => w.code === 'BANKDTLS_EMPTY'));
  assert.ok(scan.warnings.some((w) => w.code === 'FUTURE_TYPO_DATES'));

  // Expense captured from cpymnts_misc head 501
  assert.equal(scan.payload.expenses.length, 1);
  assert.equal(scan.payload.expenses[0].amount, 200);
});

test('mergeById and CMD recipes work cleanly', () => {
  const merged = mergeById(
    [{ id: 'a', v: 1 }, { id: 'b', v: 2 }],
    [{ id: 'b', v: 99 }, { id: 'c', v: 3 }],
    'merge'
  );
  assert.deepEqual(merged, [{ id: 'a', v: 1 }, { id: 'b', v: 99 }, { id: 'c', v: 3 }]);
  const replaced = mergeById([{ id: 'a', v: 1 }], [{ id: 'c', v: 3 }], 'replace');
  assert.deepEqual(replaced, [{ id: 'c', v: 3 }]);

  const recipes = buildDevotechCmdRecipes('E:\\Devomanager\\backup\\real.backup');
  assert.ok(recipes.gzipFullCmd.includes('pg_restore.exe'));
  assert.ok(recipes.splitMastersCmd.includes('-t heads'));
  assert.ok(recipes.splitCashBankLedgerCmd.includes('-t headled'));
});
