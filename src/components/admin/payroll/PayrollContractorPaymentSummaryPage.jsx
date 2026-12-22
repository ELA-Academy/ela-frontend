import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Info,
  Printer,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  FileText
} from "lucide-react";
import { Button, Modal, Spinner } from "react-bootstrap";
import {
  getPayrollRunDetail,
  getPaymentItemDetail,
  retryStripePayout,
  getContractorInvoiceFileUrl
} from "../../../services/payrollService";
import "../../../styles/GustoTheme.css";

const BRAND = "#673de6";

const fmtMoney = (n) =>
  `$${Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const PayrollContractorPaymentSummaryPage = () => {
  const { paymentId } = useParams();
  const navigate = useNavigate();

  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState(null);
  const [toastMessage, setToastMessage] = useState("");
  const [memoModalItem, setMemoModalItem] = useState(null);
  const [stubModalItem, setStubModalItem] = useState(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 4500);
  };

  const loadRunData = async () => {
    setLoading(true);
    try {
      const runRes = await getPayrollRunDetail(paymentId);
      setRun(runRes);
    } catch (err) {
      // Fallback if paymentId is an individual PayrollPaymentItem ID
      try {
        const itemRes = await getPaymentItemDetail(paymentId);
        if (itemRes?.payroll_run_id) {
          const parentRun = await getPayrollRunDetail(itemRes.payroll_run_id);
          setRun(parentRun);
        } else if (itemRes) {
          setRun({
            id: itemRes.id,
            pay_date: itemRes.pay_date,
            pay_period_start: itemRes.pay_period_start,
            pay_period_end: itemRes.pay_period_end,
            paid_from: itemRes.paid_from || "Checking Account",
            total_amount: itemRes.net_pay,
            items: [itemRes]
          });
        }
      } catch (innerErr) {
        console.error("Failed to load payment summary:", innerErr);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRunData();
  }, [paymentId]);

  const handleRetryPayout = async (item) => {
    setRetryingId(item.id);
    try {
      const updated = await retryStripePayout(item.id);
      setRun((prev) => ({
        ...prev,
        items: (prev?.items || []).map((i) => (i.id === updated.id ? updated : i))
      }));
      showToast(`Direct deposit transfer sent to ${updated.staff_name} (${fmtMoney(updated.net_pay)}).`);
    } catch (err) {
      const errMsg = err.response?.data?.error || "Direct deposit transfer failed.";
      const errItem = err.response?.data?.item;
      if (errItem) {
        setRun((prev) => ({
          ...prev,
          items: (prev?.items || []).map((i) => (i.id === errItem.id ? errItem : i))
        }));
      }
      showToast(errMsg);
    } finally {
      setRetryingId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-5 text-center text-muted">
        <Spinner animation="border" size="sm" style={{ color: BRAND }} />{" "}
        <span className="ms-2">Loading payment summary...</span>
      </div>
    );
  }

  if (!run) {
    return (
      <div className="p-5 text-center">
        <h3 className="fs-5 fw-bold mb-2">Payroll summary not found</h3>
        <Button variant="link" onClick={() => navigate("/admin/payroll/pay/history")}>
          ← Back to pay history
        </Button>
      </div>
    );
  }

  const items = run.items || [];
  const totalPayments = items.reduce((s, i) => s + Number(i.net_pay || 0), 0);
  const directDepositDebited = items
    .filter((i) => (i.payment_method || "").toLowerCase() !== "check")
    .reduce((s, i) => s + Number(i.net_pay || 0), 0);

  return (
    <div style={{ maxWidth: "1280px", margin: "0 auto", paddingBottom: "4rem" }}>
      {toastMessage && (
        <div
          style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            backgroundColor: "#1e1b4b",
            color: "#ffffff",
            padding: "0.85rem 1.25rem",
            borderRadius: "10px",
            boxShadow: "0 10px 25px rgba(0,0,0,0.2)",
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            zIndex: 9999,
            fontSize: "0.875rem",
            fontWeight: 600
          }}
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      <div style={{ marginBottom: "1.75rem" }}>
        <button
          type="button"
          onClick={() => navigate("/admin/payroll/pay/history")}
          style={{
            background: "none",
            border: "none",
            color: BRAND,
            fontSize: "0.9rem",
            fontWeight: 600,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.4rem",
            padding: 0,
            marginBottom: "0.5rem"
          }}
        >
          <ArrowLeft className="w-4 h-4" /> Back to pay history
        </button>

        <h1 style={{ fontSize: "1.85rem", fontWeight: 700, color: "#111827", margin: 0 }}>
          Contractor payments summary
        </h1>
        <div style={{ fontSize: "0.9rem", color: "#6b7280", marginTop: "0.2rem" }}>
          Payday: <strong>{run.pay_date || "—"}</strong>
          {run.pay_period_start && run.pay_period_end && (
            <> • Period: {run.pay_period_start} – {run.pay_period_end}</>
          )}
        </div>
      </div>

      {/* Top 2 Cards: Payment Receipt & Payment Details */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: "1.5rem", marginBottom: "2rem" }}>
        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "14px", padding: "1.75rem" }}>
          <h2 style={{ fontSize: "1.15rem", fontWeight: 700, color: "#111827", marginBottom: "1.25rem" }}>
            Payment receipt
          </h2>

          <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "0.5rem 1rem", fontSize: "0.9rem", marginBottom: "1.25rem" }}>
            <span style={{ color: "#6b7280" }}>From:</span>
            <span style={{ fontWeight: 600, color: "#111827" }}>Cooper Galvis Enterprises LLC (ELA Academy)</span>

            <span style={{ color: "#6b7280" }}>Account:</span>
            <span style={{ color: "#111827" }}>{run.paid_from || "Checking Account"}</span>

            <span style={{ color: "#6b7280" }}>Recipients:</span>
            <span style={{ color: "#111827" }}>{items.length} contractor(s)</span>
          </div>

          <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "1rem", display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <div>
              <div style={{ fontSize: "0.82rem", color: "#6b7280" }}>Direct deposit withdrawal</div>
              <div style={{ fontSize: "1.15rem", fontWeight: 700, color: BRAND }}>{fmtMoney(directDepositDebited)}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "0.82rem", color: "#6b7280" }}>Total synced payments</div>
              <div style={{ fontSize: "1.45rem", fontWeight: 700, color: "#111827" }}>{fmtMoney(totalPayments)}</div>
            </div>
          </div>
        </div>

        <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "14px", padding: "1.5rem", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#111827", marginBottom: "0.75rem" }}>
              Disbursement breakdown
            </h3>
            <div className="d-flex justify-content-between py-1 small">
              <span className="text-muted">Direct deposits sent to bank:</span>
              <strong>{items.filter((i) => i.payout_status === "paid").length}</strong>
            </div>
            <div className="d-flex justify-content-between py-1 small">
              <span className="text-muted">3rd-party / Check synced:</span>
              <strong>{items.filter((i) => (i.payment_method || "").toLowerCase() === "check" || i.payout_status === "third_party").length}</strong>
            </div>
            <div className="d-flex justify-content-between py-1 small">
              <span className="text-muted">Pending bank / Needs retry:</span>
              <strong style={{ color: items.some((i) => i.payout_status === "failed" || i.payout_status === "pending_bank") ? "#b45309" : "#111827" }}>
                {items.filter((i) => i.payout_status === "failed" || i.payout_status === "pending_bank").length}
              </strong>
            </div>
          </div>

          <div className="mt-3">
            <Button variant="outline-secondary" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5 me-1 inline" /> Print Summary
            </Button>
          </div>
        </div>
      </div>

      {/* Main Contractor Breakdown Table */}
      <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "14px", overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #e5e7eb", textAlign: "left", color: "#6b7280", backgroundColor: "#f8fafc" }}>
                <th style={{ padding: "0.85rem 1rem", fontWeight: 600, minWidth: "185px" }}>Contractor</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Invoice</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Rate</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Hours</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Flat amount</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Bonus</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Reimbursement</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Tips</th>
                <th style={{ padding: "0.85rem 0.75rem", fontWeight: 600 }}>Method &amp; Status</th>
                <th style={{ padding: "0.85rem 1rem", fontWeight: 600, textAlign: "right" }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => {
                const isCheck = (c.payment_method || "").toLowerCase() === "check";
                const canRetry = !isCheck && c.payout_status !== "paid";
                const attachedInvoice = Array.isArray(c.invoices) ? c.invoices.find((inv) => inv.file_path) : null;

                return (
                  <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "0.95rem 1rem" }}>
                      <div
                        style={{ fontWeight: 600, color: BRAND, cursor: "pointer", textDecoration: "underline" }}
                        onClick={() => navigate(`/admin/payroll/people/${c.staff_id}`)}
                      >
                        {c.staff_name}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "0.2rem" }}>
                        Stub:{" "}
                        <span
                          style={{ color: BRAND, textDecoration: "underline", cursor: "pointer" }}
                          onClick={() => setStubModalItem(c)}
                        >
                          View
                        </span>
                      </div>
                    </td>

                    <td style={{ padding: "0.95rem 0.75rem", color: "#374151" }}>
                      <div>{c.invoice_number ? `#${c.invoice_number}` : "—"}</div>
                      {attachedInvoice && (
                        <a
                          href={getContractorInvoiceFileUrl(attachedInvoice.file_path)}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: "0.74rem", color: BRAND, fontWeight: 600 }}
                        >
                          <FileText className="w-3 h-3 inline me-1" />
                          File <ExternalLink className="w-2.5 h-2.5 inline" />
                        </a>
                      )}
                    </td>

                    <td style={{ padding: "0.95rem 0.75rem", color: "#374151" }}>{fmtMoney(c.hourly_rate)}</td>
                    <td style={{ padding: "0.95rem 0.75rem", color: "#374151" }}>{Number(c.hours_worked || 0).toFixed(2)}</td>
                    <td style={{ padding: "0.95rem 0.75rem", color: "#6b7280" }}>
                      {Number(c.flat_amount || 0) > 0 ? fmtMoney(c.flat_amount) : "—"}
                    </td>
                    <td style={{ padding: "0.95rem 0.75rem", color: "#374151" }}>{fmtMoney(c.bonus)}</td>
                    <td style={{ padding: "0.95rem 0.75rem", color: "#374151" }}>{fmtMoney(c.reimbursement)}</td>
                    <td style={{ padding: "0.95rem 0.75rem", color: "#374151" }}>
                      {fmtMoney(Number(c.tips || 0) + Number(c.cash_tips || 0))}
                    </td>

                    <td style={{ padding: "0.95rem 0.75rem" }}>
                      <div style={{ fontWeight: 600, color: "#111827" }}>
                        {isCheck ? "Check (3rd-Party)" : "Direct deposit"}
                        {c.bank_last4 ? ` •••• ${c.bank_last4}` : ""}
                      </div>
                      {c.payout_status === "paid" ? (
                        <span style={{ fontSize: "0.74rem", color: "#15803d", fontWeight: 600 }}>
                          ● Sent to bank
                        </span>
                      ) : isCheck || c.payout_status === "third_party" ? (
                        <span style={{ fontSize: "0.74rem", color: "#64748b" }}>
                          ● Synced for 3rd-party payout
                        </span>
                      ) : (
                        <div className="mt-1">
                          <div style={{ fontSize: "0.73rem", color: "#b45309", fontWeight: 600 }}>
                            <AlertTriangle className="w-3 h-3 inline me-1" />
                            {c.payout_status === "pending_bank" ? "Awaiting bank setup" : "Transfer pending/failed"}
                          </div>
                          {c.payout_error && (
                            <div style={{ fontSize: "0.7rem", color: "#dc2626", maxWidth: "230px" }} className="text-truncate" title={c.payout_error}>
                              {c.payout_error}
                            </div>
                          )}
                          {canRetry && (
                            <button
                              type="button"
                              disabled={retryingId === c.id}
                              onClick={() => handleRetryPayout(c)}
                              style={{
                                marginTop: "0.25rem",
                                backgroundColor: BRAND,
                                color: "#fff",
                                border: "none",
                                borderRadius: "5px",
                                padding: "0.2rem 0.55rem",
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "0.25rem"
                              }}
                            >
                              <RefreshCw className={`w-3 h-3 ${retryingId === c.id ? "animate-spin" : ""}`} />
                              {retryingId === c.id ? "Sending..." : "Send Direct Deposit"}
                            </button>
                          )}
                        </div>
                      )}
                    </td>

                    <td style={{ padding: "0.95rem 1rem", textAlign: "right" }}>
                      <div style={{ fontWeight: 700, color: "#111827" }}>{fmtMoney(c.net_pay)}</div>
                      {c.memo && (
                        <button
                          type="button"
                          onClick={() => setMemoModalItem(c)}
                          style={{
                            background: "none",
                            border: "none",
                            color: BRAND,
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            padding: 0
                          }}
                        >
                          <Info className="w-3 h-3 inline me-1" /> memo
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* MEMO MODAL */}
      <Modal show={Boolean(memoModalItem)} onHide={() => setMemoModalItem(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title style={{ fontSize: "1.05rem", fontWeight: 700 }}>
            Payment Note — {memoModalItem?.staff_name}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4 text-sm">
          <p className="mb-2">
            <strong>Note:</strong> {memoModalItem?.memo}
          </p>
          <div className="text-muted small">
            Invoice #{memoModalItem?.invoice_number} • {memoModalItem?.payment_method}
          </div>
        </Modal.Body>
      </Modal>

      {/* PAY STUB MODAL */}
      <Modal show={Boolean(stubModalItem)} onHide={() => setStubModalItem(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title style={{ fontSize: "1.05rem", fontWeight: 700 }}>
            Contractor Pay Stub — {stubModalItem?.staff_name}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4" style={{ fontSize: "0.88rem" }}>
          {stubModalItem && (
            <>
              <div className="d-flex justify-content-between mb-2"><span>Payday:</span><strong>{stubModalItem.pay_date}</strong></div>
              <div className="d-flex justify-content-between mb-2"><span>Invoice #:</span><strong>#{stubModalItem.invoice_number}</strong></div>
              <div className="d-flex justify-content-between mb-2"><span>Method:</span><strong>{stubModalItem.payment_method} {stubModalItem.bank_last4 ? `(•••• ${stubModalItem.bank_last4})` : ""}</strong></div>
              <div className="d-flex justify-content-between mb-2"><span>Regular Hours:</span><strong>{stubModalItem.hours_worked}h @ {fmtMoney(stubModalItem.hourly_rate)}/hr ({fmtMoney(stubModalItem.regular_pay)})</strong></div>
              {Number(stubModalItem.flat_amount || 0) > 0 && (
                <div className="d-flex justify-content-between mb-2"><span>Flat Amount:</span><strong>{fmtMoney(stubModalItem.flat_amount)}</strong></div>
              )}
              {Number(stubModalItem.bonus || 0) > 0 && (
                <div className="d-flex justify-content-between mb-2"><span>Bonus:</span><strong>{fmtMoney(stubModalItem.bonus)}</strong></div>
              )}
              {Number(stubModalItem.reimbursement || 0) > 0 && (
                <div className="d-flex justify-content-between mb-2"><span>Reimbursement:</span><strong>{fmtMoney(stubModalItem.reimbursement)}</strong></div>
              )}
              {stubModalItem.memo && (
                <div className="p-2 bg-light rounded small mb-2"><strong>Note:</strong> {stubModalItem.memo}</div>
              )}
              <hr />
              <div className="d-flex justify-content-between fs-5 fw-bold" style={{ color: BRAND }}>
                <span>Total Paid:</span>
                <span>{fmtMoney(stubModalItem.net_pay)}</span>
              </div>
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" size="sm" onClick={() => window.print()}>
            <Printer className="w-3.5 h-3.5 me-1 inline" /> Print
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setStubModalItem(null)}>Close</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default PayrollContractorPaymentSummaryPage;
