import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Globe,
  Users,
  CheckCircle2,
  History,
  DollarSign,
  AlertTriangle,
  AlertCircle,
  Filter,
  Calendar,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Gift,
  Hammer,
  Search,
  Upload,
  Lock,
  MoreVertical,
  Columns as ColumnsIcon,
  FileText,
  ExternalLink,
  Landmark,
  Plus
} from "lucide-react";
import { Button, Form, Table, Spinner, Offcanvas, Dropdown } from "react-bootstrap";
import {
  previewPayrollRun,
  submitPayrollRun,
  adminSyncTimesheets,
  uploadContractorInvoiceFile,
  getContractorInvoiceFileUrl,
  getStripePayrollBalance,
  topupTestPayrollBalance,
  adminUpdateStaffBankAccount
} from "../../../services/payrollService";

const BRAND = "#673de6";
const BRAND_HOVER = "#5025d1";
const BRAND_SOFT = "#f3efff";

const fmtMoney = (n) =>
  `$${Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const fmtShortDate = (isoStr) => {
  if (!isoStr) return "—";
  const d = new Date(`${isoStr.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

const fmtFullDate = (isoStr) => {
  if (!isoStr) return "—";
  const d = new Date(`${isoStr.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
};

const fmtRangeHuman = (startIso, endIso) => {
  if (!startIso || !endIso) return "";
  const s = new Date(`${startIso.slice(0, 10)}T12:00:00`);
  const e = new Date(`${endIso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return `${startIso} - ${endIso}`;
  const sLbl = s.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  const eLbl = e.toLocaleDateString("en-US", { month: "long", day: "numeric" });
  return `${sLbl} - ${eLbl}`;
};

const computeContractorRowTotal = (r) =>
  Number(r.hours_worked || 0) * Number(r.hourly_rate || 0) +
  Number(r.flat_amount || 0) +
  Number(r.bonus || 0) +
  Number(r.reimbursement || 0) +
  Number(r.tips || 0) +
  Number(r.cash_tips || 0);

const PayrollPayPage = () => {
  const navigate = useNavigate();

  const today = new Date();
  const twoWeeksAgo = new Date(today.getTime() - 13 * 86400000);
  const nextFriday = new Date(today.getTime() + (((5 - today.getDay() + 7) % 7) || 7) * 86400000);

  const [view, setView] = useState("home"); // "home" | "employee_step1" | "employee_step2" | "employee_done" | "contractor" | "contractor_step2"
  const [payPeriodStart, setPayPeriodStart] = useState(twoWeeksAgo.toISOString().slice(0, 10));
  const [payPeriodEnd, setPayPeriodEnd] = useState(today.toISOString().slice(0, 10));
  const [payDate, setPayDate] = useState(nextFriday.toISOString().slice(0, 10));
  const [workerGroup, setWorkerGroup] = useState("all_contractors");
  const [rows, setRows] = useState([]);
  const [initialRowsSnapshot, setInitialRowsSnapshot] = useState([]);
  const [nextInvoiceSeed, setNextInvoiceSeed] = useState(72);
  const [paidFrom, setPaidFrom] = useState("Checking XXXX3042");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncingHours, setSyncingHours] = useState(false);
  const [lastRunResult, setLastRunResult] = useState(null);
  const [skipNotice, setSkipNotice] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [dismissedSyncBanner, setDismissedSyncBanner] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(new Date());

  // Worksheet filters, columns, active cell highlight
  const [contractorSearch, setContractorSearch] = useState("");
  const [regionFilter, setRegionFilter] = useState("all"); // "all" | "us" | "non_us"
  const [methodFilter, setMethodFilter] = useState("all"); // "all" | "Direct deposit" | "Check"
  const [onlyWithPayFilter, setOnlyWithPayFilter] = useState(false);
  const [activeCell, setActiveCell] = useState(null); // `${staffId}:${colKey}`
  const [visibleCols, setVisibleCols] = useState({
    flat_amount: true,
    bonus: true,
    reimbursement: true,
    tips: true,
    cash_tips: true,
    invoice: true,
    note: true,
    payment_type: true
  });
  const [bulkInvoiceInput, setBulkInvoiceInput] = useState("072");
  const [showBulkInvoicePopover, setShowBulkInvoicePopover] = useState(false);
  const csvInputRef = useRef(null);

  // Contractor Step 2 state
  const [contractorsWorkedOpen, setContractorsWorkedOpen] = useState(true);
  const [stripeBalance, setStripeBalance] = useState({
    configured: false,
    is_test_mode: false,
    available_usd: 0,
    pending_usd: 0
  });
  const [toppingUp, setToppingUp] = useState(false);

  // Employee Step 2 collapsible sections
  const [openTaxSection, setOpenTaxSection] = useState(false);
  const [openTakeHomeSection, setOpenTakeHomeSection] = useState(false);
  const [openCompanySection, setOpenCompanySection] = useState(true);

  // Right-side Invoices Offcanvas state (Image 5 replica)
  const [invoiceDrawerStaffId, setInvoiceDrawerStaffId] = useState(null);
  const [draftInvoices, setDraftInvoices] = useState([]);
  const [invoiceDirty, setInvoiceDirty] = useState(false);
  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const invoiceFileInputRef = useRef(null);

  // Quick Bank Setup Offcanvas (if Admin wants to add a US contractor's bank right from worksheet)
  const [bankSetupRow, setBankSetupRow] = useState(null);
  const [quickBankForm, setQuickBankForm] = useState({
    account_holder_name: "",
    bank_account_type: "Checking",
    bank_routing: "",
    account_number: "",
    bank_name: "",
    birthday: "",
    ssn_last4: "",
    phone: "",
    street: "",
    city: "",
    state: "",
    zip: ""
  });
  const [quickBankSaving, setQuickBankSaving] = useState(false);
  const [quickBankError, setQuickBankError] = useState("");

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 5000);
  };

  const refreshStripeBalance = async () => {
    try {
      const bal = await getStripePayrollBalance();
      if (bal) setStripeBalance(bal);
    } catch (e) {
      // Non-fatal
    }
  };

  const loadPreview = async (group = workerGroup, startOverride = payPeriodStart, endOverride = payPeriodEnd) => {
    setLoading(true);
    try {
      const res = await previewPayrollRun({
        start_date: startOverride,
        end_date: endOverride,
        worker_group: group,
        include_drafts: "true"
      });
      const fetched = res.rows || [];
      setRows(fetched);
      setInitialRowsSnapshot(JSON.parse(JSON.stringify(fetched)));
      if (res.paid_from) setPaidFrom(res.paid_from);
      if (res.next_invoice_number) {
        setNextInvoiceSeed(res.next_invoice_number);
        setBulkInvoiceInput(String(res.next_invoice_number).padStart(3, "0"));
      }
      setLastSavedAt(new Date());
    } catch (err) {
      console.error("Failed to preview payroll:", err);
      showToast("Failed to load payroll worksheet.");
    } finally {
      setLoading(false);
    }
  };

  const openEmployeePayroll = () => {
    setWorkerGroup("employee");
    setView("employee_step1");
    loadPreview("employee");
  };

  const openContractorPayroll = (presetRegion = "all") => {
    setWorkerGroup("all_contractors");
    setRegionFilter(presetRegion);
    setMethodFilter("all");
    setOnlyWithPayFilter(false);
    setDismissedSyncBanner(false);
    setView("contractor");
    loadPreview("all_contractors");
    refreshStripeBalance();
  };

  const updateRow = (staffId, field, value) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.staff_id !== staffId) return r;
        const updated = { ...r, [field]: value };
        // Auto-select row when positive hours or dollar adjustment is entered (Gusto behavior)
        if (["hours_worked", "flat_amount", "bonus", "reimbursement", "tips", "cash_tips"].includes(field)) {
          const newTotal = computeContractorRowTotal(updated);
          if (newTotal > 0 && !r.selected) {
            updated.selected = true;
          }
        }
        return updated;
      })
    );
    setLastSavedAt(new Date());
  };

  const handleInlineSyncHours = async () => {
    setSyncingHours(true);
    try {
      const res = await adminSyncTimesheets({
        start_date: payPeriodStart,
        end_date: payPeriodEnd
      });
      setDismissedSyncBanner(false);
      await loadPreview("all_contractors", payPeriodStart, payPeriodEnd);
      showToast(`Synced ${res.synced_count || 0} shift(s) for ${fmtRangeHuman(payPeriodStart, payPeriodEnd)}.`);
    } catch (err) {
      showToast("Could not sync hours.");
    } finally {
      setSyncingHours(false);
    }
  };

  // =========================================================================
  // INVOICE OFFCANVAS LOGIC (Image 5 exact workflow)
  // =========================================================================
  const invoiceDrawerRow = rows.find((r) => r.staff_id === invoiceDrawerStaffId) || null;

  const openInvoiceDrawer = (row) => {
    setActiveCell(`${row.staff_id}:invoice`);
    setInvoiceDrawerStaffId(row.staff_id);
    const existing = Array.isArray(row.invoices) && row.invoices.length > 0
      ? JSON.parse(JSON.stringify(row.invoices))
      : [
          {
            id: `inv-${Date.now()}`,
            invoice_number: row.invoice_number || String(nextInvoiceSeed).padStart(3, "0"),
            show_amounts: false,
            flat_amount: "",
            reimbursement: "",
            bonus: "",
            note: "",
            file_name: "",
            file_path: ""
          }
        ];
    setDraftInvoices(existing);
    setInvoiceDirty(!row.invoice_number && (!row.invoices || row.invoices.length === 0));
  };

  const closeInvoiceDrawer = () => {
    setInvoiceDrawerStaffId(null);
    setDraftInvoices([]);
    setInvoiceDirty(false);
  };

  const updateDraftInvoice = (invId, field, value) => {
    setDraftInvoices((prev) =>
      prev.map((inv) => (inv.id === invId ? { ...inv, [field]: value } : inv))
    );
    setInvoiceDirty(true);
  };

  const addDraftInvoiceManually = () => {
    const nextNum = String(nextInvoiceSeed + draftInvoices.length).padStart(3, "0");
    setDraftInvoices((prev) => [
      ...prev,
      {
        id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        invoice_number: nextNum,
        show_amounts: false,
        flat_amount: "",
        reimbursement: "",
        bonus: "",
        note: "",
        file_name: "",
        file_path: ""
      }
    ]);
    setInvoiceDirty(true);
  };

  const deleteDraftInvoice = (invId) => {
    setDraftInvoices((prev) => prev.filter((inv) => inv.id !== invId));
    setInvoiceDirty(true);
  };

  const handleInvoiceFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setUploadingInvoice(true);
    try {
      const uploaded = await uploadContractorInvoiceFile(file);
      setDraftInvoices((prev) => {
        if (prev.length === 0) {
          return [
            {
              id: `inv-${Date.now()}`,
              invoice_number: String(nextInvoiceSeed).padStart(3, "0"),
              show_amounts: false,
              flat_amount: "",
              reimbursement: "",
              bonus: "",
              note: "",
              file_name: uploaded.file_name,
              file_path: uploaded.file_path
            }
          ];
        }
        const copy = [...prev];
        copy[copy.length - 1] = {
          ...copy[copy.length - 1],
          file_name: uploaded.file_name,
          file_path: uploaded.file_path
        };
        return copy;
      });
      setInvoiceDirty(true);
      showToast(`Uploaded invoice "${uploaded.file_name}".`);
    } catch (err) {
      showToast(err.response?.data?.error || "Invoice file upload failed.");
    } finally {
      setUploadingInvoice(false);
    }
  };

  const draftInvoicesAddedTotal = draftInvoices.reduce(
    (sum, inv) =>
      sum +
      Number(inv.flat_amount || 0) +
      Number(inv.reimbursement || 0) +
      Number(inv.bonus || 0),
    0
  );

  const saveInvoiceDrawerChanges = (keepOpen = false) => {
    if (!invoiceDrawerRow) return;
    const cleaned = draftInvoices.filter(
      (inv) =>
        (inv.invoice_number || "").trim() ||
        inv.file_path ||
        Number(inv.flat_amount || 0) > 0 ||
        Number(inv.reimbursement || 0) > 0 ||
        Number(inv.bonus || 0) > 0
    );
    const combinedInvNum = cleaned
      .map((inv) => (inv.invoice_number || "").trim())
      .filter(Boolean)
      .join(", ");

    const hasExplicitAmounts = cleaned.some(
      (inv) =>
        inv.show_amounts &&
        (inv.flat_amount !== "" || inv.reimbursement !== "" || inv.bonus !== "")
    );
    const sumFlat = cleaned.reduce((s, inv) => s + Number(inv.flat_amount || 0), 0);
    const sumReimb = cleaned.reduce((s, inv) => s + Number(inv.reimbursement || 0), 0);
    const sumBonus = cleaned.reduce((s, inv) => s + Number(inv.bonus || 0), 0);
    const combinedNotes = cleaned
      .map((inv) => (inv.note || "").trim())
      .filter(Boolean)
      .join("; ");

    setRows((prev) =>
      prev.map((r) => {
        if (r.staff_id !== invoiceDrawerRow.staff_id) return r;
        const nextRow = {
          ...r,
          invoice_number: combinedInvNum,
          invoices: cleaned
        };
        if (hasExplicitAmounts) {
          if (sumFlat > 0) nextRow.flat_amount = sumFlat;
          if (sumReimb > 0) nextRow.reimbursement = sumReimb;
          if (sumBonus > 0) nextRow.bonus = sumBonus;
        }
        if (combinedNotes && !nextRow.memo) {
          nextRow.memo = combinedNotes;
        }
        if (computeContractorRowTotal(nextRow) > 0) {
          nextRow.selected = true;
        }
        return nextRow;
      })
    );
    setInvoiceDirty(false);
    setLastSavedAt(new Date());
    if (!keepOpen) {
      closeInvoiceDrawer();
    } else {
      showToast(`Invoice amounts applied to ${invoiceDrawerRow.first_name}'s payment.`);
    }
  };

  // =========================================================================
  // CSV IMPORT FOR WORKSHEET ("Import payment data" in Image 2)
  // =========================================================================
  const handleImportCsv = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const text = String(ev.target?.result || "");
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        if (lines.length < 2) {
          showToast("CSV file has no data rows.");
          return;
        }
        const headers = lines[0].split(",").map((h) => h.replace(/^"|"$/g, "").trim().toLowerCase());
        const findIdx = (...keys) => headers.findIndex((h) => keys.some((k) => h.includes(k)));
        const idxName = findIdx("contractor", "name", "staff");
        const idxHours = findIdx("hour");
        const idxFlat = findIdx("flat");
        const idxBonus = findIdx("bonus");
        const idxReimb = findIdx("reimb");
        const idxInv = findIdx("invoice");
        const idxNote = findIdx("note", "memo");

        const updatesByName = {};
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(",").map((c) => c.replace(/^"|"$/g, "").trim());
          const rawName = (cols[idxName] || "").toLowerCase();
          if (!rawName) continue;
          updatesByName[rawName] = {
            hours: idxHours >= 0 && cols[idxHours] !== "" ? parseFloat(cols[idxHours]) : undefined,
            flat: idxFlat >= 0 && cols[idxFlat] !== "" ? parseFloat(cols[idxFlat]) : undefined,
            bonus: idxBonus >= 0 && cols[idxBonus] !== "" ? parseFloat(cols[idxBonus]) : undefined,
            reimb: idxReimb >= 0 && cols[idxReimb] !== "" ? parseFloat(cols[idxReimb]) : undefined,
            invoice: idxInv >= 0 && cols[idxInv] !== "" ? cols[idxInv] : undefined,
            note: idxNote >= 0 && cols[idxNote] !== "" ? cols[idxNote] : undefined
          };
        }

        let matched = 0;
        setRows((prev) =>
          prev.map((r) => {
            const key1 = (r.staff_name || "").toLowerCase();
            const key2 = (r.display_name || "").toLowerCase();
            const u = updatesByName[key1] || updatesByName[key2];
            if (!u) return r;
            matched += 1;
            const next = { ...r };
            if (!Number.isNaN(u.hours) && u.hours !== undefined) next.hours_worked = u.hours;
            if (!Number.isNaN(u.flat) && u.flat !== undefined) next.flat_amount = u.flat;
            if (!Number.isNaN(u.bonus) && u.bonus !== undefined) next.bonus = u.bonus;
            if (!Number.isNaN(u.reimb) && u.reimb !== undefined) next.reimbursement = u.reimb;
            if (u.invoice !== undefined) next.invoice_number = u.invoice;
            if (u.note !== undefined) next.memo = u.note;
            if (computeContractorRowTotal(next) > 0) next.selected = true;
            return next;
          })
        );
        showToast(`Imported payment adjustments for ${matched} contractor(s).`);
      } catch (err) {
        showToast("Could not parse CSV file.");
      }
    };
    reader.readAsText(file);
  };

  // =========================================================================
  // TOTALS & CALCULATIONS
  // =========================================================================
  const selectedRows = rows.filter((r) => r.selected);
  const selectedPayableRows = selectedRows.filter((r) => computeContractorRowTotal(r) > 0);

  const empTotals = selectedRows.reduce(
    (acc, r) => {
      const regular = Number(r.hours_worked || 0) * Number(r.hourly_rate || 0);
      const bonus = Number(r.bonus || 0);
      const reimb = Number(r.reimbursement || 0);
      const gross = regular + bonus;
      const empTax = Number((gross * 0.13396).toFixed(2));
      const compTax = Number((gross * 0.0765).toFixed(2));
      const net = gross - empTax + reimb;
      acc.hours += Number(r.hours_worked || 0);
      acc.gross += gross;
      acc.reimb += reimb;
      acc.empTax += empTax;
      acc.compTax += compTax;
      acc.net += net;
      acc.totalDebit += gross + reimb + compTax;
      return acc;
    },
    { hours: 0, gross: 0, reimb: 0, empTax: 0, compTax: 0, net: 0, totalDebit: 0 }
  );

  const selectedContractorTotal = selectedPayableRows.reduce(
    (sum, r) => sum + computeContractorRowTotal(r),
    0
  );

  // Withdrawal amount = ONLY Direct deposit rows (paid directly from the app via Stripe),
  // excluding Check / Non-US rows paid via third-party (matching Image 7!)
  const directDepositRows = selectedPayableRows.filter(
    (r) => (r.payment_method || "").toLowerCase() !== "check"
  );
  const checkThirdPartyRows = selectedPayableRows.filter(
    (r) => (r.payment_method || "").toLowerCase() === "check"
  );
  const directDepositWithdrawal = directDepositRows.reduce(
    (sum, r) => sum + computeContractorRowTotal(r),
    0
  );

  const withdrawalDate = (() => {
    const d = new Date(`${payDate}T12:00:00`);
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  })();

  const handleSubmitPayroll = async (runType, allowDuplicate = false) => {
    const itemsToSend = runType === "employee" ? selectedRows : selectedPayableRows;
    if (itemsToSend.length === 0) {
      showToast("Select at least one contractor with a payment amount greater than $0.00.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitPayrollRun({
        run_type: runType,
        pay_period_start: payPeriodStart,
        pay_period_end: payPeriodEnd,
        pay_date: payDate,
        paid_from: paidFrom,
        execute_stripe_payouts: true,
        allow_duplicate: allowDuplicate,
        items: itemsToSend
      });
      setLastRunResult(res);
      if (runType === "employee") {
        setView("employee_done");
      } else {
        const s = res?.stripe_summary || {};
        const parts = [];
        if (s.transfers_sent > 0) parts.push(`${s.transfers_sent} direct deposit(s) sent to bank`);
        if (s.third_party_recorded > 0) parts.push(`${s.third_party_recorded} 3rd-party/Check synced`);
        if (s.pending_bank_setup > 0) parts.push(`${s.pending_bank_setup} awaiting bank setup`);
        if (s.transfers_failed > 0) parts.push(`${s.transfers_failed} needs retry`);
        const detail = parts.length ? ` (${parts.join(" • ")})` : "";
        showToast(`Payments submitted: ${fmtMoney(selectedContractorTotal)}${detail}.`);
        navigate(`/admin/payroll/pay/contractors/${res.id}`);
      }
    } catch (err) {
      if (err.response?.status === 409 && !allowDuplicate) {
        // Re-submit with allow_duplicate if user is running an additional batch in the same period
        const msg = err.response?.data?.error || "A payroll run already exists for this period.";
        showToast(`${msg} Adjust dates or run off-cycle if paying additional items.`);
      } else {
        showToast(err.response?.data?.error || "Failed to submit payroll.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxTopup = async () => {
    const needed = Math.max(1000, Math.ceil(directDepositWithdrawal + 500));
    setToppingUp(true);
    try {
      const res = await topupTestPayrollBalance(needed);
      setStripeBalance((prev) => ({ ...prev, available_usd: res.available_usd }));
      showToast(`Added ${fmtMoney(res.added_usd)} to sandbox payroll balance (Available: ${fmtMoney(res.available_usd)}).`);
    } catch (err) {
      showToast(err.response?.data?.error || "Sandbox balance top-up failed.");
    } finally {
      setToppingUp(false);
    }
  };

  // =========================================================================
  // VIEW 1: PAY LANDING PAGE
  // =========================================================================
  if (view === "home") {
    return (
      <div style={{ maxWidth: "1180px", margin: "0 auto", paddingBottom: "4rem" }}>
        {toastMessage && (
          <div style={{ position: "fixed", bottom: "24px", right: "24px", backgroundColor: "#1e1b4b", color: "#fff", padding: "0.85rem 1.25rem", borderRadius: "10px", boxShadow: "0 10px 25px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", gap: "0.6rem", zIndex: 9999, fontSize: "0.875rem", fontWeight: 600 }}>
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <span>{toastMessage}</span>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <h1 style={{ fontSize: "1.85rem", fontWeight: 700, color: "#111827", margin: 0 }}>Pay</h1>
          <Button variant="outline-secondary" onClick={() => navigate("/admin/payroll/pay/history")}>
            <History className="w-4 h-4 me-1 inline" /> View pay history
          </Button>
        </div>

        <div style={{ backgroundColor: BRAND_SOFT, border: "1px solid #ddd6fe", borderRadius: "10px", padding: "0.75rem 1rem", marginBottom: "1.25rem", fontSize: "0.84rem", color: "#3b0764", display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <Landmark className="w-4 h-4 flex-shrink-0" style={{ color: BRAND }} />
          <span>
            <strong>Unified Direct Deposit &amp; International Sync:</strong> All US and Non-US contractors appear together in one Gusto-style worksheet. When you approve &amp; submit payments, US contractors with linked bank accounts are paid directly into their bank accounts, while Non-US (`Check`) contractors are synced and recorded for third-party disbursement.
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: "2rem", alignItems: "start" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>Up next</h2>
              <span style={{ fontSize: "0.85rem", color: BRAND, fontWeight: 600 }}>
                <Calendar className="w-4 h-4 inline me-1" /> Bi-weekly Friday schedule
              </span>
            </div>

            {!skipNotice ? (
              <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "1.35rem", marginBottom: "1.75rem" }}>
                <span style={{ display: "inline-block", backgroundColor: "#fef3c7", color: "#92400e", padding: "0.2rem 0.65rem", borderRadius: "9999px", fontSize: "0.75rem", fontWeight: 700, marginBottom: "0.65rem" }}>
                  Employee Payroll • Taxes Auto-Calculated
                </span>
                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#111827" }}>
                  Every other Friday payroll
                </div>
                <div style={{ fontSize: "0.875rem", color: "#4b5563", marginTop: "0.25rem" }}>
                  {payPeriodStart} – {payPeriodEnd}
                </div>
                <div style={{ fontSize: "0.875rem", color: "#4b5563", marginBottom: "1rem" }}>
                  Payday: <strong>{payDate}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "1rem", alignItems: "center" }}>
                  <button type="button" onClick={() => setSkipNotice(true)} style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, cursor: "pointer" }}>
                    Skip
                  </button>
                  <Button onClick={openEmployeePayroll} style={{ backgroundColor: BRAND, border: "none", fontWeight: 600, padding: "0.45rem 1.25rem" }}>
                    Run
                  </Button>
                </div>
              </div>
            ) : (
              <div style={{ backgroundColor: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "1rem", marginBottom: "1.75rem", fontSize: "0.875rem", color: "#6b7280", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>Current employee payroll cycle skipped.</span>
                <button type="button" onClick={() => setSkipNotice(false)} style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, cursor: "pointer" }}>Undo</button>
              </div>
            )}

            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, marginBottom: "0.75rem" }}>Contractor Payments</h2>
            <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "1.35rem" }}>
              <div style={{ fontSize: "1.05rem", fontWeight: 700, color: "#111827" }}>
                Pay contractors (US &amp; International Worksheet)
              </div>
              <div style={{ fontSize: "0.85rem", color: "#4b5563", marginTop: "0.25rem", marginBottom: "1rem" }}>
                Sync everyone&apos;s hours, enter final worksheet adjustments (flat amounts, bonuses, reimbursements, invoices, notes), pay US contractors directly to their bank accounts on approval, and sync Non-US contractor stubs in one step.
              </div>
              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                <Button onClick={() => openContractorPayroll("all")} style={{ backgroundColor: BRAND, border: "none", fontWeight: 600, padding: "0.5rem 1.25rem" }}>
                  Pay contractors
                </Button>
                <Button variant="outline-secondary" onClick={() => navigate("/admin/payroll/time-attendance/time-tracking")}>
                  Review &amp; Sync Timesheets
                </Button>
              </div>
            </div>
          </div>

          <div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, marginBottom: "0.75rem" }}>More options</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              {[
                { label: "Pay all contractors (Unified sheet)", icon: DollarSign, action: () => openContractorPayroll("all") },
                { label: "Pay US contractors", icon: Users, action: () => openContractorPayroll("us") },
                { label: "Pay non-US contractors", icon: Globe, action: () => openContractorPayroll("non_us") },
                { label: "Run an off-cycle payroll", icon: Calendar, action: openEmployeePayroll },
                { label: "Run an extra pay payroll", icon: Gift, action: openEmployeePayroll },
                { label: "View pay history & retry payouts", icon: Hammer, action: () => navigate("/admin/payroll/pay/history") }
              ].map((opt, idx) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={opt.action}
                    style={{
                      backgroundColor: "#ffffff",
                      border: "1px solid #e5e7eb",
                      borderRadius: "10px",
                      padding: "1rem 1.15rem",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      cursor: "pointer",
                      textAlign: "left"
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: "0.75rem", fontWeight: 600, fontSize: "0.92rem", color: "#111827" }}>
                      <Icon className="w-5 h-5" style={{ color: BRAND }} />
                      {opt.label}
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-500" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: EMPLOYEE PAYROLL STEP 1 OF 2
  // =========================================================================
  if (view === "employee_step1") {
    return (
      <div style={{ maxWidth: "1180px", margin: "0 auto", paddingBottom: "4rem" }}>
        <div style={{ fontSize: "0.85rem", marginBottom: "0.5rem" }}>
          <button type="button" onClick={() => setView("home")} style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, padding: 0, cursor: "pointer" }}>
            Pay
          </button>{" "}
          / <span style={{ color: "#4b5563" }}>Every other Friday payroll</span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
          <div>
            <h1 style={{ fontSize: "1.85rem", fontWeight: 700, color: "#111827", margin: 0, display: "inline-flex", alignItems: "center", gap: "0.6rem" }}>
              Every other Friday payroll
              <span style={{ fontSize: "0.75rem", backgroundColor: "#f3f4f6", color: "#374151", padding: "0.2rem 0.6rem", borderRadius: "9999px" }}>Draft</span>
            </h1>
            <div style={{ fontSize: "0.875rem", color: "#6b7280", marginTop: "0.2rem" }}>
              {payPeriodStart} – {payPeriodEnd} • Step 1 of 2 (Edit payroll)
            </div>
          </div>
        </div>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "1.15rem 1.5rem", display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "1rem", marginBottom: "1.25rem" }}>
          <div>
            <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>Payday on</div>
            <Form.Control type="date" size="sm" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="mt-1" />
          </div>
          <div>
            <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>Total time off</div>
            <div style={{ fontSize: "1.05rem", fontWeight: 700, marginTop: "0.25rem" }}>0.00 hrs</div>
          </div>
          <div>
            <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>Total worked</div>
            <div style={{ fontSize: "1.05rem", fontWeight: 700, marginTop: "0.25rem" }}>{empTotals.hours.toFixed(2)} hrs</div>
          </div>
          <div>
            <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>Total gross earnings</div>
            <div style={{ fontSize: "1.05rem", fontWeight: 700, marginTop: "0.25rem" }}>{fmtMoney(empTotals.gross)}</div>
          </div>
        </div>

        <div style={{ marginBottom: "1.25rem", maxWidth: "340px" }}>
          <Form.Label className="small fw-semibold">Bank account</Form.Label>
          <Form.Control value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} />
        </div>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", overflow: "hidden", marginBottom: "1.5rem" }}>
          {loading ? (
            <div className="p-4 text-center"><Spinner animation="border" size="sm" /> Loading employee payroll...</div>
          ) : (
            <Table hover responsive style={{ fontSize: "0.875rem", marginBottom: 0 }}>
              <thead>
                <tr style={{ backgroundColor: "#f9fafb" }}>
                  <th>Pay</th>
                  <th>Employee</th>
                  <th>Pay (Gross / Net)</th>
                  <th>Regular hrs</th>
                  <th>Bonus ($)</th>
                  <th>Reimbursement ($)</th>
                  <th>Memo</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-4 text-muted">
                      No team members with Worker Type = &quot;Employee&quot; found.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const gross = Number(r.hours_worked || 0) * Number(r.hourly_rate || 0) + Number(r.bonus || 0);
                    const empTax = Number((gross * 0.13396).toFixed(2));
                    const net = gross - empTax + Number(r.reimbursement || 0);
                    return (
                      <tr key={r.staff_id}>
                        <td><Form.Check checked={r.selected} onChange={(e) => updateRow(r.staff_id, "selected", e.target.checked)} /></td>
                        <td>
                          <div className="fw-bold">{r.staff_name}</div>
                          <div className="small text-muted">{fmtMoney(r.hourly_rate)}/hr</div>
                        </td>
                        <td>
                          <div className="fw-bold" style={{ color: BRAND }}>{fmtMoney(gross)}</div>
                          <div className="small text-muted">{fmtMoney(net)} net</div>
                        </td>
                        <td style={{ width: "110px" }}>
                          <Form.Control size="sm" type="number" step="0.5" value={r.hours_worked} onChange={(e) => updateRow(r.staff_id, "hours_worked", e.target.value)} />
                        </td>
                        <td style={{ width: "110px" }}>
                          <Form.Control size="sm" type="number" step="1" value={r.bonus} onChange={(e) => updateRow(r.staff_id, "bonus", e.target.value)} />
                        </td>
                        <td style={{ width: "120px" }}>
                          <Form.Control size="sm" type="number" step="0.01" value={r.reimbursement} onChange={(e) => updateRow(r.staff_id, "reimbursement", e.target.value)} />
                        </td>
                        <td>
                          <Form.Control size="sm" placeholder="Optional memo" value={r.memo} onChange={(e) => updateRow(r.staff_id, "memo", e.target.value)} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </Table>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
          <Button variant="light" onClick={() => setView("home")}>Cancel</Button>
          <Button
            disabled={selectedRows.length === 0}
            onClick={() => setView("employee_step2")}
            style={{ backgroundColor: BRAND, border: "none", fontWeight: 600 }}
          >
            Review summary
          </Button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: EMPLOYEE PAYROLL STEP 2 OF 2
  // =========================================================================
  if (view === "employee_step2") {
    return (
      <div style={{ maxWidth: "1050px", margin: "0 auto", paddingBottom: "4rem" }}>
        <div style={{ fontSize: "0.85rem", marginBottom: "0.5rem" }}>
          <button type="button" onClick={() => setView("home")} style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, padding: 0, cursor: "pointer" }}>
            Pay
          </button>{" "}
          / <span style={{ color: "#4b5563" }}>Every other Friday payroll</span>
        </div>

        <h1 style={{ fontSize: "1.85rem", fontWeight: 700, color: "#111827", marginBottom: "0.25rem" }}>
          Take one last look and finish up
        </h1>
        <p style={{ color: "#4b5563", fontSize: "0.9rem", marginBottom: "1.5rem" }}>
          Once you&apos;re done, we&apos;ll debit <strong>{fmtMoney(empTotals.totalDebit)}</strong>. Step 2 of 2 (Review and submit).
        </p>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", padding: "1.25rem 1.5rem", display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "1rem", marginBottom: "1.5rem" }}>
          <div><div className="small text-muted">Total payroll</div><div className="fw-bold fs-5">{fmtMoney(empTotals.totalDebit)}</div></div>
          <div><div className="small text-muted">Withdrawal amount</div><div className="fw-bold fs-5">{fmtMoney(empTotals.totalDebit)}</div></div>
          <div><div className="small text-muted">Bank account</div><div className="fw-semibold">{paidFrom}</div></div>
          <div><div className="small text-muted">Withdrawal date</div><div className="fw-semibold">{fmtFullDate(withdrawalDate)}</div></div>
          <div><div className="small text-muted">Payday</div><div className="fw-semibold">{fmtFullDate(payDate)}</div></div>
        </div>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", marginBottom: "0.75rem" }}>
          <button type="button" onClick={() => setOpenTaxSection(!openTaxSection)} style={{ width: "100%", background: "none", border: "none", padding: "1rem 1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 700, cursor: "pointer" }}>
            <span>What will get taxed and debited</span>
            <ChevronDown className="w-4 h-4" />
          </button>
          {openTaxSection && (
            <div style={{ padding: "0 1.25rem 1rem", fontSize: "0.875rem", color: "#374151" }}>
              <div>Employee taxes withheld: <strong>{fmtMoney(empTotals.empTax)}</strong></div>
              <div>Employer/Company FICA &amp; payroll taxes: <strong>{fmtMoney(empTotals.compTax)}</strong></div>
            </div>
          )}
        </div>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", marginBottom: "0.75rem" }}>
          <button type="button" onClick={() => setOpenTakeHomeSection(!openTakeHomeSection)} style={{ width: "100%", background: "none", border: "none", padding: "1rem 1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 700, cursor: "pointer" }}>
            <span>What your employees worked and take home</span>
            <ChevronDown className="w-4 h-4" />
          </button>
          {openTakeHomeSection && (
            <div style={{ padding: "0 1.25rem 1rem", fontSize: "0.875rem", color: "#374151" }}>
              <div>Gross wages: <strong>{fmtMoney(empTotals.gross)}</strong> • Employee taxes: <strong>-{fmtMoney(empTotals.empTax)}</strong> • Net take-home pay: <strong>{fmtMoney(empTotals.net)}</strong></div>
            </div>
          )}
        </div>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", marginBottom: "1.5rem" }}>
          <button type="button" onClick={() => setOpenCompanySection(!openCompanySection)} style={{ width: "100%", background: "none", border: "none", padding: "1rem 1.25rem", display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 700, cursor: "pointer" }}>
            <span>What your company will pay</span>
            <ChevronDown className="w-4 h-4" />
          </button>
          {openCompanySection && (
            <div style={{ padding: "0 1.25rem 1rem" }}>
              <Table size="sm" style={{ fontSize: "0.875rem", marginBottom: 0 }}>
                <thead>
                  <tr><th>Team member</th><th>Gross pay</th><th>Reimbursements</th><th>Company taxes</th><th className="text-end">Subtotal</th></tr>
                </thead>
                <tbody>
                  {selectedRows.map((r) => {
                    const gross = Number(r.hours_worked || 0) * Number(r.hourly_rate || 0) + Number(r.bonus || 0);
                    const reimb = Number(r.reimbursement || 0);
                    const compTax = Number((gross * 0.0765).toFixed(2));
                    const sub = gross + reimb + compTax;
                    return (
                      <tr key={r.staff_id}>
                        <td>{r.staff_name}</td>
                        <td>{fmtMoney(gross)}</td>
                        <td>{fmtMoney(reimb)}</td>
                        <td>{fmtMoney(compTax)}</td>
                        <td className="text-end fw-bold">{fmtMoney(sub)}</td>
                      </tr>
                    );
                  })}
                  <tr className="fw-bold" style={{ backgroundColor: "#f9fafb" }}>
                    <td>Grand totals</td>
                    <td>{fmtMoney(empTotals.gross)}</td>
                    <td>{fmtMoney(empTotals.reimb)}</td>
                    <td>{fmtMoney(empTotals.compTax)}</td>
                    <td className="text-end">{fmtMoney(empTotals.totalDebit)}</td>
                  </tr>
                </tbody>
              </Table>
            </div>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
          <Button variant="outline-secondary" onClick={() => setView("employee_step1")}>Go back</Button>
          <Button
            disabled={submitting}
            onClick={() => handleSubmitPayroll("employee")}
            style={{ backgroundColor: BRAND, border: "none", fontWeight: 600 }}
          >
            {submitting ? "Submitting..." : "Submit payroll"}
          </Button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 4: EMPLOYEE PAYROLL DONE
  // =========================================================================
  if (view === "employee_done") {
    return (
      <div style={{ maxWidth: "850px", margin: "2rem auto", paddingBottom: "4rem" }}>
        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "12px", padding: "2.5rem" }}>
          <h1 style={{ fontSize: "2rem", fontWeight: 700, color: "#111827", marginBottom: "0.5rem" }}>
            You&apos;re all set
          </h1>
          <p style={{ color: "#4b5563", fontSize: "0.95rem", marginBottom: "1.5rem" }}>
            Payroll submitted for {fmtFullDate(payDate)}. Total withdrawal: <strong>{fmtMoney(lastRunResult?.total_amount ?? empTotals.totalDebit)}</strong> from {paidFrom}.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", marginBottom: "2rem" }}>
            <Button onClick={() => setView("home")} style={{ backgroundColor: BRAND, border: "none", fontWeight: 600 }}>
              Go to Pay dashboard
            </Button>
            <Button variant="outline-secondary" onClick={() => navigate("/admin/payroll/pay/history")}>
              See the full summary
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 5B: CONTRACTOR PAYROLL STEP 2 OF 2 (Exact Image 7 Replica in Brand Colors)
  // =========================================================================
  if (view === "contractor_step2") {
    const unlinkedDirectDepositRows = directDepositRows.filter((r) => !r.stripe_connect_account_id);
    const linkedDirectDepositTotal = directDepositRows
      .filter((r) => r.stripe_connect_account_id)
      .reduce((sum, r) => sum + computeContractorRowTotal(r), 0);
    const needsBalanceFunding =
      stripeBalance.configured &&
      linkedDirectDepositTotal > 0 &&
      Number(stripeBalance.available_usd || 0) < linkedDirectDepositTotal;

    const minsAgo = Math.max(0, Math.floor((Date.now() - lastSavedAt.getTime()) / 60000));
    const savedLabel = minsAgo === 0 ? "Last saved less than a minute ago" : `Last saved ${minsAgo} minute${minsAgo === 1 ? "" : "s"} ago`;

    return (
      <div style={{ maxWidth: "1100px", margin: "0 auto", paddingBottom: "4rem" }}>
        {toastMessage && (
          <div style={{ position: "fixed", bottom: "24px", right: "24px", backgroundColor: "#1e1b4b", color: "#fff", padding: "0.85rem 1.25rem", borderRadius: "10px", boxShadow: "0 10px 25px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", gap: "0.6rem", zIndex: 9999, fontSize: "0.875rem", fontWeight: 600 }}>
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Breadcrumb (Image 7) */}
        <div style={{ fontSize: "0.86rem", marginBottom: "0.5rem" }}>
          <button
            type="button"
            onClick={() => setView("home")}
            style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, textDecoration: "underline", padding: 0, cursor: "pointer" }}
          >
            Pay
          </button>
          <span style={{ color: "#6b7280" }}> / Pay contractors</span>
        </div>

        {/* Heading + Progress Bar (Image 7) */}
        <h1 style={{ fontSize: "2rem", fontWeight: 700, color: "#111827", marginBottom: "0.75rem", letterSpacing: "-0.015em" }}>
          Pay contractors
        </h1>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.84rem", marginBottom: "0.45rem" }}>
          <span style={{ color: "#374151", fontWeight: 500 }}>Review and submit</span>
          <span style={{ color: "#111827", fontWeight: 600, textDecoration: "underline" }}>Step 2 of 2</span>
        </div>
        <div style={{ height: "6px", width: "100%", backgroundColor: "#e5e7eb", borderRadius: "9999px", overflow: "hidden", marginBottom: "2rem" }}>
          <div style={{ height: "100%", width: "100%", backgroundColor: BRAND, borderRadius: "9999px" }} />
        </div>

        {/* Review your payment details (Image 7) */}
        <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "#111827", marginBottom: "0.75rem" }}>
          Review your payment details
        </div>

        <div
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e5e7eb",
            borderRadius: "12px",
            padding: "1.35rem 1.75rem",
            display: "grid",
            gridTemplateColumns: "repeat(5, minmax(140px, 1fr))",
            gap: "1.25rem",
            marginBottom: "1.25rem"
          }}
        >
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#374151", marginBottom: "0.25rem" }}>Total payments</div>
            <div style={{ fontSize: "1.05rem", color: "#111827", fontWeight: 500 }}>{fmtMoney(selectedContractorTotal)}</div>
          </div>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#374151", marginBottom: "0.25rem" }}>Withdrawal amount</div>
            <div style={{ fontSize: "1.05rem", color: "#111827", fontWeight: 600 }}>{fmtMoney(directDepositWithdrawal)}</div>
          </div>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#374151", marginBottom: "0.25rem" }}>Bank account</div>
            <div style={{ fontSize: "1.02rem", color: "#111827" }}>{paidFrom}</div>
          </div>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#374151", marginBottom: "0.25rem" }}>Withdrawal date</div>
            <div style={{ fontSize: "1.02rem", color: "#111827" }}>{fmtFullDate(withdrawalDate)}</div>
          </div>
          <div>
            <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "#374151", marginBottom: "0.25rem" }}>Payday</div>
            <div style={{ fontSize: "1.02rem", color: "#111827" }}>{fmtFullDate(payDate)}</div>
          </div>
        </div>

        {/* Direct Deposit & 3rd-Party Breakdown Notice */}
        <div
          style={{
            backgroundColor: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: "10px",
            padding: "0.85rem 1.15rem",
            marginBottom: "1.25rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            fontSize: "0.84rem"
          }}
        >
          <div style={{ color: "#334155" }}>
            <strong>{directDepositRows.filter((r) => r.stripe_connect_account_id).length}</strong> US contractor(s) ({fmtMoney(linkedDirectDepositTotal)}) will be paid <strong>directly to their bank accounts</strong> immediately on submit
            {checkThirdPartyRows.length > 0 && (
              <> • <strong>{checkThirdPartyRows.length}</strong> Non-US / Check contractor(s) ({fmtMoney(selectedContractorTotal - directDepositWithdrawal)}) will be <strong>synced &amp; recorded</strong> for third-party payout</>
            )}
            .
          </div>

          {needsBalanceFunding && stripeBalance.is_test_mode && (
            <Button
              size="sm"
              variant="outline-primary"
              disabled={toppingUp}
              onClick={handleSandboxTopup}
              style={{ borderColor: BRAND, color: BRAND, fontWeight: 600 }}
            >
              {toppingUp ? "Funding..." : `+ Fund Sandbox Balance (Avail: ${fmtMoney(stripeBalance.available_usd)})`}
            </Button>
          )}
        </div>

        {unlinkedDirectDepositRows.length > 0 && (
          <div
            style={{
              backgroundColor: "#fffbeb",
              border: "1px solid #fde68a",
              borderRadius: "10px",
              padding: "0.85rem 1.15rem",
              marginBottom: "1.25rem",
              fontSize: "0.84rem",
              color: "#92400e",
              display: "flex",
              alignItems: "center",
              gap: "0.6rem"
            }}
          >
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>
              <strong>{unlinkedDirectDepositRows.map((r) => r.staff_name).join(", ")}</strong> has not entered direct deposit bank details yet. Their payment will be recorded as <em>Pending Bank Setup</em> so you can release their transfer in one click once their bank account is added.
            </span>
          </div>
        )}

        {/* Collapsible: What your contractors worked (Image 7) */}
        <div
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e5e7eb",
            borderRadius: "12px",
            overflow: "hidden",
            marginBottom: "2rem"
          }}
        >
          <button
            type="button"
            onClick={() => setContractorsWorkedOpen(!contractorsWorkedOpen)}
            style={{
              width: "100%",
              background: "none",
              border: "none",
              padding: "1.15rem 1.5rem",
              display: "flex",
              alignItems: "center",
              gap: "0.6rem",
              fontSize: "1.02rem",
              fontWeight: 700,
              color: "#111827",
              cursor: "pointer",
              textAlign: "left"
            }}
          >
            {contractorsWorkedOpen ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
            <span>What your contractors worked</span>
          </button>

          {contractorsWorkedOpen && (
            <div style={{ padding: "0 1.5rem 1.25rem" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.9rem" }}>
                <thead>
                  <tr style={{ borderTop: "1px solid #e5e7eb", borderBottom: "1px solid #e5e7eb", color: "#4b5563" }}>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "left", fontWeight: 600 }}>Contractor</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "left", fontWeight: 600 }}>Payout channel</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "right", fontWeight: 600 }}>Hours</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "right", fontWeight: 600 }}>Reimbursements</th>
                    <th style={{ padding: "0.75rem 0.5rem", textAlign: "right", fontWeight: 600 }}>Total Pay</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedPayableRows.map((r) => {
                    const rowTotal = computeContractorRowTotal(r);
                    const reimb = Number(r.reimbursement || 0);
                    const isCheck = (r.payment_method || "").toLowerCase() === "check";
                    return (
                      <tr key={r.staff_id} style={{ borderBottom: "1px solid #e5e7eb" }}>
                        <td style={{ padding: "0.85rem 0.5rem", color: "#111827" }}>
                          <div>{r.display_name || r.staff_name}</div>
                          {r.invoice_number && (
                            <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>Invoice #{r.invoice_number}</div>
                          )}
                        </td>
                        <td style={{ padding: "0.85rem 0.5rem", fontSize: "0.82rem" }}>
                          {isCheck ? (
                            <span style={{ color: "#6b7280" }}>Check (3rd-party / Sync only)</span>
                          ) : r.stripe_connect_account_id ? (
                            <span style={{ color: "#15803d", fontWeight: 600 }}>
                              Direct deposit {r.bank_account_last4 ? `(•••• ${r.bank_account_last4})` : "• Linked"}
                            </span>
                          ) : (
                            <span style={{ color: "#b45309", fontWeight: 600 }}>Direct deposit (Bank needed)</span>
                          )}
                        </td>
                        <td style={{ padding: "0.85rem 0.5rem", textAlign: "right", color: "#374151" }}>
                          {Number(r.hours_worked || 0).toFixed(2)}
                        </td>
                        <td style={{ padding: "0.85rem 0.5rem", textAlign: "right", color: "#374151" }}>
                          {reimb > 0 ? fmtMoney(reimb) : "--"}
                        </td>
                        <td style={{ padding: "0.85rem 0.5rem", textAlign: "right", color: "#111827", fontWeight: 500 }}>
                          {fmtMoney(rowTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Sticky/Bottom Action Bar (Image 7) */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            paddingTop: "1rem",
            borderTop: "1px solid #e5e7eb"
          }}
        >
          <span style={{ fontSize: "0.86rem", color: "#6b7280" }}>{savedLabel}</span>
          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button
              type="button"
              onClick={() => setView("contractor")}
              style={{
                backgroundColor: "#ffffff",
                border: "1px solid #111827",
                borderRadius: "8px",
                padding: "0.6rem 1.35rem",
                fontWeight: 600,
                fontSize: "0.92rem",
                color: "#111827",
                cursor: "pointer"
              }}
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmitPayroll("all_contractors")}
              style={{
                backgroundColor: BRAND,
                border: `1px solid ${BRAND}`,
                borderRadius: "8px",
                padding: "0.6rem 1.5rem",
                fontWeight: 600,
                fontSize: "0.92rem",
                color: "#ffffff",
                cursor: submitting ? "not-allowed" : "pointer",
                opacity: submitting ? 0.7 : 1
              }}
            >
              {submitting ? "Submitting payments..." : "Submit payments"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 5A: CONTRACTOR PAYROLL STEP 1 WORKSHEET (Exact Images 2, 3, 4, 5, 6)
  // =========================================================================
  const visibleRows = rows.filter((r) => {
    if (regionFilter === "us" && !r.is_us) return false;
    if (regionFilter === "non_us" && r.is_us) return false;
    if (methodFilter !== "all" && (r.payment_method || "").toLowerCase() !== methodFilter.toLowerCase()) return false;
    if (onlyWithPayFilter && computeContractorRowTotal(r) <= 0) return false;
    if (contractorSearch.trim()) {
      const q = contractorSearch.trim().toLowerCase();
      const m1 = (r.staff_name || "").toLowerCase().includes(q);
      const m2 = (r.display_name || "").toLowerCase().includes(q);
      const m3 = (r.country || "").toLowerCase().includes(q);
      if (!m1 && !m2 && !m3) return false;
    }
    return true;
  });

  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((r) => r.selected);

  const toggleSelectAllVisible = (checked) => {
    const visibleIds = new Set(visibleRows.map((r) => r.staff_id));
    setRows((prev) =>
      prev.map((r) => (visibleIds.has(r.staff_id) ? { ...r, selected: checked } : r))
    );
    setLastSavedAt(new Date());
  };

  const sheetTotals = visibleRows.reduce(
    (acc, r) => {
      const hrs = Number(r.hours_worked || 0);
      const flat = Number(r.flat_amount || 0);
      const bon = Number(r.bonus || 0);
      const reimb = Number(r.reimbursement || 0);
      const tips = Number(r.tips || 0);
      const ctips = Number(r.cash_tips || 0);
      const pay = computeContractorRowTotal(r);
      acc.hours += hrs;
      acc.flat += flat;
      acc.bonus += bon;
      acc.reimb += reimb;
      acc.tips += tips;
      acc.cashTips += ctips;
      acc.pay += pay;
      return acc;
    },
    { hours: 0, flat: 0, bonus: 0, reimb: 0, tips: 0, cashTips: 0, pay: 0 }
  );

  const applyInvoiceToRows = (onlySelected = false) => {
    const val = bulkInvoiceInput.trim();
    if (!val) return;
    setRows((prev) =>
      prev.map((r) => {
        if (onlySelected && !r.selected) return r;
        const existingInvs = Array.isArray(r.invoices) && r.invoices.length > 0
          ? r.invoices.map((inv, idx) => (idx === 0 ? { ...inv, invoice_number: val } : inv))
          : [{ id: `inv-${r.staff_id}`, invoice_number: val, show_amounts: false, flat_amount: "", reimbursement: "", bonus: "", note: "", file_name: "", file_path: "" }];
        return { ...r, invoice_number: val, invoices: existingInvs };
      })
    );
    setShowBulkInvoicePopover(false);
    setLastSavedAt(new Date());
    showToast(`Applied invoice #${val} to ${onlySelected ? "selected" : "all"} contractors.`);
  };

  const handleResetWorksheet = () => {
    setRows(JSON.parse(JSON.stringify(initialRowsSnapshot)));
    setLastSavedAt(new Date());
    showToast("Worksheet reset to synced hours.");
  };

  const openQuickBankSetup = (row) => {
    setBankSetupRow(row);
    setQuickBankError("");
    setQuickBankForm({
      account_holder_name: row.staff_name || "",
      bank_account_type: "Checking",
      bank_routing: "",
      account_number: "",
      bank_name: row.bank_name || "",
      birthday: "",
      ssn_last4: "",
      phone: "",
      street: "",
      city: "",
      state: "",
      zip: ""
    });
  };

  const cellBorder = "1px solid #d1d5db";
  const headerCellStyle = {
    backgroundColor: "#f8f9fa",
    borderRight: cellBorder,
    borderBottom: cellBorder,
    padding: "0.7rem 0.75rem",
    fontSize: "0.81rem",
    fontWeight: 600,
    color: "#374151",
    whiteSpace: "nowrap",
    userSelect: "none",
    verticalAlign: "middle"
  };

  const getDataCellStyle = (cellKey, align = "right", extra = {}) => {
    const isFocused = activeCell === cellKey;
    return {
      borderRight: cellBorder,
      borderBottom: cellBorder,
      padding: 0,
      height: "44px",
      verticalAlign: "middle",
      textAlign: align,
      backgroundColor: "#ffffff",
      boxShadow: isFocused ? `inset 0 0 0 2px ${BRAND}` : "none",
      position: "relative",
      ...extra
    };
  };

  const cellInputStyle = (align = "right") => ({
    width: "100%",
    height: "43px",
    border: "none",
    outline: "none",
    background: "transparent",
    padding: "0 0.75rem",
    fontSize: "0.85rem",
    color: "#111827",
    textAlign: align,
    fontFamily: "inherit"
  });

  const renderCurrencyCell = (row, fieldKey, minWidth = "115px") => {
    const cellKey = `${row.staff_id}:${fieldKey}`;
    const rawVal = row[fieldKey];
    const numVal = Number(rawVal || 0);
    const isFocused = activeCell === cellKey;
    const displayVal = isFocused
      ? (rawVal === 0 || rawVal === "0" ? "" : rawVal)
      : (numVal !== 0 ? numVal.toFixed(2) : "");

    return (
      <td style={getDataCellStyle(cellKey, "right", { minWidth })}>
        <input
          type="number"
          step="0.01"
          value={displayVal}
          onFocus={() => setActiveCell(cellKey)}
          onBlur={() => setActiveCell((prev) => (prev === cellKey ? null : prev))}
          onChange={(e) => updateRow(row.staff_id, fieldKey, e.target.value)}
          style={cellInputStyle("right")}
        />
      </td>
    );
  };

  const activeFilterCount =
    (regionFilter !== "all" ? 1 : 0) +
    (methodFilter !== "all" ? 1 : 0) +
    (onlyWithPayFilter ? 1 : 0);

  return (
    <div style={{ maxWidth: "100%", margin: "0 auto", paddingBottom: "4rem" }}>
      {toastMessage && (
        <div style={{ position: "fixed", bottom: "24px", right: "24px", backgroundColor: "#1e1b4b", color: "#fff", padding: "0.85rem 1.25rem", borderRadius: "10px", boxShadow: "0 10px 25px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", gap: "0.6rem", zIndex: 9999, fontSize: "0.875rem", fontWeight: 600 }}>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Hidden CSV Input */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv"
        style={{ display: "none" }}
        onChange={handleImportCsv}
      />

      {/* Breadcrumb & Step 1 Header */}
      <div style={{ fontSize: "0.85rem", marginBottom: "0.4rem" }}>
        <button
          type="button"
          onClick={() => setView("home")}
          style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, textDecoration: "underline", padding: 0, cursor: "pointer" }}
        >
          Pay
        </button>
        <span style={{ color: "#6b7280" }}> / Pay contractors</span>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "1rem", marginBottom: "0.6rem" }}>
        <div>
          <h1 style={{ fontSize: "1.9rem", fontWeight: 700, color: "#111827", margin: 0, letterSpacing: "-0.015em" }}>
            Pay contractors
          </h1>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", fontSize: "0.82rem" }}>
          <span style={{ color: "#6b7280", fontWeight: 600 }}>Period:</span>
          <input
            type="date"
            value={payPeriodStart}
            onChange={(e) => {
              setPayPeriodStart(e.target.value);
              loadPreview("all_contractors", e.target.value, payPeriodEnd);
            }}
            style={{ padding: "0.28rem 0.5rem", border: "1px solid #d1d5db", borderRadius: "6px", fontSize: "0.82rem" }}
          />
          <span style={{ color: "#6b7280" }}>to</span>
          <input
            type="date"
            value={payPeriodEnd}
            onChange={(e) => {
              setPayPeriodEnd(e.target.value);
              loadPreview("all_contractors", payPeriodStart, e.target.value);
            }}
            style={{ padding: "0.28rem 0.5rem", border: "1px solid #d1d5db", borderRadius: "6px", fontSize: "0.82rem" }}
          />
          <span style={{ color: "#6b7280", fontWeight: 600, marginLeft: "0.4rem" }}>Payday:</span>
          <input
            type="date"
            value={payDate}
            onChange={(e) => setPayDate(e.target.value)}
            style={{ padding: "0.28rem 0.5rem", border: "1px solid #d1d5db", borderRadius: "6px", fontSize: "0.82rem" }}
          />
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.83rem", marginBottom: "0.4rem" }}>
        <span style={{ color: "#4b5563" }}>Enter hours &amp; final adjustments</span>
        <span style={{ color: "#111827", fontWeight: 600 }}>Step 1 of 2</span>
      </div>
      <div style={{ height: "5px", width: "100%", backgroundColor: "#e5e7eb", borderRadius: "9999px", overflow: "hidden", marginBottom: "1.25rem" }}>
        <div style={{ height: "100%", width: "50%", backgroundColor: BRAND, borderRadius: "9999px" }} />
      </div>

      {/* Top 4-Column Summary Strip (Exact match to Image 2) */}
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e5e7eb",
          borderRadius: "10px",
          padding: "1rem 1.5rem",
          display: "grid",
          gridTemplateColumns: "repeat(4, 1fr)",
          gap: "1rem",
          marginBottom: "1rem"
        }}
      >
        <div>
          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#374151" }}>Debit date</div>
          <div style={{ fontSize: "0.95rem", color: "#4b5563", marginTop: "0.15rem" }}>{fmtShortDate(withdrawalDate)}</div>
        </div>
        <div>
          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#374151" }}>Contractors paid</div>
          <div style={{ fontSize: "0.95rem", color: "#4b5563", marginTop: "0.15rem" }}>{selectedPayableRows.length}</div>
        </div>
        <div>
          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#374151" }}>Total worked</div>
          <div style={{ fontSize: "0.95rem", color: "#4b5563", marginTop: "0.15rem" }}>
            {sheetTotals.hours.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} hrs
          </div>
        </div>
        <div>
          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "#374151" }}>Total payments</div>
          <div style={{ fontSize: "0.95rem", color: "#111827", fontWeight: 600, marginTop: "0.15rem" }}>
            {fmtMoney(selectedContractorTotal)}
          </div>
        </div>
      </div>

      {/* Dismissible Synced Hours Banner with "Got it" button (Exact match to Image 2) */}
      {!dismissedSyncBanner && (
        <div
          style={{
            backgroundColor: BRAND_SOFT,
            border: "1px solid #c4b5fd",
            borderRadius: "10px",
            padding: "1rem 1.25rem",
            marginBottom: "1.15rem",
            display: "flex",
            alignItems: "flex-start",
            gap: "0.75rem"
          }}
        >
          <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: BRAND }} />
          <div>
            <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "#111827", marginBottom: "0.55rem" }}>
              Below are the hours you synced for {fmtRangeHuman(payPeriodStart, payPeriodEnd)}.
            </div>
            <button
              type="button"
              onClick={() => setDismissedSyncBanner(true)}
              style={{
                backgroundColor: "#ffffff",
                border: "1px solid #374151",
                borderRadius: "6px",
                padding: "0.28rem 0.75rem",
                fontSize: "0.8rem",
                fontWeight: 600,
                color: "#111827",
                cursor: "pointer"
              }}
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Toolbar Row 1: Search people + Sync hours link (Image 2) */}
      <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "0.85rem" }}>
        <div style={{ position: "relative", width: "290px", maxWidth: "100%" }}>
          <Search className="w-4 h-4 text-gray-400" style={{ position: "absolute", left: "11px", top: "50%", transform: "translateY(-50%)" }} />
          <input
            type="text"
            placeholder="Search people"
            value={contractorSearch}
            onChange={(e) => setContractorSearch(e.target.value)}
            style={{
              width: "100%",
              height: "38px",
              padding: "0.4rem 0.75rem 0.4rem 2.15rem",
              border: "1px solid #9ca3af",
              borderRadius: "6px",
              fontSize: "0.875rem",
              outline: "none"
            }}
          />
        </div>

        <button
          type="button"
          disabled={syncingHours}
          onClick={handleInlineSyncHours}
          style={{
            background: "none",
            border: "none",
            padding: 0,
            color: "#111827",
            fontWeight: 600,
            fontSize: "0.86rem",
            textDecoration: "underline",
            cursor: syncingHours ? "wait" : "pointer"
          }}
        >
          {syncingHours ? "Syncing hours..." : "Sync hours"}
        </button>
      </div>

      {/* Toolbar Row 2: Select all (N) on left | Filter, Columns, Import payment data on right (Image 2) */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          marginBottom: "0.65rem",
          padding: "0 0.25rem"
        }}
      >
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem", fontSize: "0.875rem", color: "#374151", cursor: "pointer", userSelect: "none" }}>
          <input
            type="checkbox"
            checked={allVisibleSelected}
            onChange={(e) => toggleSelectAllVisible(e.target.checked)}
            style={{ width: "17px", height: "17px", accentColor: BRAND, cursor: "pointer" }}
          />
          <span>Select all ({visibleRows.length})</span>
        </label>

        <div style={{ display: "flex", alignItems: "center", gap: "1.15rem", flexWrap: "wrap" }}>
          {/* Filter Dropdown */}
          <Dropdown align="end">
            <Dropdown.Toggle
              as="button"
              type="button"
              className="p-0 border-0 bg-transparent"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                fontSize: "0.85rem",
                fontWeight: 600,
                color: activeFilterCount > 0 ? BRAND : "#111827",
                textDecoration: "underline",
                cursor: "pointer"
              }}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
            </Dropdown.Toggle>
            <Dropdown.Menu style={{ minWidth: "240px", padding: "0.75rem", fontSize: "0.83rem" }}>
              <div className="fw-bold text-secondary small mb-1">Contractor Group</div>
              {[
                { id: "all", label: "All Contractors (US & Non-US)" },
                { id: "us", label: "US Contractors only" },
                { id: "non_us", label: "Non-US Contractors only" }
              ].map((opt) => (
                <Form.Check
                  key={opt.id}
                  type="radio"
                  name="region-filter"
                  id={`reg-${opt.id}`}
                  label={opt.label}
                  checked={regionFilter === opt.id}
                  onChange={() => setRegionFilter(opt.id)}
                  className="mb-1"
                />
              ))}
              <hr className="my-2" />
              <div className="fw-bold text-secondary small mb-1">Payment Type</div>
              {[
                { id: "all", label: "All Payment Types" },
                { id: "Direct deposit", label: "Direct deposit (App payout)" },
                { id: "Check", label: "Check (3rd-party / Remitly)" }
              ].map((opt) => (
                <Form.Check
                  key={opt.id}
                  type="radio"
                  name="method-filter"
                  id={`meth-${opt.id}`}
                  label={opt.label}
                  checked={methodFilter === opt.id}
                  onChange={() => setMethodFilter(opt.id)}
                  className="mb-1"
                />
              ))}
              <hr className="my-2" />
              <Form.Check
                type="checkbox"
                id="only-with-pay-chk"
                label="Only contractors with pay > $0"
                checked={onlyWithPayFilter}
                onChange={(e) => setOnlyWithPayFilter(e.target.checked)}
              />
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setRegionFilter("all");
                    setMethodFilter("all");
                    setOnlyWithPayFilter(false);
                  }}
                  style={{ marginTop: "0.5rem", background: "none", border: "none", color: BRAND, fontWeight: 600, fontSize: "0.78rem", padding: 0, textDecoration: "underline", cursor: "pointer" }}
                >
                  Clear all filters
                </button>
              )}
            </Dropdown.Menu>
          </Dropdown>

          {/* Columns Dropdown */}
          <Dropdown align="end">
            <Dropdown.Toggle
              as="button"
              type="button"
              className="p-0 border-0 bg-transparent"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                fontSize: "0.85rem",
                fontWeight: 600,
                color: "#111827",
                textDecoration: "underline",
                cursor: "pointer"
              }}
            >
              <ColumnsIcon className="w-3.5 h-3.5" />
              <span>Columns</span>
            </Dropdown.Toggle>
            <Dropdown.Menu style={{ minWidth: "210px", padding: "0.75rem", fontSize: "0.83rem" }}>
              {[
                { key: "flat_amount", label: "Flat amount" },
                { key: "bonus", label: "Bonus" },
                { key: "reimbursement", label: "Reimbursements" },
                { key: "tips", label: "Tips" },
                { key: "cash_tips", label: "Cash tips" },
                { key: "invoice", label: "Invoice" },
                { key: "note", label: "Note" },
                { key: "payment_type", label: "Payment type" }
              ].map((col) => (
                <Form.Check
                  key={col.key}
                  type="checkbox"
                  id={`col-toggle-${col.key}`}
                  label={col.label}
                  checked={visibleCols[col.key]}
                  onChange={(e) => setVisibleCols((prev) => ({ ...prev, [col.key]: e.target.checked }))}
                  className="mb-1"
                />
              ))}
            </Dropdown.Menu>
          </Dropdown>

          {/* Bulk Stamp Invoice # Dropdown (Matches Image 6 bulk "072" workflow) */}
          <Dropdown align="end" show={showBulkInvoicePopover} onToggle={(next) => setShowBulkInvoicePopover(next)}>
            <Dropdown.Toggle
              as="button"
              type="button"
              className="p-0 border-0 bg-transparent"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                fontSize: "0.85rem",
                fontWeight: 600,
                color: BRAND,
                textDecoration: "underline",
                cursor: "pointer"
              }}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Bulk invoice #</span>
            </Dropdown.Toggle>
            <Dropdown.Menu style={{ minWidth: "250px", padding: "0.85rem", fontSize: "0.83rem" }}>
              <div className="fw-bold small mb-2">Stamp Invoice Number</div>
              <Form.Control
                size="sm"
                type="text"
                value={bulkInvoiceInput}
                onChange={(e) => setBulkInvoiceInput(e.target.value)}
                placeholder="e.g. 072"
                className="mb-2"
              />
              <div className="d-flex gap-2">
                <Button size="sm" variant="outline-secondary" className="flex-fill" onClick={() => applyInvoiceToRows(true)}>
                  Selected ({selectedRows.length})
                </Button>
                <Button size="sm" style={{ backgroundColor: BRAND, borderColor: BRAND }} className="flex-fill" onClick={() => applyInvoiceToRows(false)}>
                  Apply to All
                </Button>
              </div>
            </Dropdown.Menu>
          </Dropdown>

          {/* Import payment data */}
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem",
              background: "none",
              border: "none",
              padding: 0,
              fontSize: "0.85rem",
              fontWeight: 600,
              color: "#111827",
              textDecoration: "underline",
              cursor: "pointer"
            }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import payment data</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* EXACT GUSTO SPREADSHEET WORKSHEET GRID (Images 2, 3, 4, 6)          */}
      {/* =================================================================== */}
      <div
        style={{
          borderTop: cellBorder,
          borderLeft: cellBorder,
          backgroundColor: "#ffffff",
          overflowX: "auto",
          borderRadius: "4px"
        }}
      >
        {loading ? (
          <div style={{ padding: "3rem", textAlign: "center", borderRight: cellBorder, borderBottom: cellBorder }}>
            <Spinner animation="border" size="sm" style={{ color: BRAND }} />{" "}
            <span className="ms-2 text-muted">Loading contractor worksheet...</span>
          </div>
        ) : (
          <table
            style={{
              width: "100%",
              minWidth: "1360px",
              borderCollapse: "separate",
              borderSpacing: 0,
              fontSize: "0.85rem"
            }}
          >
            <thead>
              <tr>
                <th
                  style={{
                    ...headerCellStyle,
                    width: "44px",
                    minWidth: "44px",
                    textAlign: "center",
                    position: "sticky",
                    left: 0,
                    zIndex: 4
                  }}
                />
                <th
                  style={{
                    ...headerCellStyle,
                    width: "225px",
                    minWidth: "225px",
                    textAlign: "left",
                    position: "sticky",
                    left: "44px",
                    zIndex: 4,
                    boxShadow: "2px 0 4px -2px rgba(0,0,0,0.08)"
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                    <span>Contractors</span>
                    <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                  </span>
                </th>
                <th style={{ ...headerCellStyle, minWidth: "125px", textAlign: "left" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                    <span>Total pay</span>
                    <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                  </span>
                </th>
                <th style={{ ...headerCellStyle, minWidth: "105px", textAlign: "left" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                    <span>Rate</span>
                    <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                  </span>
                </th>
                <th
                  style={{
                    ...headerCellStyle,
                    minWidth: "115px",
                    textAlign: "left",
                    backgroundColor: activeCell?.endsWith(":hours_worked") ? "#eef2ff" : "#f8f9fa"
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                    <span>Hours</span>
                    <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                  </span>
                </th>
                {visibleCols.flat_amount && (
                  <th style={{ ...headerCellStyle, minWidth: "115px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Flat<br />amount</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.bonus && (
                  <th style={{ ...headerCellStyle, minWidth: "110px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Bonus</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.reimbursement && (
                  <th style={{ ...headerCellStyle, minWidth: "145px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Reimbursements</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.tips && (
                  <th style={{ ...headerCellStyle, minWidth: "100px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Tips</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.cash_tips && (
                  <th style={{ ...headerCellStyle, minWidth: "110px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Cash tips</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.invoice && (
                  <th
                    onClick={() => setShowBulkInvoicePopover(!showBulkInvoicePopover)}
                    title="Click a cell below to open contractor invoices, or use Bulk invoice # above"
                    style={{
                      ...headerCellStyle,
                      minWidth: "115px",
                      textAlign: "left",
                      cursor: "pointer",
                      backgroundColor: activeCell?.endsWith(":invoice") ? "#eef2ff" : "#f8f9fa"
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Invoice</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.note && (
                  <th style={{ ...headerCellStyle, minWidth: "185px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Note</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                {visibleCols.payment_type && (
                  <th style={{ ...headerCellStyle, minWidth: "155px", textAlign: "left" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                      <span>Payment<br />type</span>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                    </span>
                  </th>
                )}
                <th style={{ ...headerCellStyle, width: "86px", minWidth: "86px", textAlign: "center" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <span>Actions</span>
                    <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                  </span>
                </th>
              </tr>
            </thead>

            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={14}
                    style={{
                      padding: "2.5rem",
                      textAlign: "center",
                      color: "#6b7280",
                      borderRight: cellBorder,
                      borderBottom: cellBorder
                    }}
                  >
                    No contractors match the current search or filter.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => {
                  const rowTotal = computeContractorRowTotal(r);
                  const hoursCellKey = `${r.staff_id}:hours_worked`;
                  const isHoursFocused = activeCell === hoursCellKey;
                  const invCellKey = `${r.staff_id}:invoice`;
                  const noteCellKey = `${r.staff_id}:memo`;
                  const isDirect = (r.payment_method || "").toLowerCase() !== "check";

                  return (
                    <tr key={r.staff_id}>
                      {/* Sticky Checkbox */}
                      <td
                        style={{
                          borderRight: cellBorder,
                          borderBottom: cellBorder,
                          width: "44px",
                          minWidth: "44px",
                          textAlign: "center",
                          verticalAlign: "middle",
                          backgroundColor: "#ffffff",
                          position: "sticky",
                          left: 0,
                          zIndex: 2
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(r.selected)}
                          onChange={(e) => updateRow(r.staff_id, "selected", e.target.checked)}
                          style={{ width: "17px", height: "17px", accentColor: BRAND, cursor: "pointer", verticalAlign: "middle" }}
                        />
                      </td>

                      {/* Sticky Contractor Name (Last, First underlined in brand color, matching Images 2-6) */}
                      <td
                        style={{
                          borderRight: cellBorder,
                          borderBottom: cellBorder,
                          padding: "0.45rem 0.75rem",
                          height: "44px",
                          verticalAlign: "middle",
                          backgroundColor: "#ffffff",
                          position: "sticky",
                          left: "44px",
                          zIndex: 2,
                          boxShadow: "2px 0 4px -2px rgba(0,0,0,0.08)"
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.4rem" }}>
                          <button
                            type="button"
                            onClick={() => navigate(`/admin/payroll/people/${r.staff_id}`)}
                            title={`${r.staff_name} • ${r.country}`}
                            style={{
                              background: "none",
                              border: "none",
                              padding: 0,
                              color: BRAND,
                              fontWeight: 600,
                              fontSize: "0.84rem",
                              textDecoration: "underline",
                              cursor: "pointer",
                              textAlign: "left",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap"
                            }}
                          >
                            {r.display_name || r.staff_name}
                          </button>

                          {isDirect && (
                            <span
                              title={
                                r.stripe_connect_account_id
                                  ? `Direct deposit ready${r.bank_account_last4 ? ` (•••• ${r.bank_account_last4})` : ""}`
                                  : "US contractor — bank account not added yet (click ⋮ to add)"
                              }
                              style={{
                                width: "7px",
                                height: "7px",
                                borderRadius: "50%",
                                flexShrink: 0,
                                backgroundColor: r.stripe_connect_account_id ? "#16a34a" : "#f59e0b"
                              }}
                            />
                          )}
                        </div>
                        {r.is_dismissed_with_unpaid_hours && (
                          <div style={{ fontSize: "0.68rem", color: "#b45309", fontWeight: 700 }}>
                            Dismissed • Unpaid hrs
                          </div>
                        )}
                      </td>

                      {/* Total pay */}
                      <td
                        style={{
                          borderRight: cellBorder,
                          borderBottom: cellBorder,
                          padding: "0 0.75rem",
                          height: "44px",
                          verticalAlign: "middle",
                          textAlign: "right",
                          backgroundColor: "#fafafa",
                          color: "#374151",
                          fontWeight: 500,
                          whiteSpace: "nowrap"
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.35rem" }}>
                          <Lock className="w-3 h-3 text-gray-300 flex-shrink-0" />
                          <span>{fmtMoney(rowTotal)}</span>
                        </div>
                      </td>

                      {/* Rate */}
                      <td
                        style={{
                          borderRight: cellBorder,
                          borderBottom: cellBorder,
                          padding: "0 0.75rem",
                          height: "44px",
                          verticalAlign: "middle",
                          textAlign: "right",
                          backgroundColor: "#fafafa",
                          color: "#4b5563",
                          whiteSpace: "nowrap"
                        }}
                      >
                        {fmtMoney(r.hourly_rate)}/hr
                      </td>

                      {/* Hours (Seamless worksheet cell: shows 48.00 normally, 48.00 hrs when focused like Image 2) */}
                      <td style={getDataCellStyle(hoursCellKey, "right", { minWidth: "115px" })}>
                        <div style={{ display: "flex", alignItems: "center", height: "43px", paddingRight: isHoursFocused ? "0.55rem" : 0 }}>
                          <input
                            type="number"
                            step="0.25"
                            value={
                              isHoursFocused
                                ? r.hours_worked
                                : Number(r.hours_worked || 0).toFixed(2)
                            }
                            onFocus={() => setActiveCell(hoursCellKey)}
                            onBlur={() => setActiveCell((prev) => (prev === hoursCellKey ? null : prev))}
                            onChange={(e) => updateRow(r.staff_id, "hours_worked", e.target.value)}
                            style={{
                              ...cellInputStyle("right"),
                              paddingRight: isHoursFocused ? "0.25rem" : "0.75rem"
                            }}
                          />
                          {isHoursFocused && (
                            <span style={{ fontSize: "0.8rem", color: "#6b7280", userSelect: "none" }}>hrs</span>
                          )}
                        </div>
                      </td>

                      {/* Flat amount, Bonus, Reimbursements, Tips, Cash tips */}
                      {visibleCols.flat_amount && renderCurrencyCell(r, "flat_amount", "115px")}
                      {visibleCols.bonus && renderCurrencyCell(r, "bonus", "110px")}
                      {visibleCols.reimbursement && renderCurrencyCell(r, "reimbursement", "145px")}
                      {visibleCols.tips && renderCurrencyCell(r, "tips", "100px")}
                      {visibleCols.cash_tips && renderCurrencyCell(r, "cash_tips", "110px")}

                      {/* Invoice Cell — CLICK OPENS "{Name}'s invoices" OFFCANVAS (Images 4, 5, 6) */}
                      {visibleCols.invoice && (
                        <td
                          onClick={() => openInvoiceDrawer(r)}
                          title={`Click to manage ${r.first_name}'s invoices`}
                          style={{
                            ...getDataCellStyle(invCellKey, "left", {
                              minWidth: "115px",
                              cursor: "pointer",
                              padding: "0 0.75rem"
                            })
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: "43px", color: "#111827", fontSize: "0.85rem" }}>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {r.invoice_number || ""}
                            </span>
                            {Array.isArray(r.invoices) && r.invoices.some((inv) => inv.file_path) && (
                              <FileText className="w-3.5 h-3.5 flex-shrink-0" style={{ color: BRAND }} />
                            )}
                          </div>
                        </td>
                      )}

                      {/* Note Cell */}
                      {visibleCols.note && (
                        <td style={getDataCellStyle(noteCellKey, "left", { minWidth: "185px" })}>
                          <input
                            type="text"
                            value={r.memo || ""}
                            onFocus={() => setActiveCell(noteCellKey)}
                            onBlur={() => setActiveCell((prev) => (prev === noteCellKey ? null : prev))}
                            onChange={(e) => updateRow(r.staff_id, "memo", e.target.value)}
                            style={cellInputStyle("left")}
                          />
                        </td>
                      )}

                      {/* Payment type inline cell select (Exact match to Images 4 & 6) */}
                      {visibleCols.payment_type && (
                        <td
                          style={{
                            borderRight: cellBorder,
                            borderBottom: cellBorder,
                            padding: "0 0.5rem",
                            height: "44px",
                            verticalAlign: "middle",
                            backgroundColor: "#ffffff"
                          }}
                        >
                          <select
                            value={isDirect ? "Direct deposit" : "Check"}
                            onChange={(e) => updateRow(r.staff_id, "payment_method", e.target.value)}
                            style={{
                              width: "100%",
                              height: "36px",
                              border: "none",
                              outline: "none",
                              background: "transparent",
                              color: BRAND,
                              fontWeight: 600,
                              fontSize: "0.84rem",
                              cursor: "pointer"
                            }}
                          >
                            <option value="Direct deposit">Direct deposit</option>
                            <option value="Check">Check</option>
                          </select>
                        </td>
                      )}

                      {/* Actions (⋮) */}
                      <td
                        style={{
                          borderRight: cellBorder,
                          borderBottom: cellBorder,
                          textAlign: "center",
                          verticalAlign: "middle",
                          backgroundColor: "#ffffff"
                        }}
                      >
                        <Dropdown align="end">
                          <Dropdown.Toggle
                            as="button"
                            type="button"
                            className="border-0 bg-transparent p-1"
                            style={{ color: "#4b5563", cursor: "pointer" }}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Dropdown.Toggle>
                          <Dropdown.Menu style={{ fontSize: "0.83rem" }}>
                            <Dropdown.Item onClick={() => openInvoiceDrawer(r)}>
                              Manage {r.first_name}&apos;s invoices
                            </Dropdown.Item>
                            {r.is_us && (
                              <Dropdown.Item onClick={() => openQuickBankSetup(r)}>
                                {r.stripe_connect_account_id ? "Update direct deposit bank" : "Add direct deposit bank"}
                              </Dropdown.Item>
                            )}
                            <Dropdown.Item onClick={() => navigate(`/admin/payroll/time-attendance/timesheets/${r.staff_id}?start=${payPeriodStart}&end=${payPeriodEnd}`)}>
                              View logged timesheet
                            </Dropdown.Item>
                            <Dropdown.Divider />
                            <Dropdown.Item
                              className="text-danger"
                              onClick={() => {
                                setRows((prev) =>
                                  prev.map((x) =>
                                    x.staff_id === r.staff_id
                                      ? { ...x, hours_worked: 0, flat_amount: 0, bonus: 0, reimbursement: 0, tips: 0, cash_tips: 0, memo: "", selected: false }
                                      : x
                                  )
                                );
                              }}
                            >
                              Clear payment row
                            </Dropdown.Item>
                          </Dropdown.Menu>
                        </Dropdown>
                      </td>
                    </tr>
                  );
                })
              )}

              {/* SPREADSHEET FOOTER "Total" ROW (Exact match to Images 2, 3, 4, 6) */}
              {visibleRows.length > 0 && (
                <tr style={{ backgroundColor: "#ffffff", fontWeight: 700, fontSize: "0.83rem", color: "#111827" }}>
                  <td
                    colSpan={2}
                    style={{
                      borderRight: cellBorder,
                      borderBottom: cellBorder,
                      padding: "0.65rem 0.75rem",
                      position: "sticky",
                      left: 0,
                      zIndex: 2,
                      backgroundColor: "#ffffff",
                      boxShadow: "2px 0 4px -2px rgba(0,0,0,0.08)"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span>Total</span>
                      <span>{visibleRows.length}</span>
                    </div>
                  </td>
                  <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                    {fmtMoney(sheetTotals.pay)}
                  </td>
                  <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem" }} />
                  <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                    {sheetTotals.hours.toFixed(2)} <span style={{ fontWeight: 400, color: "#6b7280" }}>hrs</span>
                  </td>
                  {visibleCols.flat_amount && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {sheetTotals.flat > 0 ? fmtMoney(sheetTotals.flat) : ""}
                    </td>
                  )}
                  {visibleCols.bonus && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {sheetTotals.bonus > 0 ? fmtMoney(sheetTotals.bonus) : ""}
                    </td>
                  )}
                  {visibleCols.reimbursement && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {sheetTotals.reimb > 0 ? fmtMoney(sheetTotals.reimb) : ""}
                    </td>
                  )}
                  {visibleCols.tips && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {sheetTotals.tips > 0 ? fmtMoney(sheetTotals.tips) : ""}
                    </td>
                  )}
                  {visibleCols.cash_tips && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder, padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {sheetTotals.cashTips > 0 ? fmtMoney(sheetTotals.cashTips) : ""}
                    </td>
                  )}
                  {visibleCols.invoice && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder }} />
                  )}
                  {visibleCols.note && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder }} />
                  )}
                  {visibleCols.payment_type && (
                    <td style={{ borderRight: cellBorder, borderBottom: cellBorder }} />
                  )}
                  <td style={{ borderRight: cellBorder, borderBottom: cellBorder }} />
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Bottom Action Bar: Reset worksheet | Cancel | Review summary (Image 2) */}
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          alignItems: "center",
          gap: "1rem",
          marginTop: "1.25rem"
        }}
      >
        <button
          type="button"
          onClick={handleResetWorksheet}
          style={{
            background: "none",
            border: "none",
            color: "#111827",
            fontWeight: 600,
            fontSize: "0.9rem",
            textDecoration: "underline",
            cursor: "pointer",
            marginRight: "0.25rem"
          }}
        >
          Reset worksheet
        </button>

        <button
          type="button"
          onClick={() => setView("home")}
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #374151",
            borderRadius: "8px",
            padding: "0.58rem 1.25rem",
            fontWeight: 600,
            fontSize: "0.9rem",
            color: "#111827",
            cursor: "pointer"
          }}
        >
          Cancel
        </button>

        <button
          type="button"
          disabled={selectedPayableRows.length === 0}
          onClick={() => {
            refreshStripeBalance();
            setView("contractor_step2");
          }}
          style={{
            backgroundColor: BRAND,
            border: `1px solid ${BRAND}`,
            borderRadius: "8px",
            padding: "0.58rem 1.35rem",
            fontWeight: 600,
            fontSize: "0.9rem",
            color: "#ffffff",
            cursor: selectedPayableRows.length === 0 ? "not-allowed" : "pointer",
            opacity: selectedPayableRows.length === 0 ? 0.55 : 1
          }}
        >
          Review summary
        </button>
      </div>

      {/* =================================================================== */}
      {/* RIGHT OFFCANVAS: "{FirstName}'s invoices" (Exact Image 5 Replica!)  */}
      {/* =================================================================== */}
      <Offcanvas
        show={Boolean(invoiceDrawerRow)}
        onHide={closeInvoiceDrawer}
        placement="end"
        style={{ width: "560px", maxWidth: "96vw" }}
      >
        <Offcanvas.Header closeButton style={{ padding: "1.35rem 1.75rem 0.75rem", borderBottom: "none" }}>
          <Offcanvas.Title style={{ fontSize: "1.35rem", fontWeight: 700, color: "#111827" }}>
            {invoiceDrawerRow?.first_name || "Contractor"}&apos;s invoices
          </Offcanvas.Title>
        </Offcanvas.Header>

        <Offcanvas.Body style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "0.5rem 1.75rem 1.5rem" }}>
          <div>
            {/* Hidden file input for "Upload an invoice" */}
            <input
              ref={invoiceFileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              style={{ display: "none" }}
              onChange={handleInvoiceFileUpload}
            />

            {/* Warning Banner: "These invoice amounts are not in this payment yet" (Image 5) */}
            {invoiceDirty && (
              <div
                style={{
                  backgroundColor: "#fffbeb",
                  border: "1px solid #f59e0b",
                  borderRadius: "10px",
                  padding: "1.1rem 1.25rem",
                  marginBottom: "1.35rem",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.75rem"
                }}
              >
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "#b45309" }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.94rem", color: "#111827", marginBottom: "0.2rem" }}>
                    These invoice amounts are not in this payment yet
                  </div>
                  <div style={{ fontSize: "0.85rem", color: "#4b5563", marginBottom: "0.85rem" }}>
                    Save these changes to add the invoice amounts to this contractor&apos;s payment.
                  </div>
                  <button
                    type="button"
                    onClick={() => saveInvoiceDrawerChanges(true)}
                    style={{
                      backgroundColor: "#ffffff",
                      border: "1px solid #374151",
                      borderRadius: "6px",
                      padding: "0.42rem 0.95rem",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      color: "#111827",
                      cursor: "pointer"
                    }}
                  >
                    Save these changes
                  </button>
                </div>
              </div>
            )}

            {/* Total Display (Image 5) */}
            <div style={{ marginBottom: "1.1rem" }}>
              <div style={{ fontSize: "0.84rem", color: "#4b5563" }}>Total</div>
              <div style={{ fontSize: "1.02rem", fontWeight: 600, color: "#111827", marginTop: "0.1rem" }}>
                {fmtMoney(draftInvoicesAddedTotal)}
              </div>
            </div>

            {/* Invoice Cards List (Image 5) */}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem", marginBottom: "1rem" }}>
              {draftInvoices.map((inv) => (
                <div
                  key={inv.id}
                  style={{
                    border: "1px solid #e5e7eb",
                    borderRadius: "8px",
                    padding: "1.1rem 1.25rem",
                    backgroundColor: "#ffffff"
                  }}
                >
                  <label style={{ display: "block", fontSize: "0.84rem", fontWeight: 600, color: "#111827", marginBottom: "0.4rem" }}>
                    Invoice number
                  </label>
                  <input
                    type="text"
                    value={inv.invoice_number}
                    onChange={(e) => updateDraftInvoice(inv.id, "invoice_number", e.target.value)}
                    placeholder="e.g. 072"
                    style={{
                      width: "100%",
                      height: "42px",
                      padding: "0 0.85rem",
                      border: `2px solid ${BRAND}`,
                      borderRadius: "6px",
                      fontSize: "0.92rem",
                      color: "#111827",
                      outline: "none",
                      marginBottom: "0.65rem"
                    }}
                  />

                  {inv.file_path && (
                    <div
                      style={{
                        backgroundColor: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderRadius: "6px",
                        padding: "0.45rem 0.7rem",
                        fontSize: "0.8rem",
                        marginBottom: "0.65rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center"
                      }}
                    >
                      <span className="text-truncate me-2">
                        <FileText className="w-3.5 h-3.5 inline me-1" style={{ color: BRAND }} />
                        {inv.file_name || "Attached invoice"}
                      </span>
                      <a
                        href={getContractorInvoiceFileUrl(inv.file_path)}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: BRAND, fontWeight: 600, whiteSpace: "nowrap" }}
                      >
                        View <ExternalLink className="w-3 h-3 inline" />
                      </a>
                    </div>
                  )}

                  {inv.show_amounts && (
                    <div className="row g-2 mb-3 mt-1 p-2 rounded" style={{ backgroundColor: "#f9fafb", border: "1px solid #e5e7eb" }}>
                      <div className="col-4">
                        <Form.Label className="small fw-semibold mb-1">Flat amount ($)</Form.Label>
                        <Form.Control
                          size="sm"
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={inv.flat_amount}
                          onChange={(e) => updateDraftInvoice(inv.id, "flat_amount", e.target.value)}
                        />
                      </div>
                      <div className="col-4">
                        <Form.Label className="small fw-semibold mb-1">Reimbursement ($)</Form.Label>
                        <Form.Control
                          size="sm"
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={inv.reimbursement}
                          onChange={(e) => updateDraftInvoice(inv.id, "reimbursement", e.target.value)}
                        />
                      </div>
                      <div className="col-4">
                        <Form.Label className="small fw-semibold mb-1">Bonus ($)</Form.Label>
                        <Form.Control
                          size="sm"
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={inv.bonus}
                          onChange={(e) => updateDraftInvoice(inv.id, "bonus", e.target.value)}
                        />
                      </div>
                      <div className="col-12">
                        <Form.Label className="small fw-semibold mb-1">Note</Form.Label>
                        <Form.Control
                          size="sm"
                          type="text"
                          placeholder="e.g. 2 sub hrs @ $5/hr."
                          value={inv.note}
                          onChange={(e) => updateDraftInvoice(inv.id, "note", e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", gap: "1rem", fontSize: "0.84rem" }}>
                    <button
                      type="button"
                      onClick={() => deleteDraftInvoice(inv.id)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        color: "#111827",
                        fontWeight: 600,
                        textDecoration: "underline",
                        cursor: "pointer"
                      }}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraftInvoice(inv.id, "show_amounts", !inv.show_amounts)}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        color: "#111827",
                        fontWeight: 600,
                        textDecoration: "underline",
                        cursor: "pointer"
                      }}
                    >
                      {inv.show_amounts ? "Hide amounts" : "Add amounts"}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Full-width "Upload an invoice" button (Image 5) */}
            <button
              type="button"
              disabled={uploadingInvoice}
              onClick={() => invoiceFileInputRef.current?.click()}
              style={{
                width: "100%",
                height: "42px",
                backgroundColor: "#ffffff",
                border: "1px solid #374151",
                borderRadius: "8px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.5rem",
                fontWeight: 600,
                fontSize: "0.88rem",
                color: "#111827",
                cursor: "pointer",
                marginBottom: "1rem"
              }}
            >
              <Upload className="w-4 h-4" />
              <span>{uploadingInvoice ? "Uploading invoice..." : "Upload an invoice"}</span>
            </button>

            {/* Centered "Add manually" link (Image 5) */}
            <div style={{ textAlign: "center" }}>
              <button
                type="button"
                onClick={addDraftInvoiceManually}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "#111827",
                  fontWeight: 600,
                  fontSize: "0.86rem",
                  textDecoration: "underline",
                  cursor: "pointer"
                }}
              >
                Add manually
              </button>
            </div>
          </div>

          {/* Sticky Bottom Footer: Cancel | Save (Image 5) */}
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "0.75rem",
              paddingTop: "1rem",
              borderTop: "1px solid #e5e7eb",
              marginTop: "1.5rem"
            }}
          >
            <button
              type="button"
              onClick={closeInvoiceDrawer}
              style={{
                backgroundColor: "#ffffff",
                border: "1px solid #374151",
                borderRadius: "8px",
                padding: "0.52rem 1.25rem",
                fontWeight: 600,
                fontSize: "0.88rem",
                color: "#111827",
                cursor: "pointer"
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => saveInvoiceDrawerChanges(false)}
              style={{
                backgroundColor: BRAND,
                border: `1px solid ${BRAND}`,
                borderRadius: "8px",
                padding: "0.52rem 1.35rem",
                fontWeight: 600,
                fontSize: "0.88rem",
                color: "#ffffff",
                cursor: "pointer"
              }}
            >
              Save
            </button>
          </div>
        </Offcanvas.Body>
      </Offcanvas>

      {/* =================================================================== */}
      {/* INLINE ADMIN DIRECT DEPOSIT BANK DRAWER (From row ⋮ menu)           */}
      {/* =================================================================== */}
      <Offcanvas
        show={Boolean(bankSetupRow)}
        onHide={() => setBankSetupRow(null)}
        placement="end"
        style={{ width: "480px", maxWidth: "95vw" }}
      >
        <Offcanvas.Header closeButton className="border-bottom">
          <Offcanvas.Title style={{ fontSize: "1.05rem", fontWeight: 700 }}>
            Direct Deposit Bank Account — {bankSetupRow?.staff_name}
          </Offcanvas.Title>
        </Offcanvas.Header>
        <Offcanvas.Body>
          <Form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!bankSetupRow) return;
              setQuickBankError("");
              setQuickBankSaving(true);
              try {
                const updated = await adminUpdateStaffBankAccount(bankSetupRow.staff_id, {
                  payment_method: "Direct deposit",
                  account_holder_name: quickBankForm.account_holder_name,
                  bank_account_type: quickBankForm.bank_account_type,
                  bank_routing: quickBankForm.bank_routing,
                  account_number: quickBankForm.account_number,
                  bank_name: quickBankForm.bank_name,
                  birthday: quickBankForm.birthday,
                  ssn_last4: quickBankForm.ssn_last4,
                  phone: quickBankForm.phone,
                  address: {
                    street: quickBankForm.street,
                    city: quickBankForm.city,
                    state: quickBankForm.state,
                    zip: quickBankForm.zip,
                    country: "United States of America"
                  }
                });
                setRows((prev) =>
                  prev.map((r) =>
                    r.staff_id === bankSetupRow.staff_id
                      ? {
                          ...r,
                          payment_method: "Direct deposit",
                          stripe_connect_account_id: updated.stripe_connect_account_id,
                          stripe_connect_onboarded: updated.stripe_connect_onboarded,
                          direct_deposit_ready: updated.direct_deposit_ready,
                          bank_name: updated.bank_name,
                          bank_account_last4: updated.bank_account_last4
                        }
                      : r
                  )
                );
                setBankSetupRow(null);
                showToast(`Direct deposit linked for ${updated.name} (•••• ${updated.bank_account_last4}).`);
              } catch (err) {
                setQuickBankError(err.response?.data?.error || "Could not verify bank account.");
              } finally {
                setQuickBankSaving(false);
              }
            }}
          >
            {quickBankError && (
              <div style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", padding: "0.65rem 0.85rem", borderRadius: "8px", fontSize: "0.82rem", marginBottom: "1rem" }}>
                {quickBankError}
              </div>
            )}
            <div className="row g-2 mb-2">
              <div className="col-8">
                <Form.Label className="small fw-semibold">Account Holder Legal Name *</Form.Label>
                <Form.Control
                  size="sm"
                  value={quickBankForm.account_holder_name}
                  onChange={(e) => setQuickBankForm({ ...quickBankForm, account_holder_name: e.target.value })}
                  required
                />
              </div>
              <div className="col-4">
                <Form.Label className="small fw-semibold">Type *</Form.Label>
                <Form.Select
                  size="sm"
                  value={quickBankForm.bank_account_type}
                  onChange={(e) => setQuickBankForm({ ...quickBankForm, bank_account_type: e.target.value })}
                >
                  <option value="Checking">Checking</option>
                  <option value="Savings">Savings</option>
                </Form.Select>
              </div>
            </div>
            <div className="row g-2 mb-2">
              <div className="col-6">
                <Form.Label className="small fw-semibold">9-Digit Routing # *</Form.Label>
                <Form.Control
                  size="sm"
                  maxLength={9}
                  placeholder="110000000"
                  value={quickBankForm.bank_routing}
                  onChange={(e) => setQuickBankForm({ ...quickBankForm, bank_routing: e.target.value.replace(/\D/g, "").slice(0, 9) })}
                  required
                />
              </div>
              <div className="col-6">
                <Form.Label className="small fw-semibold">Account Number *</Form.Label>
                <Form.Control
                  size="sm"
                  type="password"
                  autoComplete="off"
                  placeholder="Account number"
                  value={quickBankForm.account_number}
                  onChange={(e) => setQuickBankForm({ ...quickBankForm, account_number: e.target.value.replace(/\D/g, "") })}
                  required
                />
              </div>
            </div>
            <div className="p-2 rounded border bg-light mb-3">
              <div className="small fw-bold text-secondary mb-2">US Recipient Verification (if not already on profile)</div>
              <div className="row g-2">
                <div className="col-5">
                  <Form.Label className="small fw-semibold mb-1">DOB *</Form.Label>
                  <Form.Control size="sm" type="date" value={quickBankForm.birthday} onChange={(e) => setQuickBankForm({ ...quickBankForm, birthday: e.target.value })} required />
                </div>
                <div className="col-3">
                  <Form.Label className="small fw-semibold mb-1">SSN Last 4 *</Form.Label>
                  <Form.Control size="sm" maxLength={4} value={quickBankForm.ssn_last4} onChange={(e) => setQuickBankForm({ ...quickBankForm, ssn_last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} required />
                </div>
                <div className="col-4">
                  <Form.Label className="small fw-semibold mb-1">Phone *</Form.Label>
                  <Form.Control size="sm" value={quickBankForm.phone} onChange={(e) => setQuickBankForm({ ...quickBankForm, phone: e.target.value })} required />
                </div>
                <div className="col-12">
                  <Form.Label className="small fw-semibold mb-1">Street *</Form.Label>
                  <Form.Control size="sm" value={quickBankForm.street} onChange={(e) => setQuickBankForm({ ...quickBankForm, street: e.target.value })} required />
                </div>
                <div className="col-5">
                  <Form.Label className="small fw-semibold mb-1">City *</Form.Label>
                  <Form.Control size="sm" value={quickBankForm.city} onChange={(e) => setQuickBankForm({ ...quickBankForm, city: e.target.value })} required />
                </div>
                <div className="col-3">
                  <Form.Label className="small fw-semibold mb-1">State *</Form.Label>
                  <Form.Control size="sm" maxLength={2} placeholder="TX" value={quickBankForm.state} onChange={(e) => setQuickBankForm({ ...quickBankForm, state: e.target.value.toUpperCase() })} required />
                </div>
                <div className="col-4">
                  <Form.Label className="small fw-semibold mb-1">ZIP *</Form.Label>
                  <Form.Control size="sm" value={quickBankForm.zip} onChange={(e) => setQuickBankForm({ ...quickBankForm, zip: e.target.value })} required />
                </div>
              </div>
            </div>
            <div className="d-flex justify-content-end gap-2">
              <Button variant="light" size="sm" onClick={() => setBankSetupRow(null)} disabled={quickBankSaving}>Cancel</Button>
              <Button size="sm" type="submit" disabled={quickBankSaving} style={{ backgroundColor: BRAND, borderColor: BRAND, fontWeight: 600 }}>
                {quickBankSaving ? "Verifying..." : "Save Bank Account"}
              </Button>
            </div>
          </Form>
        </Offcanvas.Body>
      </Offcanvas>
    </div>
  );
};

export default PayrollPayPage;
