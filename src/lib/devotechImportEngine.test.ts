import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  buildDevotechCmdRecipes,
  classifyUnmappedDevotechTable,
  detectDevotechFileFormat,
  detectSqlContainer,
  detectTextEncoding,
  DevotechDumpCollector,
  mergeById,
  scanDevotechSqlFiles,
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

  // Sales Return item-level join (sritems.sno -> sitems.sno) preserves exact company, item, batch & qty
  assert.equal(scan.payload.pharmaReturns.length, 1);
  assert.equal(scan.payload.pharmaReturns[0].company, 'LISKO PHARMA');
  assert.equal(scan.payload.pharmaReturns[0].prodCode, 'H75');
  assert.equal(scan.payload.pharmaReturns[0].prodName, 'HILIN 75MG');
  assert.equal(scan.payload.pharmaReturns[0].batchCode, 'B-001');
  assert.equal(scan.payload.pharmaReturns[0].qty, 2);
  assert.equal(scan.payload.pharmaReturns[0].totalAmount, 150);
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
  assert.ok(recipes.gzipFullCmd.includes('[IO.File]::OpenRead'));
  assert.ok(recipes.compressExistingSqlCmd.includes('GZipStream'));
  assert.ok(recipes.splitMastersCmd.includes('-t heads'));
  assert.ok(recipes.splitCashBankLedgerCmd.includes('-t headled'));
});

test('detectDevotechFileFormat distinguishes gzip, raw PGDMP backup, zip, and plain SQL', () => {
  assert.equal(detectDevotechFileFormat(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), 'renamed.sql'), 'gzip');
  assert.equal(detectDevotechFileFormat(new Uint8Array([0x50, 0x47, 0x44, 0x4d, 0x50]), 'ali.backup'), 'pg_custom_backup');
  assert.equal(detectDevotechFileFormat(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'dump.zip'), 'zip');
  assert.equal(detectDevotechFileFormat(new Uint8Array([0x43, 0x4f, 0x50, 0x59]), 'dump.sql'), 'plain_sql');
});

test('scanDevotechSqlFiles decompresses real .sql.gz stream and strips UTF-8 BOM', async () => {
  const sqlWithBom = `\uFEFFCOPY public.heads (headid, headname, type, opening) FROM stdin;
101\tAL-NOOR PHARMACY\tparties\t2500
342\tMEEZAN BANK\theads\t0
\\.
COPY public.pdtls (headid, address, areaid, phone, mobile, person, ntn, code, active, licenceno, licencedate, licenceno2, licencedate2, crlimit, smid, type) FROM stdin;
101\tBazar\t1\t\t0300\tAli\t\tP101\tt\t\t\\N\t\t\\N\t0\t0\t1
\\.
COPY public.headled (headid, type, typeid, date, detail, amt, cash) FROM stdin;
342\tcash_deps\t1\t2026-03-01\tDeposit\t15000\tf
\\.
`;
  const gzBytes = gzipSync(Buffer.from(sqlWithBom, 'utf8'));
  const file = new File([gzBytes], 'haramkht2026_full.sql.gz', { type: 'application/gzip' });

  const { scan } = await scanDevotechSqlFiles([file], { preset: 'all', fromDate: '', toDate: '' }, undefined, 'GzipTest');
  assert.equal(scan.totals.customersCount, 1);
  assert.equal(scan.payload.customers[0].balance, 2500);
  assert.equal(scan.totals.banksCount, 1);
  assert.equal(scan.bankSummaries[0].name, 'MEEZAN BANK');
  assert.equal(scan.bankSummaries[0].totalIn, 15000);
});

test('scanDevotechSqlFiles rejects raw PGDMP .backup and .zip with clear messages', async () => {
  const pgFile = new File([new Uint8Array([0x50, 0x47, 0x44, 0x4d, 0x50, 0x01])], 'real.backup');
  await assert.rejects(
    () => scanDevotechSqlFiles([pgFile], { preset: 'all', fromDate: '', toDate: '' }),
    /raw PostgreSQL \.backup/
  );
  const zipFile = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'dump.zip');
  await assert.rejects(
    () => scanDevotechSqlFiles([zipFile], { preset: 'all', fromDate: '', toDate: '' }),
    /\.zip archive/
  );
});

test('detectSqlContainer and detectTextEncoding identify magic bytes accurately', () => {
  assert.equal(detectSqlContainer(new Uint8Array([])), 'empty');
  assert.equal(detectSqlContainer(new Uint8Array([0x1f, 0x8b, 0x08, 0x00])), 'gzip');
  assert.equal(detectSqlContainer(new TextEncoder().encode('PGDMP\x01\x0e')), 'pgdmp');
  assert.equal(detectSqlContainer(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14])), 'zip');
  assert.equal(detectSqlContainer(new TextEncoder().encode('-- PostgreSQL dump')), 'plain');
  assert.equal(detectTextEncoding(new Uint8Array([0xff, 0xfe, 0x43, 0x00])), 'utf-16le');
  assert.equal(detectTextEncoding(new Uint8Array([0xfe, 0xff, 0x00, 0x43])), 'utf-16be');
  assert.equal(detectTextEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x43])), 'utf-8');
});

test('scanDevotechSqlFiles handles quoted uppercase COPY headers, misnamed .sql.gz, UTF-16LE, 0-byte, and INSERT-only dumps', async () => {
  const filter = { preset: 'all' as const, fromDate: '', toDate: '' };
  const sql = [
    'COPY "public"."HEADS" ("headid", "headname", "type", "opening") FROM stdin;',
    '343\tHBL BANK\theads\t1000',
    '\\.',
    '',
  ].join('\r\n');

  const misnamed = new File([new TextEncoder().encode(sql)], 'backup.sql.gz');
  const res1 = await scanDevotechSqlFiles([misnamed], filter);
  assert.equal(res1.scan.totals.banksCount, 1);

  const utf16 = new Uint8Array(2 + sql.length * 2);
  utf16[0] = 0xff;
  utf16[1] = 0xfe;
  for (let i = 0; i < sql.length; i++) {
    const code = sql.charCodeAt(i);
    utf16[2 + i * 2] = code & 0xff;
    utf16[2 + i * 2 + 1] = code >> 8;
  }
  const utf16File = new File([utf16], 'utf16_dump.sql');
  const res2 = await scanDevotechSqlFiles([utf16File], filter);
  assert.equal(res2.scan.totals.banksCount, 1);
  assert.equal(res2.scan.bankSummaries[0].name, 'HBL BANK');

  await assert.rejects(() => scanDevotechSqlFiles([new File([], 'empty.sql.gz')], filter), /khali \(0 bytes\)/i);
  await assert.rejects(
    () => scanDevotechSqlFiles([new File([new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xde, 0xad, 0xbe, 0xef])], 'broken.sql.gz')], filter),
    /decompress nahi ho saki/i
  );
  await assert.rejects(
    () => scanDevotechSqlFiles([new File([new TextEncoder().encode("INSERT INTO heads VALUES (1, 'A');\n")], 'inserts.sql')], filter),
    /INSERT INTO/i
  );
});

test('classifyUnmappedDevotechTable and scan.unmappedTables detect and rank missing ERP features', () => {
  assert.equal(classifyUnmappedDevotechTable('prtrn'), 'Purchase Returns (Company)');
  assert.equal(classifyUnmappedDevotechTable('stock_damage'), 'Stock Adjustments / Expiry & Claims');
  assert.equal(classifyUnmappedDevotechTable('godown_transfer'), 'Warehouse / Stock Transfer');
  assert.equal(classifyUnmappedDevotechTable('pdc_cheques'), 'PDC Cheques / Bank Reconciliation');
  assert.equal(classifyUnmappedDevotechTable('mystery_xyz'), 'Other Devotech Table (Review)');

  const lines = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '342\tUBL BANK\theads\t0',
    '\\.',
    'COPY public.prtrn (prid, date) FROM stdin;',
    '1\t2026-01-01',
    '\\.',
    'COPY public.stock_damage (id, qty) FROM stdin;',
    '1\t5',
    '2\t3',
    '3\t1',
    '\\.',
    'COPY public.godown_transfer (id, qty) FROM stdin;',
    '1\t2',
    '2\t4',
    '\\.',
  ];
  const collector = new DevotechDumpCollector();
  collector.startFile('gap_test.sql');
  for (const line of lines) collector.processLine(line);
  const scan = collector.buildScanResult({ preset: 'all', fromDate: '', toDate: '' }, 'Tester');
  assert.ok(!scan.unmappedTables.some((t) => t.table === 'heads'));
  assert.deepEqual(
    scan.unmappedTables.map((t) => [t.table, t.rowCount, t.suggestedFeature]),
    [
      ['stock_damage', 3, 'Stock Adjustments / Expiry & Claims'],
      ['godown_transfer', 2, 'Warehouse / Stock Transfer'],
      ['prtrn', 1, 'Purchase Returns (Company)'],
    ]
  );
});

test('cleanup filter skips inactive, pre-July dormant, and zero-stock batches while reporting stats', () => {
  const dump = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '101\tACTIVE RECENT PARTY\tparties\t1000',
    '102\tINACTIVE PARTY\tparties\t500',
    '103\tDORMANT MAY PARTY\tparties\t300',
    '201\tACTIVE SM\tsalemen\t0',
    '202\tINACTIVE SM\tsalemen\t0',
    '301\tACTIVE MR\tmedreps\t0',
    '302\tDORMANT MR\tmedreps\t0',
    '401\tACTIVE COMP\tcomps\t0',
    '402\tINACTIVE COMP\tcomps\t0',
    '\\.',
    'COPY public.pdtls (headid, address, areaid, phone, mobile, person, ntn, code, active, licenceno, licencedate, licenceno2, licencedate2, crlimit, smid, type) FROM stdin;',
    '101\tBazar\t1\t\t\tA\t\tP101\tt\t\t\\N\t\t\\N\t0\t201\t1',
    '102\tBazar\t1\t\t\tB\t\tP102\tf\t\t\\N\t\t\\N\t0\t201\t1',
    '103\tBazar\t1\t\t\tC\t\tP103\tt\t\t\\N\t\t\\N\t0\t201\t1',
    '\\.',
    'COPY public.smdtls (headid, address, phone, mobile, active, cnic, crlimit) FROM stdin;',
    '201\tKohat\t\t\tt\t\t0',
    '202\tKohat\t\t\tf\t\t0',
    '\\.',
    'COPY public.mrdtls (headid, grpid, shortname, address, phone, mobile, active, crlimit) FROM stdin;',
    '301\t1\tMR-A\tKohat\t\t\tt\t0',
    '302\t1\tMR-B\tKohat\t\t\tt\t0',
    '\\.',
    'COPY public.compdtls (headid, address, cityid, phone, person, mobile, active, ntn, email, code) FROM stdin;',
    '401\tLahore\t1\t\t\t\tt\t\t\tC1',
    '402\tLahore\t1\t\t\t\tf\t\t\tC2',
    '\\.',
    'COPY public.items (itemid, itemfname, itemname, grpid, code, pprice, tprice, rprice, nprice, compname, packing, active, fridge, drugtype) FROM stdin;',
    '10\tACTIVE ITEM\tACT\t1\tI10\t10\t12\t15\t9\tC1\tTAB\tt\tf\t',
    '11\tINACTIVE ITEM\tINA\t1\tI11\t10\t12\t15\t9\tC1\tTAB\tf\tf\t',
    '12\tDORMANT ITEM\tDOR\t1\tI12\t10\t12\t15\t9\tC1\tTAB\tt\tf\t',
    '\\.',
    'COPY public.batches (batchid, itemid, batchname, date, edate, nprice, tprice, rprice, rmn, opn_bonus, hold) FROM stdin;',
    '50\t10\tB-ACTIVE\t2026-08-01\t2027-08-01\t9\t12\t15\t10\t0\tf',
    '51\t10\tB-EMPTY\t2026-08-01\t2027-08-01\t9\t12\t15\t0\t0\tf',
    '52\t12\tB-OLD\t2026-03-01\t2027-03-01\t9\t12\t15\t5\t0\tf',
    '\\.',
    'COPY public.sales (saleid, invno, date, partyid, smid, acnton, acntid, note, crdays, acntterm, stockamt, netamt, discamt, discamt2, wht_rate, wht_amt, cash, compid, bookerid) FROM stdin;',
    '1\t1001\t2026-08-10\t101\t201\tParty\t101\t\t0\tCredit\t100\t100\t0\t0\t0.5\t0.5\tf\t0\t0',
    '2\t1002\t2026-05-10\t103\t201\tParty\t103\t\t0\tCredit\t200\t200\t0\t0\t0\t0\tf\t0\t0',
    '3\t1003\t2026-08-15\t101\t201\tMed.Rep.\t301\t\t0\tCredit\t300\t300\t0\t0\t0\t0\tf\t0\t0',
    '\\.',
    'COPY public.sitems (saleid, sno, itemid, batchid, qty, bqty, price, tprice, discamt, sdiscamt, amt) FROM stdin;',
    '1\t1\t10\t50\t1\t0\t100\t100\t0\t0\t100',
    '2\t1\t12\t52\t1\t0\t200\t200\t0\t0\t200',
    '\\.',
    'COPY public.headled (headid, type, typeid, date, detail, amt, cash) FROM stdin;',
    '101\tsales\t1\t2026-08-10\tINV 1001\t100.5\tf',
    '102\tcrcpts_misc\t1\t2026-08-12\tLate rec on inactive\t-100\tt',
    '103\tsales\t2\t2026-05-10\tINV 1002\t200\tf',
    '401\tpurc\t1\t2026-08-01\tGRN 1\t-500\tf',
    '301\tsales\t3\t2026-08-15\tINV 1003\t300\tf',
    '302\tcrcpts_misc\t2\t2026-04-01\tOld MR rec\t-50\tt',
    '\\.',
  ];

  const collector = new DevotechDumpCollector();
  collector.startFile('cleanup.sql');
  for (const line of dump) collector.processLine(line);

  const scan = collector.buildScanResult(
    { preset: 'all', fromDate: '', toDate: '' },
    'Tester',
    { ignoreInactive: true, ignoreDormantBeforeDate: '2026-07-01', ignoreZeroStockBatches: true }
  );

  assert.equal(scan.totals.customersCount, 1);
  assert.equal(scan.payload.customers[0].custCode, 'P101');
  assert.equal(scan.skippedStats.partiesSkipped, 2);
  assert.equal(scan.skippedStats.partiesInactiveWithRecentTxn, 1);
  assert.equal(scan.skippedStats.skippedPartyBalance, 900); // 102: 400 + 103: 500
  assert.equal(scan.totals.salesmanCount, 1);
  assert.equal(scan.totals.medRepCount, 1);
  assert.equal(scan.totals.vendorCount, 1);
  assert.equal(scan.totals.productCount, 1);
  assert.equal(scan.totals.batchCount, 1);
  assert.equal(scan.skippedStats.zeroStockBatchesSkipped, 1);
  // Invoice total includes WHT (100 + 0.50 = 100.50)
  assert.equal(scan.payload.invoices[0].totalAmount, 100.5);
  assert.equal(scan.totals.salesWhtTotal, 0.5);
  // Non-party MR invoice uses consistent MR-A code instead of raw headid 301
  const mrNote = scan.payload.partyLedgerNotes.find((n) => n.id === 'devo_inv_cr_3');
  assert.equal(mrNote?.custCode, 'MR-A');
  assert.ok(scan.warnings.some((w) => w.code === 'INACTIVE_PARTIES_WITH_TXN'));
});

test('Devotech import reconciles Party Monthly Closing to exact Rs. 0 including salepymnts, cpymnts_misc, purc, trans, jvs, WHT, and bank-wid', async () => {
  const { buildPartyMonthlyClosing } = await import('./devotechReportsEngine.ts');
  const dump = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '101\tAL-HARRAM CHEMIST\tparties\t1000',
    '201\tIMRAN SM\tsalemen\t0',
    '342\tMEEZAN BANK\theads\t5000',
    '\\.',
    'COPY public.pdtls (headid, address, areaid, phone, mobile, person, ntn, code, active, licenceno, licencedate, licenceno2, licencedate2, crlimit, smid, type) FROM stdin;',
    '101\tMain\t1\t\t\tOwner\t\tP101\tt\t\t\\N\t\t\\N\t0\t201\t1',
    '\\.',
    'COPY public.smdtls (headid, address, phone, mobile, active, cnic, crlimit) FROM stdin;',
    '201\tKohat\t\t\tt\t\t0',
    '\\.',
    'COPY public.sales (saleid, invno, date, partyid, smid, acnton, acntid, note, crdays, acntterm, stockamt, netamt, discamt, discamt2, wht_rate, wht_amt, cash, compid, bookerid) FROM stdin;',
    '1\t101\t2026-08-01\t101\t201\tParty\t101\t\t0\tCredit\t1200\t1000\t100\t0\t2.5\t25\tf\t0\t0',
    '2\t102\t2026-08-02\t101\t201\tSaleman\t201\t\t0\tCredit\t500\t500\t0\t0\t0\t0\tf\t0\t0',
    '\\.',
    'COPY public.salepymnts (type, typeid, saleid, date, amt, smid, compid, term, termno, bankid, bankno, remarks) FROM stdin;',
    'cash\t10\t1\t2026-08-05\t400\t201\t0\tCash\t\t0\t\tPartial inv payment',
    '\\.',
    'COPY public.cpymnts_misc (typeid, date, headid, reason, amt, bankid, bankno, type, remarks, smid, compid, slipno) FROM stdin;',
    '20\t2026-08-06\t101\tParty refund\t150\t0\t\t1\t\t0\t0\t',
    '\\.',
    'COPY public.headled (headid, type, typeid, date, detail, amt, cash) FROM stdin;',
    '101\tsales\t1\t2026-08-01\tINV 101\t1025\tf',
    '101\tsales-party\t2\t2026-08-02\tAccounted on IMRAN SM\t0\tf',
    '101\tcrcpts_sales\t10\t2026-08-05\tInv pmt\t-400\tt',
    '101\tcpymnts_misc\t20\t2026-08-06\tRefund\t150\tt',
    '101\tpurc\t30\t2026-08-07\tDual vendor purchase\t-300\tf',
    '101\ttrans\t40\t2026-08-08\tTransfer debit\t100\tf',
    '101\tjvs\t50\t2026-08-09\tJV credit\t-75\tf',
    '342\tbank-wid\t60\t2026-08-10\tDrawn cheque 1\t-2000\tt',
    '\\.',
  ];

  const collector = new DevotechDumpCollector();
  collector.startFile('recon.sql');
  for (const line of dump) collector.processLine(line);

  const scan = collector.buildScanResult({ preset: 'all', fromDate: '', toDate: '' }, 'Tester');
  // Expected closing for 101: 1000 + 1025 - 400 + 150 - 300 + 100 - 75 = 1500
  assert.equal(scan.payload.customers[0].balance, 1500);
  // Zero variance BEFORE any adjustment note!
  assert.equal(scan.totals.reconciliationVarianceRaw, 0);
  assert.equal(scan.totals.reconciliationAdjustmentCount, 0);
  // Bank withdrawal captured in cashBookEntries
  assert.equal(scan.totals.bankWithdrawalCount, 1);
  assert.ok(scan.payload.cashBookEntries.some((e) => e.id.startsWith('devo_bwid_') && e.type === 'out' && e.amount === 2000));
  // salepymnts captured as RecoveryVoucher
  assert.ok(scan.payload.recoveryVouchers.some((v) => v.id === 'devo_rv_sp_10_1' && v.totalAmount === 400));
  // Salesman debit note uses SM-0001 instead of raw 201
  assert.equal(scan.payload.partyLedgerNotes.find((n) => n.id === 'devo_inv_cr_2')?.custCode, 'SM-0001');

  const closing = buildPartyMonthlyClosing({
    customers: scan.payload.customers,
    invoices: scan.payload.invoices,
    distributionSales: scan.payload.distributionSales,
    stockBatches: scan.payload.stockBatches,
    cashBookEntries: scan.payload.cashBookEntries,
    recoveryVouchers: scan.payload.recoveryVouchers,
    partyLedgerNotes: scan.payload.partyLedgerNotes,
    pharmaReturns: scan.payload.pharmaReturns,
    purchaseOrders: scan.payload.purchaseOrders,
  }, '2026-08');
  assert.equal(closing.totals.closing, 1500);
  assert.equal(closing.rows.length, 1);
});

test('sritems return-local sno=1 matches invoice item by qty/amt instead of misassigning to sitems.sno=1', () => {
  const lines = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '101\tTEST PHARMACY\theads\t0',
    '\\.',
    'COPY public.pdtls (partyid, code, addr1, type, isblocked) FROM stdin;',
    '101\t101\tMAIN BAZAR\t1\t0',
    '\\.',
    'COPY public.compdtls (compid, compname) FROM stdin;',
    '1\tMCOLSON',
    '\\.',
    'COPY public.grps (grpid, grpname, compid) FROM stdin;',
    '1\tMCOLSON\t1',
    '\\.',
    'COPY public.items (itemid, code, itemfname, grpid, tp, mrp, netcost) FROM stdin;',
    '10\t1001\tBIFASIC 30MG CAP\t1\t722.5\t850\t600',
    '20\t720\tBYLIUM 60ML SUSP\t1\t66.03\t80\t55',
    '\\.',
    'COPY public.batches (batchid, itemid, batchname, qty, bqty, edate) FROM stdin;',
    '100\t10\tB1\t5\t0\t2028-06-30',
    '200\t20\tB2\t10\t0\t2028-06-30',
    '\\.',
    'COPY public.sales (saleid, invno, partyid, date, acnton, netamt, disamt, whtamt) FROM stdin;',
    '500\t41597\t101\t2026-12-18\tParty\t2827.8\t0\t0',
    '\\.',
    'COPY public.sitems (saleid, sno, itemid, batchid, qty, bqty, amt, tp, disamt) FROM stdin;',
    '500\t1\t10\t100\t3\t0\t2167.5\t722.5\t0',
    '500\t2\t20\t200\t10\t0\t660.3\t66.03\t0',
    '\\.',
    'COPY public.srtrn (srid, saleid, date, type, netamt, reason) FROM stdin;',
    '38980\t500\t2026-12-19\tpartial\t660.3\t',
    '\\.',
    'COPY public.sritems (srid, sno, qty, bqty, amt) FROM stdin;',
    '38980\t1\t10\t0\t660.3',
    '\\.',
  ];
  const collector = new DevotechDumpCollector();
  collector.startFile('sr_match.sql');
  for (const line of lines) collector.processLine(line);
  const scan = collector.buildScanResult({ preset: 'all', fromDate: '', toDate: '' }, 'Tester');
  assert.equal(scan.payload.pharmaReturns.length, 1);
  assert.equal(scan.payload.pharmaReturns[0].prodCode, '720');
  assert.equal(scan.payload.pharmaReturns[0].prodName, 'BYLIUM 60ML SUSP');
  assert.equal(scan.payload.pharmaReturns[0].qty, 10);
  assert.equal(scan.payload.pharmaReturns[0].totalAmount, 660.3);
});

test('crnitems rows emit item-level pharmaReturns with devo_cn_item_ id prefix', () => {
  const lines = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '101\tTEST PHARMACY\theads\t0',
    '\\.',
    'COPY public.pdtls (partyid, code, addr1, type, isblocked) FROM stdin;',
    '101\t101\tMAIN BAZAR\t1\t0',
    '\\.',
    'COPY public.compdtls (compid, compname) FROM stdin;',
    '1\tMCOLSON',
    '\\.',
    'COPY public.grps (grpid, grpname, compid) FROM stdin;',
    '1\tMCOLSON\t1',
    '\\.',
    'COPY public.items (itemid, code, itemfname, grpid, tp, mrp, netcost) FROM stdin;',
    '10\t1001\tBIFASIC 30MG CAP\t1\t722.5\t850\t600',
    '\\.',
    'COPY public.crnotes (typeid, memono, partyid, date, reason, smid, amt, acntid, saleid) FROM stdin;',
    '900\t12001\t101\t2026-12-20\tExpiry return\t0\t5057.5\t101\t0',
    '\\.',
    'COPY public.crnitems (typeid, sno, itemid, qty, bqty, amt) FROM stdin;',
    '900\t1\t10\t7\t0\t5057.5',
    '\\.',
  ];
  const collector = new DevotechDumpCollector();
  collector.startFile('crn_test.sql');
  for (const line of lines) collector.processLine(line);
  const scan = collector.buildScanResult({ preset: 'all', fromDate: '', toDate: '' }, 'Tester');
  assert.equal(scan.payload.partyLedgerNotes.filter((n) => n.id === 'devo_cn_900').length, 1);
  const cnRet = scan.payload.pharmaReturns.find((r) => r.id === 'devo_cn_item_900_1');
  assert.ok(cnRet);
  assert.equal(cnRet.prodCode, '1001');
  assert.equal(cnRet.company, 'MCOLSON');
  assert.equal(cnRet.qty, 7);
  assert.equal(cnRet.totalAmount, 5057.5);
});

test('Bank cashBook deduplicates bank-wid against cpymnts_misc and routes direct crcpts_misc bank head adjustment to bank out', () => {
  const dump = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '342\tUBL BANK\theads\t0',
    '625\tOWNER CAPITAL\theads\t0',
    '101\tAL-HARRAM SUPPLIER\tcomp\t0',
    '\\.',
    'COPY public.cash_deps (typeid, bankid, bankdate, bankno, amt) FROM stdin;',
    '1\t342\t2025-12-27\t610-DEP\t6500000',
    '\\.',
    'COPY public.cpymnts_misc (typeid, date, headid, reason, amt, bankid, bankno, type, remarks, smid, compid, slipno) FROM stdin;',
    '1\t2025-10-31\t101\tONLINE IN HAJI DRUG\t5509695\t342\t77-MIX\t1\t\t0\t0\t',
    '\\.',
    'COPY public.crcpts_misc (typeid, date, headid, reason, amt, term, termno, bankid, bankno, smid, compid, remarks) FROM stdin;',
    '611\t2025-12-27\t342\tLEDGER ADJSUTED.\t990305\tCash\t\t0\t\t0\t0\t',
    '\\.',
    'COPY public.headled (headid, type, typeid, date, detail, amt, cash) FROM stdin;',
    '342\tcash_deps\t1\t2025-12-27\tDeposit\t6500000\tf',
    '342\tbank-wid\t0\t2025-10-31\tDrawn cheque no 77-MIX\t-5509695\tf',
    '342\tcrcpts_misc\t611\t2025-12-27\tLEDGER ADJSUTED.\t-990305\tf',
    '\\.',
  ];
  const collector = new DevotechDumpCollector();
  collector.startFile('bank_recon.sql');
  for (const line of dump) collector.processLine(line);
  const scan = collector.buildScanResult({ preset: 'all', fromDate: '', toDate: '' }, 'Tester');
  const ublEntries = scan.payload.cashBookEntries.filter((e) => e.bankId === 'devo_bank_342');
  const cbIn = ublEntries.filter((e) => e.type === 'in').reduce((s, e) => s + e.amount, 0);
  const cbOut = ublEntries.filter((e) => e.type === 'out').reduce((s, e) => s + e.amount, 0);
  assert.equal(cbIn, 6500000);
  assert.equal(cbOut, 6500000);
  assert.equal(cbIn - cbOut, 0);
  assert.equal(scan.totals.bankWithdrawalCount, 0);
  assert.equal(scan.totals.cashInTotal, 0);
});

test('keepNonZeroBalance keeps dormant/inactive parties with non-zero balances while skipping 0-balance ones', () => {
  const dump = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '101\tACTIVE PARTY\tparties\t0',
    '102\tDORMANT ZERO\tparties\t0',
    '103\tDORMANT DUE\tparties\t2500',
    '104\tINACTIVE ADV\tparties\t-400',
    '\\.',
    'COPY public.pdtls (headid, address, areaid, phone, mobile, person, ntn, code, active, licenceno, licencedate, licenceno2, licencedate2, crlimit, smid, type) FROM stdin;',
    '101\tMain\t1\t\t\tA\t\tP101\tt\t\t\\N\t\t\\N\t0\t0\t1',
    '102\tMain\t1\t\t\tB\t\tP102\tt\t\t\\N\t\t\\N\t0\t0\t1',
    '103\tMain\t1\t\t\tC\t\tP103\tt\t\t\\N\t\t\\N\t0\t0\t1',
    '104\tMain\t1\t\t\tD\t\tP104\tf\t\t\\N\t\t\\N\t0\t0\t1',
    '\\.',
    'COPY public.headled (headid, type, typeid, date, detail, amt, cash) FROM stdin;',
    '101\tsales\t1\t2026-08-10\tINV 1\t1000\tf',
    '102\tsales\t2\t2026-05-01\tINV 2\t0\tf',
    '\\.',
  ];
  const collector = new DevotechDumpCollector();
  collector.startFile('keep_bal.sql');
  for (const line of dump) collector.processLine(line);
  const scan = collector.buildScanResult(
    { preset: 'all', fromDate: '', toDate: '' },
    'Tester',
    {
      ignoreInactive: true,
      ignoreDormantBeforeDate: '2026-07-01',
      ignoreZeroStockBatches: true,
      keepNonZeroBalance: true,
    }
  );
  assert.equal(scan.totals.customersCount, 3);
  assert.equal(scan.skippedStats.partiesSkipped, 1);
  assert.equal(scan.skippedStats.skippedPartyBalance, 0);
  assert.equal(scan.totals.customerReceivableTotal, 3100);
});

test('sritems preserves bonusQty and keeps qty=0 for bonus-only returns (never inventing qty=1)', () => {
  const lines = [
    'COPY public.heads (headid, headname, type, opening) FROM stdin;',
    '101\tTEST PHARMACY\theads\t0',
    '\\.',
    'COPY public.pdtls (partyid, code, addr1, type, isblocked) FROM stdin;',
    '101\t101\tMAIN BAZAR\t1\t0',
    '\\.',
    'COPY public.compdtls (compid, compname) FROM stdin;',
    '1\tMCOLSON',
    '\\.',
    'COPY public.grps (grpid, grpname, compid) FROM stdin;',
    '1\tMCOLSON\t1',
    '\\.',
    'COPY public.items (itemid, code, itemfname, grpid, tp, mrp, netcost) FROM stdin;',
    '10\t1001\tBIFASIC 30MG CAP\t1\t722.5\t850\t600',
    '\\.',
    'COPY public.batches (batchid, itemid, batchname, qty, bqty, edate) FROM stdin;',
    '100\t10\tB1\t50\t5\t2028-06-30',
    '\\.',
    'COPY public.sales (saleid, invno, partyid, date, acnton, netamt, disamt, whtamt) FROM stdin;',
    '500\t41597\t101\t2026-12-18\tParty\t7225\t0\t0',
    '\\.',
    'COPY public.sitems (saleid, sno, itemid, batchid, qty, bqty, amt, tp, disamt) FROM stdin;',
    '500\t1\t10\t100\t10\t2\t7225\t722.5\t0',
    '\\.',
    'COPY public.srtrn (srid, saleid, date, type, netamt, reason) FROM stdin;',
    '901\t500\t2026-12-19\tpartial\t3612.5\t',
    '902\t500\t2026-12-20\tpartial\t0\t',
    '\\.',
    'COPY public.sritems (srid, sno, itemid, qty, bqty, amt) FROM stdin;',
    '901\t1\t10\t5\t1\t3612.5',
    '902\t1\t10\t0\t2\t0',
    '\\.',
  ];
  const collector = new DevotechDumpCollector();
  collector.startFile('sr_bonus.sql');
  for (const line of lines) collector.processLine(line);
  const scan = collector.buildScanResult({ preset: 'all', fromDate: '', toDate: '' }, 'Tester');
  const r1 = scan.payload.pharmaReturns.find((r) => r.id === 'devo_sr_901_1');
  const r2 = scan.payload.pharmaReturns.find((r) => r.id === 'devo_sr_902_1');
  assert.ok(r1 && r2);
  assert.equal(r1.qty, 5);
  assert.equal(r1.bonusQty, 1);
  assert.equal(r2.qty, 0);
  assert.equal(r2.bonusQty, 2);
});


