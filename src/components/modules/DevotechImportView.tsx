import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileArchive,
  FileSpreadsheet,
  FolderUp,
  Info,
  Landmark,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  buildDevotechCmdRecipes,
  DevotechApplyMode,
  DevotechCleanupFilter,
  DevotechDateFilter,
  DevotechDatePreset,
  DevotechDumpCollector,
  DevotechModuleKey,
  DevotechProgress,
  DevotechScanResult,
  DevotechUnmappedTable,
  DevotechUploadMode,
  scanDevotechSqlFiles,
} from '../../lib/devotechImportEngine';
import { ModuleId, UserRole } from '../../types/erp';

export interface DevotechApplyOptions {
  applyMode: DevotechApplyMode;
  fullTakeover: boolean;
  modules: Record<DevotechModuleKey, boolean>;
  createSafetyBackup: boolean;
}

interface DevotechImportViewProps {
  role: UserRole;
  actorName: string;
  onApplyImport: (scan: DevotechScanResult, options: DevotechApplyOptions) => Promise<{
    backupSaved: boolean;
    offlineSaved?: boolean;
    serverSynced?: boolean;
    serverSyncError?: string;
    importedSummary: string;
  }>;
  onNavigateModule: (mod: ModuleId) => void;
  onExportCurrentJson?: () => void;
  savedUnmappedTables?: DevotechUnmappedTable[];
  portalReadOnly?: boolean;
  togglingPortalMode?: boolean;
  onTogglePortalReadOnly?: (nextReadOnly: boolean) => Promise<void>;
  onClearAllData?: () => Promise<{ workspaceClearedAt: string }>;
  currentDataCounts?: {
    customers: number;
    invoices: number;
    distributionSales: number;
    stockBatches: number;
    cashBookEntries: number;
    banks: number;
    sourceFile?: string;
  };
}

type PreviewTab = 'banks' | 'customers' | 'salesmen' | 'medreps' | 'tables';

const MODULE_OPTIONS: Array<{ key: DevotechModuleKey; label: string; desc: string }> = [
  { key: 'banks', label: 'Banks & Bank Entries', desc: 'Bank accounts (auto-detected + bankdtls) & deposits/withdrawals' },
  { key: 'customers', label: 'Customers / Parties', desc: '900+ parties, areas, drug licenses, opening & closing balances' },
  { key: 'cashbook', label: 'Cash Book & Expenses', desc: 'Cash receipts, CRVs, invoice payments, payments out & expenses' },
  { key: 'sales', label: 'Sales, Returns & Credit Notes', desc: 'Invoices, item lines (Distribution/SSR), returns & credit notes' },
  { key: 'salesmanCredit', label: 'Salesman Credit', desc: 'Salesmen directory, opening/closing credit ledger & salesman sales' },
  { key: 'medRepCredit', label: 'Medical Rep Credit', desc: 'Med.Reps directory, groups, credit ledger & MR sales' },
  { key: 'purchases', label: 'Purchases & Companies', desc: 'GRNs, principal companies / vendors & WHT' },
  { key: 'inventory', label: 'Items & Batches', desc: 'Products, MRP/TP/Net cost rates & batch closing stock' },
  { key: 'journalVouchers', label: 'Chart of Accounts & JVs', desc: 'General heads & double-entry Journal Vouchers' },
];

const DEFAULT_MODULES: Record<DevotechModuleKey, boolean> = {
  banks: true,
  customers: true,
  cashbook: true,
  sales: true,
  salesmanCredit: true,
  medRepCredit: true,
  purchases: true,
  inventory: true,
  journalVouchers: true,
};

function fmtPkr(n: number): string {
  const safe = Number.isFinite(n) ? Math.round(n) : 0;
  return `Rs. ${safe.toLocaleString('en-US')}`;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DevotechImportView({
  role,
  actorName,
  onApplyImport,
  onNavigateModule,
  onExportCurrentJson,
  savedUnmappedTables = [],
  portalReadOnly = false,
  togglingPortalMode = false,
  onTogglePortalReadOnly,
  onClearAllData,
  currentDataCounts,
}: DevotechImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadMode, setUploadMode] = useState<DevotechUploadMode>('full_dump');
  const [backupPathInput, setBackupPathInput] = useState('E:\\Devomanager\\backup\\haramkht2026_20261230215448.backup');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [dateFilter, setDateFilter] = useState<DevotechDateFilter>({
    preset: 'all',
    fromDate: '',
    toDate: '',
  });
  const [cleanupFilter, setCleanupFilter] = useState<DevotechCleanupFilter>({
    ignoreInactive: true,
    ignoreDormantBeforeDate: '2026-07-01',
    ignoreZeroStockBatches: true,
    keepNonZeroBalance: true,
  });
  const [dormantEnabled, setDormantEnabled] = useState(true);

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<DevotechProgress | null>(null);
  const [collector, setCollector] = useState<DevotechDumpCollector | null>(null);
  const [scan, setScan] = useState<DevotechScanResult | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const [previewTab, setPreviewTab] = useState<PreviewTab>('banks');
  const [applyMode, setApplyMode] = useState<DevotechApplyMode>('replace');
  const [fullTakeover, setFullTakeover] = useState(true);
  const [modules, setModules] = useState<Record<DevotechModuleKey, boolean>>(DEFAULT_MODULES);
  const [createSafetyBackup, setCreateSafetyBackup] = useState(true);
  const [applying, setApplying] = useState(false);
  const [applyDone, setApplyDone] = useState<{
    backupSaved: boolean;
    offlineSaved?: boolean;
    serverSynced?: boolean;
    serverSyncError?: string;
    importedSummary: string;
  } | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [clearDoneMsg, setClearDoneMsg] = useState<string | null>(null);
  const [clearErrMsg, setClearErrMsg] = useState<string | null>(null);

  const totalCurrentRecords = currentDataCounts
    ? currentDataCounts.customers +
      currentDataCounts.invoices +
      currentDataCounts.distributionSales +
      currentDataCounts.stockBatches +
      currentDataCounts.cashBookEntries +
      currentDataCounts.banks
    : 0;

  const recipes = useMemo(() => buildDevotechCmdRecipes(backupPathInput.trim() || 'E:\\Devomanager\\backup\\YOUR_BACKUP.backup'), [backupPathInput]);

  if (role !== 'admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-xl mx-auto mt-8">
        <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto mb-3" />
        <h2 className="text-base font-bold text-slate-900">Admin Access Required</h2>
        <p className="text-xs text-slate-600 mt-1">
          Devotech SQL Importer sirf Administrator accounts ke liye accessible hai.
        </p>
      </div>
    );
  }

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const effectiveCleanup = (cf: DevotechCleanupFilter = cleanupFilter, dormOn: boolean = dormantEnabled): DevotechCleanupFilter => ({
    ignoreInactive: cf.ignoreInactive,
    ignoreDormantBeforeDate: dormOn ? cf.ignoreDormantBeforeDate : '',
    ignoreZeroStockBatches: cf.ignoreZeroStockBatches,
    keepNonZeroBalance: Boolean(cf.keepNonZeroBalance),
  });

  const runScan = async (
    files: File[],
    nextFilter: DevotechDateFilter = dateFilter,
    nextCleanup: DevotechCleanupFilter = effectiveCleanup()
  ) => {
    if (files.length === 0) return;
    setScanning(true);
    setScanError(null);
    setApplyDone(null);
    setProgress(null);
    try {
      const result = await scanDevotechSqlFiles(
        files,
        nextFilter,
        (p) => setProgress(p),
        actorName || 'Devotech Import',
        nextCleanup
      );
      setCollector(result.collector);
      setScan(result.scan);
      setSelectedFiles(files);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'SQL file scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (uploadMode === 'split_files' && selectedFiles.length > 0 && collector) {
      const merged = [...selectedFiles];
      for (const f of files) {
        if (!merged.some((m) => m.name === f.name && m.size === f.size)) merged.push(f);
      }
      void runScan(merged);
    } else {
      void runScan(files);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDateFilterChange = (preset: DevotechDatePreset, fromDate = dateFilter.fromDate, toDate = dateFilter.toDate) => {
    const next: DevotechDateFilter = { preset, fromDate, toDate };
    setDateFilter(next);
    if (collector) {
      const updated = collector.buildScanResult(next, actorName || 'Devotech Import', effectiveCleanup());
      setScan(updated);
      setApplyDone(null);
    }
  };

  const handleCleanupChange = (nextCf: DevotechCleanupFilter, nextDormOn: boolean = dormantEnabled) => {
    setCleanupFilter(nextCf);
    setDormantEnabled(nextDormOn);
    if (collector) {
      const updated = collector.buildScanResult(
        dateFilter,
        actorName || 'Devotech Import',
        effectiveCleanup(nextCf, nextDormOn)
      );
      setScan(updated);
      setApplyDone(null);
    }
  };

  const handleReset = () => {
    setSelectedFiles([]);
    setCollector(null);
    setScan(null);
    setProgress(null);
    setScanError(null);
    setApplyDone(null);
  };

  const handleConfirmImport = async () => {
    if (!scan) return;
    setApplying(true);
    setScanError(null);
    try {
      const res = await onApplyImport(scan, {
        applyMode,
        fullTakeover: applyMode === 'replace' && fullTakeover,
        modules,
        createSafetyBackup,
      });
      setApplyDone(res);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Import apply failed.');
    } finally {
      setApplying(false);
    }
  };

  const selectedModuleCount = Object.values(modules).filter(Boolean).length;

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-8">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Devotech SQL Import Engine (2-Point Tareeqa)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Badi 69 MB backup (<span className="font-mono font-semibold text-slate-800">450–550 MB .sql</span> ya{' '}
              <span className="font-mono font-semibold text-slate-800">.sql.gz</span>) seedha browser mein chunk-stream hoti hai —{' '}
              <span className="font-semibold text-emerald-700">koi size limit ya crash nahi</span>. Pehle Preview/Check hota hai, phir Confirm Import.
            </p>
          </div>
        </div>
        {(scan || selectedFiles.length > 0) && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset / New File</span>
          </button>
        )}
      </section>

      {/* Clean Reset / Clear All Old Data */}
      {onClearAllData && role === 'admin' && (
        <section className="bg-white border border-rose-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Trash2 className="w-4 h-4 mt-0.5 text-rose-600 shrink-0" />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  {totalCurrentRecords === 0
                    ? 'System Bilkul Clean Hai — Sirf Nayi .sql.gz File Upload Karein'
                    : `Abhi System Mein Purana Data Maujood Hai (${currentDataCounts?.customers || 0} parties, ${currentDataCounts?.invoices || 0} invoices, ${currentDataCounts?.stockBatches || 0} batches)`}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {totalCurrentRecords === 0
                    ? 'Saara purana / demo / pehle import kiya hua data clear ho chuka hai. Admin aur Staff logins safe hain.'
                    : `Purana data clear karne se sirf login accounts & company settings mehfooz rahengi — baqi saara data delete ho jayega taake sirf aapki nayi .sql.gz file ka data rahe.${currentDataCounts?.sourceFile ? ` (Current file: ${currentDataCounts.sourceFile})` : ''}`}
                </p>
              </div>
            </div>
            {!confirmClearOpen && (
              <button
                type="button"
                onClick={() => {
                  setClearDoneMsg(null);
                  setClearErrMsg(null);
                  setConfirmClearOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-rose-300 text-rose-700 bg-rose-50 hover:bg-rose-100 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{totalCurrentRecords === 0 ? 'Dobara Clear Karein' : 'Saara Purana Data Clear Karein'}</span>
              </button>
            )}
          </div>

          {confirmClearOpen && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-[11px] text-rose-900">
                <strong>Confirm:</strong> Kya aap saare customers, invoices, sales, returns, stock, purchases, banks, cash book, ledgers, backups aur cache clear karna chahte hain? Login accounts mehfooz rahenge.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => setConfirmClearOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={async () => {
                    setClearingAll(true);
                    setClearErrMsg(null);
                    setClearDoneMsg(null);
                    try {
                      await onClearAllData();
                      setScan(null);
                      setCollector(null);
                      setSelectedFiles([]);
                      setApplyDone(null);
                      setConfirmClearOpen(false);
                      setClearDoneMsg('Saara purana data clear ho gaya hai. Ab sirf apni nayi .sql.gz file upload karein.');
                    } catch (err) {
                      setClearErrMsg(err instanceof Error ? err.message : 'Data clear karne mein masla aaya.');
                    } finally {
                      setClearingAll(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {clearingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  <span>{clearingAll ? 'Clearing...' : 'Haan, Saara Clear Karein'}</span>
                </button>
              </div>
            </div>
          )}

          {clearDoneMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{clearDoneMsg}</span>
            </div>
          )}
          {clearErrMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800">
              {clearErrMsg}
            </div>
          )}
        </section>
      )}

      {/* Portal Read-Only Mode Switch */}
      {onTogglePortalReadOnly && (
        <section
          className={`border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
            portalReadOnly
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <ShieldCheck
              className={`w-4 h-4 mt-0.5 shrink-0 ${portalReadOnly ? 'text-amber-700' : 'text-slate-600'}`}
            />
            <div>
              <div className="text-xs font-bold">
                Devotech Portal Mode (Read-Only):{' '}
                <span className={portalReadOnly ? 'text-amber-800' : 'text-emerald-700'}>
                  {portalReadOnly ? 'ON — New Entries Band Hain' : 'OFF — Normal Entry Mode'}
                </span>
              </div>
              <p className="text-[11px] opacity-85 mt-0.5">
                {portalReadOnly
                  ? 'Abhi is system mein Invoice, Cash Book, Recovery, Purchase, Stock, Returns aur CCV ki new entries off hain. Sirf Reports, Exports, aur Devotech SQL upload active hain.'
                  : 'New entries allowed hain. Agar is system ko sirf Devotech Reporting Portal ke tor par chalana ho to Read-Only Mode ON kar dein.'}
              </p>
            </div>
          </div>
          {role === 'admin' && (
            <button
              type="button"
              disabled={togglingPortalMode}
              onClick={() => void onTogglePortalReadOnly(!portalReadOnly)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50 ${
                portalReadOnly
                  ? 'bg-white border border-amber-400 text-amber-900 hover:bg-amber-100'
                  : 'bg-amber-600 text-white hover:bg-amber-700'
              }`}
            >
              {togglingPortalMode
                ? 'Updating...'
                : portalReadOnly
                ? 'Entries On Karein'
                : 'Read-Only Portal ON Karein'}
            </button>
          )}
        </section>
      )}

      {/* 2-Point Mode Switch */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-2 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setUploadMode('full_dump')}
            className={`px-4 py-3.5 text-left transition-colors flex items-start gap-3 border-b md:border-b-0 md:border-r border-slate-200 ${
              uploadMode === 'full_dump' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileArchive className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs font-bold">Point 1 — Full Dump (.sql ya .sql.gz)</div>
              <div className={`text-[11px] mt-0.5 ${uploadMode === 'full_dump' ? 'text-slate-300' : 'text-slate-500'}`}>
                Ek hi file seedha upload karein (500 MB+ .sql ya compressed .sql.gz)
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setUploadMode('split_files')}
            className={`px-4 py-3.5 text-left transition-colors flex items-start gap-3 ${
              uploadMode === 'split_files' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FolderUp className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs font-bold">Point 2 — Split Files (Chhote Hisson Mein)</div>
              <div className={`text-[11px] mt-0.5 ${uploadMode === 'split_files' ? 'text-slate-300' : 'text-slate-500'}`}>
                Masters, Sales, Cash/Bank/Ledger alag chhoti .sql files mein upload karein
              </div>
            </div>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFilesSelected(e.dataTransfer.files);
            }}
            onClick={() => !scanning && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-7 text-center cursor-pointer transition-colors ${
              scanning
                ? 'border-blue-300 bg-blue-50/40 cursor-wait'
                : 'border-slate-300 hover:border-slate-500 hover:bg-slate-50/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".sql,.gz,.gzip,.txt"
              multiple={uploadMode === 'split_files'}
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />
            {scanning ? (
              <div className="space-y-3 max-w-md mx-auto">
                <Loader2 className="w-7 h-7 text-blue-600 animate-spin mx-auto" />
                <div className="text-sm font-bold text-slate-900">
                  {progress?.phase === 'mapping'
                    ? 'Accounts & balances calculate ho rahe hain...'
                    : `Reading ${progress?.fileName || 'file'}... (${progress?.pct ?? 0}%)`}
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-blue-600 h-2 rounded-full transition-all duration-150"
                    style={{ width: `${progress?.pct ?? 0}%` }}
                  />
                </div>
                {progress && (
                  <div className="text-[11px] font-mono text-slate-600">
                    {fmtBytes(progress.bytesRead)} / {fmtBytes(progress.totalBytes)} ·{' '}
                    {progress.rowsParsed.toLocaleString('en-US')} rows · table:{' '}
                    <span className="font-semibold text-slate-900">{progress.currentTable || 'scanning'}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Upload className="w-7 h-7 text-slate-500 mx-auto" />
                <div className="text-sm font-bold text-slate-900">
                  {uploadMode === 'full_dump'
                    ? 'Yahan .sql.gz, .gzip ya .sql file drop karein (auto-detect)'
                    : 'Split .sql / .sql.gz files ek saath ya ek-ek kar ke select karein'}
                </div>
                <div className="text-xs text-slate-500">
                  Step 1 sirf <span className="font-semibold text-slate-700">Dry-Run Check &amp; Preview</span> karega — aap ke Confirm kiye baghair koi data save nahi hoga.
                </div>
                {selectedFiles.length > 0 && (
                  <div className="pt-2 flex flex-wrap justify-center gap-1.5">
                    {selectedFiles.map((f) => (
                      <span
                        key={`${f.name}-${f.size}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-700"
                      >
                        <FileSpreadsheet className="w-3 h-3 text-slate-500" />
                        {f.name} ({fmtBytes(f.size)})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cleanup Filter Controls (Default ON: Ignore Inactive, No Txn After June 30, Zero-Stock Batches) */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">Import Cleanup Filters (Auto-Ignore)</div>
              <span className="text-[11px] font-medium text-emerald-700">
                Change karne par preview foran update hota hai
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
              <label className="flex items-start gap-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cleanupFilter.ignoreInactive}
                  onChange={(e) => handleCleanupChange({ ...cleanupFilter, ignoreInactive: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <strong className="block text-slate-900">Inactive records ignore karein</strong>
                  <span className="text-[11px] text-slate-500">active = false (parties, staff, items, companies)</span>
                </span>
              </label>

              <div className="flex flex-col gap-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg p-2.5">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dormantEnabled}
                    onChange={(e) => handleCleanupChange(cleanupFilter, e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    <strong className="block text-slate-900">June ke baad zero transaction ignore</strong>
                    <span className="text-[11px] text-slate-500">Cutoff date se pehle band accounts skip honge</span>
                  </span>
                </label>
                {dormantEnabled && (
                  <input
                    type="date"
                    value={cleanupFilter.ignoreDormantBeforeDate}
                    onChange={(e) =>
                      handleCleanupChange({ ...cleanupFilter, ignoreDormantBeforeDate: e.target.value || '2026-07-01' }, true)
                    }
                    className="ml-6 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded-md w-fit"
                  />
                )}
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cleanupFilter.ignoreZeroStockBatches}
                  onChange={(e) => handleCleanupChange({ ...cleanupFilter, ignoreZeroStockBatches: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <strong className="block text-slate-900">Zero-stock batches ignore karein</strong>
                  <span className="text-[11px] text-slate-500">rmn = 0 (khali / purani batches skip)</span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs text-emerald-950 bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cleanupFilter.keepNonZeroBalance)}
                  onChange={(e) => handleCleanupChange({ ...cleanupFilter, keepNonZeroBalance: e.target.checked })}
                  className="mt-0.5 rounded border-emerald-400"
                />
                <span>
                  <strong className="block text-emerald-950">Balance wali parties rakhein</strong>
                  <span className="text-[11px] text-emerald-800">≠ Rs. 0 dues/advances kabhi skip nahi honge</span>
                </span>
              </label>
            </div>
          </div>

          {/* 1-Line Windows CMD Generator */}
          <details className="border border-slate-200 rounded-lg bg-slate-50/70">
            <summary className="px-3.5 py-2.5 text-xs font-bold text-slate-800 cursor-pointer flex items-center gap-2 select-none">
              <Terminal className="w-4 h-4 text-slate-600" />
              <span>Windows CMD Commands (69 MB .backup file ko convert karne ke liye)</span>
            </summary>
            <div className="px-3.5 pb-4 pt-2 space-y-3 border-t border-slate-200">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Apni Asal `.backup` File Ka Path Likhein:
                </label>
                <input
                  type="text"
                  value={backupPathInput}
                  onChange={(e) => setBackupPathInput(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-400"
                />
              </div>

              {uploadMode === 'full_dump' ? (
                <div className="space-y-2.5">
                  <CmdBox
                    label="Option A1 (Best — .backup → .sql → byte-safe .sql.gz, size 8–10× chhota):"
                    cmd={recipes.gzipFullCmd}
                    copied={copiedKey === 'gzip'}
                    onCopy={() => void handleCopy('gzip', recipes.gzipFullCmd)}
                  />
                  <CmdBox
                    label="Option A2 (Agar .sql pehle ban chuki hai → sirf .sql.gz banayein):"
                    cmd={recipes.compressExistingSqlCmd}
                    copied={copiedKey === 'gzip_existing'}
                    onCopy={() => void handleCopy('gzip_existing', recipes.compressExistingSqlCmd)}
                  />
                  <CmdBox
                    label="Option B (Seedhi Full .sql file — chunked stream mein chal jayegi):"
                    cmd={recipes.plainFullCmd}
                    copied={copiedKey === 'plain'}
                    onCopy={() => void handleCopy('plain', recipes.plainFullCmd)}
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <CmdBox
                    label="1) Masters & Stock (Customers, Banks, Salesmen, Med.Reps, Items, Batches):"
                    cmd={recipes.splitMastersCmd}
                    copied={copiedKey === 'm'}
                    onCopy={() => void handleCopy('m', recipes.splitMastersCmd)}
                  />
                  <CmdBox
                    label="2) Sales & Returns:"
                    cmd={recipes.splitSalesCmd}
                    copied={copiedKey === 's'}
                    onCopy={() => void handleCopy('s', recipes.splitSalesCmd)}
                  />
                  <CmdBox
                    label="3) Cash Book, Bank & Ledger (headled, CRVs, Payments, JVs):"
                    cmd={recipes.splitCashBankLedgerCmd}
                    copied={copiedKey === 'c'}
                    onCopy={() => void handleCopy('c', recipes.splitCashBankLedgerCmd)}
                  />
                  <CmdBox
                    label="4) Purchases:"
                    cmd={recipes.splitPurchasesStockCmd}
                    copied={copiedKey === 'p'}
                    onCopy={() => void handleCopy('p', recipes.splitPurchasesStockCmd)}
                  />
                </div>
              )}
            </div>
          </details>
        </div>
      </section>

      {scanError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-xs text-red-900 font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{scanError}</span>
        </div>
      )}

      {/* Dry-Run Scan Results */}
      {scan && (
        <>
          {/* Date Range Filter (Recomputes opening balances automatically!) */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900">Date Range / Financial Year Filter</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                File data range: <span className="font-mono font-semibold text-slate-800">{scan.detectedDateRange.min || '—'}</span> to{' '}
                <span className="font-mono font-semibold text-slate-800">{scan.detectedDateRange.max || '—'}</span> · Purani entries ko automatic{' '}
                <span className="font-semibold text-slate-700">Opening Balance</span> mein roll-forward kar diya jata hai taake closing balance 100% match kare.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'All Data'],
                  ['2026', 'Year 2026'],
                  ['last_12m', 'Last 12M'],
                  ['last_6m', 'Last 6M'],
                  ['custom', 'Custom'],
                ] as Array<[DevotechDatePreset, string]>
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleDateFilterChange(preset)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    dateFilter.preset === preset
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
              {dateFilter.preset === 'custom' && (
                <div className="flex items-center gap-1.5 ml-1">
                  <input
                    type="date"
                    value={dateFilter.fromDate}
                    onChange={(e) => handleDateFilterChange('custom', e.target.value, dateFilter.toDate)}
                    className="px-2 py-1 text-xs border border-slate-300 rounded-md"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="date"
                    value={dateFilter.toDate}
                    onChange={(e) => handleDateFilterChange('custom', dateFilter.fromDate, e.target.value)}
                    className="px-2 py-1 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              )}
            </div>
          </section>

          {/* Warnings */}
          {scan.warnings.length > 0 && (
            <section className="space-y-2">
              {scan.warnings.map((w) => (
                <div
                  key={w.code}
                  className={`rounded-xl border p-3 text-xs font-medium flex items-start gap-2 ${
                    w.severity === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-sky-50 border-sky-200 text-sky-900'
                  }`}
                >
                  {w.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{w.message}</span>
                </div>
              ))}
            </section>
          )}

          {/* 6 Core Category Summary Cards */}
          <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <KpiCard
              icon={Landmark}
              label="Bank Accounts"
              value={String(scan.totals.banksCount)}
              sub={`In ${fmtPkr(scan.totals.bankInTotal)}`}
              sub2={`Out ${fmtPkr(scan.totals.bankOutTotal)}`}
            />
            <KpiCard
              icon={Users}
              label="Customers"
              value={scan.totals.customersCount.toLocaleString('en-US')}
              sub={`Net ${fmtPkr(scan.totals.customerReceivableTotal)}`}
              sub2="Receivable Bal"
            />
            <KpiCard
              icon={Wallet}
              label="Cash Book"
              value={scan.totals.cashEntryCount.toLocaleString('en-US')}
              sub={`In ${fmtPkr(scan.totals.cashInTotal)}`}
              sub2={`Out ${fmtPkr(scan.totals.cashOutTotal)}`}
            />
            <KpiCard
              icon={FileSpreadsheet}
              label="Sales & Returns"
              value={scan.totals.salesInvoiceCount.toLocaleString('en-US')}
              sub={fmtPkr(scan.totals.salesGrossTotal)}
              sub2={`${scan.totals.salesReturnCount} Ret · ${scan.totals.creditNoteCount} CN`}
            />
            <KpiCard
              icon={UserCheck}
              label="Salesman Credit"
              value={String(scan.totals.salesmanCount)}
              sub={fmtPkr(scan.totals.salesmanCreditBalance)}
              sub2={`${scan.totals.salesmanSalesCount} invoices`}
            />
            <KpiCard
              icon={Building2}
              label="Med.Rep Credit"
              value={String(scan.totals.medRepCount)}
              sub={fmtPkr(scan.totals.medRepCreditBalance)}
              sub2={`${scan.totals.medRepSalesCount} invoices`}
            />
          </section>

          {/* Bonus Strip */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-semibold text-slate-700">
            <span>Rows Scanned: <strong className="text-slate-900 font-mono">{scan.totalRows.toLocaleString('en-US')}</strong></span>
            <span>Purchases: <strong className="text-slate-900 font-mono">{scan.totals.purchaseCount}</strong></span>
            <span>Companies: <strong className="text-slate-900 font-mono">{scan.totals.vendorCount}</strong></span>
            <span>Items: <strong className="text-slate-900 font-mono">{scan.totals.productCount}</strong></span>
            <span>Batches: <strong className="text-slate-900 font-mono">{scan.totals.batchCount}</strong></span>
            <span>JVs: <strong className="text-slate-900 font-mono">{scan.totals.jvCount}</strong></span>
            <span>Sales Lines: <strong className="text-slate-900 font-mono">{scan.totals.salesLineCount.toLocaleString('en-US')}</strong></span>
            <span>WHT Included: <strong className="text-slate-900 font-mono">{fmtPkr(scan.totals.salesWhtTotal)}</strong></span>
            <span>Bank Withdrawals: <strong className="text-slate-900 font-mono">{scan.totals.bankWithdrawalCount}</strong></span>
          </div>

          {/* Skipped Summary & Headled Reconciliation Check */}
          {(scan.skippedStats.partiesSkipped > 0 ||
            scan.skippedStats.itemsSkipped > 0 ||
            scan.skippedStats.zeroStockBatchesSkipped > 0 ||
            scan.totals.reconciliationAdjustmentCount > 0) && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                <div className="font-bold text-slate-900">Skipped (Inactive / No Post-Cutoff Txn / 0-Stock)</div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-700">
                  <span>Parties: <strong className="font-mono text-slate-900">{scan.skippedStats.partiesSkipped}</strong> / {scan.skippedStats.partiesTotal}</span>
                  <span>Salesmen: <strong className="font-mono text-slate-900">{scan.skippedStats.salesmenSkipped}</strong></span>
                  <span>Med.Reps: <strong className="font-mono text-slate-900">{scan.skippedStats.medRepsSkipped}</strong></span>
                  <span>Companies: <strong className="font-mono text-slate-900">{scan.skippedStats.vendorsSkipped}</strong></span>
                  <span>Items: <strong className="font-mono text-slate-900">{scan.skippedStats.itemsSkipped}</strong></span>
                  <span>0-Stock Batches: <strong className="font-mono text-slate-900">{scan.skippedStats.zeroStockBatchesSkipped}</strong></span>
                </div>
                <div className="text-[11px] text-slate-600">
                  Skipped Parties Balance: <strong className="font-mono text-slate-900">{fmtPkr(scan.skippedStats.skippedPartyBalance)}</strong>
                  {scan.skippedStats.partiesInactiveWithRecentTxn > 0 && (
                    <span className="text-amber-700 ml-2">
                      ({scan.skippedStats.partiesInactiveWithRecentTxn} inactive parties mein recent txn tha)
                    </span>
                  )}
                </div>
              </div>
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3 space-y-1.5">
                <div className="font-bold text-emerald-950">Devotech Headled Reconciliation Check</div>
                <div className="text-[11px] text-emerald-900 space-y-0.5">
                  <div>
                    Sales Net (Ex-WHT): <strong className="font-mono">{fmtPkr(scan.totals.salesNetExWhtTotal)}</strong> + WHT:{' '}
                    <strong className="font-mono">{fmtPkr(scan.totals.salesWhtTotal)}</strong> ={' '}
                    <strong className="font-mono">{fmtPkr(scan.totals.salesGrossTotal)}</strong>
                  </div>
                  <div>
                    Rounding/Override Variance Auto-Adjusted:{' '}
                    <strong className="font-mono">{fmtPkr(scan.totals.reconciliationVarianceRaw)}</strong> ({scan.totals.reconciliationAdjustmentCount} parties) →{' '}
                    <strong className="text-emerald-800">Closing Difference Rs. 0</strong>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Preview Tabs */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center gap-1.5 bg-slate-50/70">
              {(
                [
                  ['banks', `Banks (${scan.bankSummaries.length})`],
                  ['customers', `Top Customers (${scan.topCustomers.length})`],
                  ['salesmen', `Salesman Credit (${scan.salesmanSummaries.length})`],
                  ['medreps', `Med.Rep Credit (${scan.medRepSummaries.length})`],
                  ['tables', `All Tables (${Object.keys(scan.tableCounts).length})`],
                ] as Array<[PreviewTab, string]>
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPreviewTab(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    previewTab === tab ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              {previewTab === 'banks' && (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-4 py-2 font-semibold">Bank Name</th>
                      <th className="text-left px-4 py-2 font-semibold">Source</th>
                      <th className="text-right px-4 py-2 font-semibold">Opening</th>
                      <th className="text-right px-4 py-2 font-semibold">Total In</th>
                      <th className="text-right px-4 py-2 font-semibold">Total Out</th>
                      <th className="text-right px-4 py-2 font-semibold">Closing</th>
                      <th className="text-right px-4 py-2 font-semibold">Txns</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {scan.bankSummaries.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Koi bank account detect nahi hua.</td></tr>
                    ) : (
                      scan.bankSummaries.map((b) => (
                        <tr key={b.headId} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-semibold text-slate-900">{b.name}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{b.source === 'bankdtls' ? 'bankdtls' : 'heads (auto)'}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPkr(b.openingBalance)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700">{fmtPkr(b.totalIn)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-rose-700">{fmtPkr(b.totalOut)}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums font-bold text-slate-900">{fmtPkr(b.closingBalance)}</td>
                          <td className="px-4 py-2 text-right font-mono">{b.txnCount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {previewTab === 'customers' && (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-4 py-2 font-semibold">Code</th>
                      <th className="text-left px-4 py-2 font-semibold">Customer Name</th>
                      <th className="text-left px-4 py-2 font-semibold">Area</th>
                      <th className="text-right px-4 py-2 font-semibold">Opening</th>
                      <th className="text-right px-4 py-2 font-semibold">Closing Bal</th>
                      <th className="text-right px-4 py-2 font-semibold">Txns</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {scan.topCustomers.map((c) => (
                      <tr key={c.code + c.name} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{c.code}</td>
                        <td className="px-4 py-2 font-semibold text-slate-900">{c.name}</td>
                        <td className="px-4 py-2 text-slate-600">{c.area || '—'}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPkr(c.opening)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums font-bold text-slate-900">{fmtPkr(c.closing)}</td>
                        <td className="px-4 py-2 text-right font-mono">{c.txnCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {(previewTab === 'salesmen' || previewTab === 'medreps') && (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-4 py-2 font-semibold">Code</th>
                      <th className="text-left px-4 py-2 font-semibold">Name</th>
                      <th className="text-right px-4 py-2 font-semibold">Opening</th>
                      <th className="text-right px-4 py-2 font-semibold">Debit</th>
                      <th className="text-right px-4 py-2 font-semibold">Credit</th>
                      <th className="text-right px-4 py-2 font-semibold">Closing Bal</th>
                      <th className="text-right px-4 py-2 font-semibold">Sales Inv</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(previewTab === 'salesmen' ? scan.salesmanSummaries : scan.medRepSummaries).map((s) => (
                      <tr key={s.headId} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-[11px] text-slate-500">{s.code}</td>
                        <td className="px-4 py-2 font-semibold text-slate-900">{s.name}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPkr(s.openingBalance)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">{fmtPkr(s.totalDebit)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700">{fmtPkr(s.totalCredit)}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums font-bold text-slate-900">{fmtPkr(s.closingBalance)}</td>
                        <td className="px-4 py-2 text-right font-mono">{s.salesCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {previewTab === 'tables' && (
                <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {Object.entries(scan.tableCounts)
                    .sort((a, b) => b[1] - a[1])
                    .map(([tbl, cnt]) => (
                      <div key={tbl} className="border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between text-xs bg-slate-50/50">
                        <span className="font-mono text-slate-700 truncate">{tbl}</span>
                        <span className="font-mono font-bold text-slate-900 ml-2">{cnt.toLocaleString('en-US')}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </section>

          {/* Unmapped Devotech Tables / Missing Feature Gap Report */}
          {scan.unmappedTables && scan.unmappedTables.length > 0 && (
            <section className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                <div>
                  <h3 className="text-xs font-bold text-amber-950">
                    Devotech Gap Report — {scan.unmappedTables.length} Extra Tables Is ERP Mein Abhi Mapped Nahi Hain
                  </h3>
                  <p className="text-[11px] text-amber-900/80 mt-0.5">
                    Ye saari tables aap ki SQL file mein maujood hain (data ke saath), lekin abhi import engine inhein skip kar raha hai. Copy ya CSV download karke yahan paste kar dein taake hum batayein aur add karein.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const text = scan.unmappedTables
                        .map((t, i) => `${i + 1}. ${t.table} (${t.rowCount.toLocaleString('en-US')} rows) — ${t.suggestedFeature}`)
                        .join('\n');
                      void handleCopy('unmapped_all', text);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-semibold hover:bg-amber-100"
                  >
                    {copiedKey === 'unmapped_all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === 'unmapped_all' ? 'Copied' : `Copy All (${scan.unmappedTables.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = [
                        'Table,Rows,Suggested Feature',
                        ...scan.unmappedTables.map(
                          (t) => `"${t.table.replace(/"/g, '""')}",${t.rowCount},"${t.suggestedFeature.replace(/"/g, '""')}"`
                        ),
                      ];
                      const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `devotech-extra-tables-${scan.unmappedTables.length}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-900 text-white text-[11px] font-semibold hover:bg-amber-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-96 overflow-y-auto pr-1">
                {scan.unmappedTables.map((t) => (
                  <div
                    key={t.table}
                    className="bg-white border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 truncate">{t.table}</div>
                      <div className="text-[10px] text-slate-600 truncate">{t.suggestedFeature}</div>
                    </div>
                    <span className="font-mono text-[11px] font-bold text-amber-800 shrink-0">
                      {t.rowCount.toLocaleString('en-US')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Step 3: Confirm & Apply */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Step 2 — Confirm &amp; Import Into ERP</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Jin modules ko import karna hai unhein select karein. Auto Pre-Import Backup ON rakhna recommended hai.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setApplyMode('replace')}
                  className={`px-3 py-1.5 rounded-lg font-semibold border ${
                    applyMode === 'replace' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Replace Selected
                </button>
                <button
                  type="button"
                  onClick={() => setApplyMode('merge')}
                  className={`px-3 py-1.5 rounded-lg font-semibold border ${
                    applyMode === 'merge' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Merge / Add
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {MODULE_OPTIONS.map((opt) => {
                const checked = modules[opt.key];
                return (
                  <label
                    key={opt.key}
                    className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                      checked ? 'border-slate-900 bg-slate-50' : 'border-slate-200 bg-white hover:bg-slate-50/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setModules((prev) => ({ ...prev, [opt.key]: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-col gap-2.5 pt-3 border-t border-slate-200">
              {applyMode === 'replace' && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fullTakeover}
                    onChange={(e) => setFullTakeover(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  <span>
                    Full Devotech Portal Mode — purana saara demo/ERP data clear kar ke sirf SQL dump ka data rakhein
                  </span>
                </label>
              )}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createSafetyBackup}
                    onChange={(e) => setCreateSafetyBackup(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Pehle automatic IndexedDB safety backup save karein (Recommended)</span>
                </label>

                <button
                  type="button"
                  disabled={applying || selectedModuleCount === 0}
                  onClick={() => void handleConfirmImport()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{applying ? 'Importing...' : `Confirm & Import (${selectedModuleCount} Modules)`}</span>
                </button>
              </div>
            </div>

            {applyDone && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
                <div className="flex items-start gap-2 text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-bold">Import Successful!</div>
                    <div className="text-xs mt-0.5">{applyDone.importedSummary}</div>
                    <div className="text-[11px] text-emerald-800 mt-1">
                      Data live ERP mein load aur{' '}
                      {applyDone.offlineSaved !== false ? 'IndexedDB Persistent Snapshot' : 'browser session'} mein save ho gaya hai
                      {applyDone.serverSynced === true
                        ? ' + Server Workspace par compressed sync ho chuka hai (reload ya staff login par bhi mehfooz rahega)'
                        : applyDone.serverSynced === false
                        ? ` — warning: Server sync fail hua (${applyDone.serverSyncError || 'unknown error'}), is liye Download JSON Snapshot save rakhein`
                        : ''}
                      {applyDone.backupSaved ? ' (pre-import safety snapshot bhi save hua).' : '.'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['devotech_reports', 'Devotech Reports Portal'],
                      ['banks', 'Banks & Ledgers'],
                      ['cashbook', 'Cash Book'],
                      ['party_ledger', 'Party Ledger'],
                      ['sales', 'Sales Invoices'],
                      ['salesman_list', 'Salesmen'],
                      ['deep_accounting', 'JVs & Trial Balance'],
                    ] as Array<[ModuleId, string]>
                  ).map(([mod, lbl]) => (
                    <button
                      key={mod}
                      type="button"
                      onClick={() => onNavigateModule(mod)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 text-xs font-semibold hover:bg-emerald-100"
                    >
                      <span>{lbl}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ))}
                  {onExportCurrentJson && (
                    <button
                      type="button"
                      onClick={onExportCurrentJson}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                    >
                      <span>Download JSON Snapshot</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* Last Saved Gap Report (persisted across refreshes after an import) */}
      {!scan && savedUnmappedTables.length > 0 && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
            <div>
              <h3 className="text-xs font-bold text-amber-950">
                Last Import Gap Report — {savedUnmappedTables.length} Extra Devotech Tables
              </h3>
              <p className="text-[11px] text-amber-900/80 mt-0.5">
                Pichle import mein skip ki gayi saari tables. Copy All ya CSV download karke dekh sakte hain.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const text = savedUnmappedTables
                    .map((t, i) => `${i + 1}. ${t.table} (${t.rowCount.toLocaleString('en-US')} rows) — ${t.suggestedFeature}`)
                    .join('\n');
                  void handleCopy('saved_unmapped_all', text);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-semibold hover:bg-amber-100"
              >
                {copiedKey === 'saved_unmapped_all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'saved_unmapped_all' ? 'Copied' : `Copy All (${savedUnmappedTables.length})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  const rows = [
                    'Table,Rows,Suggested Feature',
                    ...savedUnmappedTables.map(
                      (t) => `"${t.table.replace(/"/g, '""')}",${t.rowCount},"${t.suggestedFeature.replace(/"/g, '""')}"`
                    ),
                  ];
                  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `devotech-extra-tables-${savedUnmappedTables.length}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-900 text-white text-[11px] font-semibold hover:bg-amber-800"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-96 overflow-y-auto pr-1">
            {savedUnmappedTables.map((t) => (
              <div
                key={t.table}
                className="bg-white border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-bold text-slate-900 truncate">{t.table}</div>
                  <div className="text-[10px] text-slate-600 truncate">{t.suggestedFeature}</div>
                </div>
                <span className="font-mono text-[11px] font-bold text-amber-800 shrink-0">
                  {t.rowCount.toLocaleString('en-US')}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  sub2,
}: {
  icon: typeof Landmark;
  label: string;
  value: string;
  sub: string;
  sub2: string;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1">
      <div className="flex items-center justify-between gap-2 text-slate-500">
        <span className="text-[11px] font-semibold truncate">{label}</span>
        <Icon className="w-3.5 h-3.5 shrink-0" />
      </div>
      <div className="text-xl font-extrabold text-slate-900 tabular-nums">{value}</div>
      <div className="text-[11px] font-mono text-slate-700 truncate">{sub}</div>
      <div className="text-[10px] font-mono text-slate-500 truncate">{sub2}</div>
    </div>
  );
}

function CmdBox({
  label,
  cmd,
  copied,
  onCopy,
}: {
  label: string;
  cmd: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] font-semibold text-slate-700">{label}</div>
      <div className="flex items-center justify-between gap-2 bg-slate-900 text-emerald-300 rounded-lg px-3 py-2 font-mono text-[11px]">
        <span className="truncate">{cmd}</span>
        <button
          type="button"
          onClick={onCopy}
          className="text-slate-300 hover:text-white shrink-0 inline-flex items-center gap-1 text-[10px] font-sans font-semibold"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
}
