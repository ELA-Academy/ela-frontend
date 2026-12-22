import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Filter, RefreshCw, CheckCircle2 } from "lucide-react";
import { Table, Form } from "react-bootstrap";
import { getPayrollHistory, retryStripePayout } from "../../../services/payrollService";

const BRAND = "#673de6";

const PayrollPayHistoryPage = () => {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [methodFilter, setMethodFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState(null);
  const [toast, setToast] = useState("");

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 4500);
  };

  useEffect(() => {
    getPayrollHistory()
      .then((res) => setItems(res.items || []))
      .catch((err) => console.error("Failed to load pay history:", err))
      .finally(() => setLoading(false));
  }, []);

  const handleRetry = async (e, item) => {
    e.stopPropagation();
    setRetryingId(item.id);
    try {
      const updated = await retryStripePayout(item.id);
      setItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      showToast(`Direct deposit sent to ${updated.staff_name} ($${Number(updated.net_pay).toFixed(2)}).`);
    } catch (err) {
      showToast(err.response?.data?.error || "Could not send direct deposit.");
    } finally {
      setRetryingId(null);
    }
  };

  const filtered = items.filter((i) =>
    methodFilter === "all" ? true : (i.payment_method || "").toLowerCase() === methodFilter.toLowerCase()
  );

  return (
    <div style={{ maxWidth: "1180px", margin: "0 auto", paddingBottom: "4rem" }}>
      {toast && (
        <div style={{ position: "fixed", bottom: "24px", right: "24px", backgroundColor: "#1e1b4b", color: "#fff", padding: "0.85rem 1.25rem", borderRadius: "10px", boxShadow: "0 10px 25px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", gap: "0.6rem", zIndex: 9999, fontSize: "0.875rem", fontWeight: 600 }}>
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      <button
        type="button"
        onClick={() => navigate("/admin/payroll/pay")}
        style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.3rem", padding: 0, marginBottom: "1rem", cursor: "pointer" }}
      >
        <ArrowLeft className="w-4 h-4" /> Back to Pay
      </button>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem", flexWrap: "wrap", gap: "1rem" }}>
        <h1 style={{ fontSize: "1.85rem", fontWeight: 700, color: "#111827", margin: 0 }}>Pay History</h1>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Filter className="w-4 h-4 text-gray-500" />
          <Form.Select size="sm" style={{ width: "220px" }} value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)}>
            <option value="all">All Payment Methods</option>
            <option value="Direct deposit">Direct deposit (US Bank)</option>
            <option value="Check">Check (3rd-Party / Non-US)</option>
          </Form.Select>
        </div>
      </div>

      <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", overflow: "hidden" }}>
        <Table hover responsive style={{ fontSize: "0.86rem", marginBottom: 0 }}>
          <thead>
            <tr style={{ backgroundColor: "#f9fafb" }}>
              <th>Pay Date</th>
              <th>Invoice #</th>
              <th>Contractor / Employee</th>
              <th>Method &amp; Status</th>
              <th>Rate</th>
              <th>Hours</th>
              <th>Adjustments</th>
              <th>Note</th>
              <th className="text-end">Total</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={9} className="text-center py-4 text-muted">Loading pay history...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={9} className="text-center py-4 text-muted">No payment records yet. Submit a payroll run from the Pay tab.</td></tr>
            ) : (
              filtered.map((item) => {
                const isCheck = (item.payment_method || "").toLowerCase() === "check";
                const adjTotal =
                  Number(item.flat_amount || 0) +
                  Number(item.bonus || 0) +
                  Number(item.reimbursement || 0) +
                  Number(item.tips || 0) +
                  Number(item.cash_tips || 0);
                return (
                  <tr
                    key={item.id}
                    style={{ cursor: "pointer" }}
                    onClick={() => navigate(`/admin/payroll/pay/contractors/${item.payroll_run_id || item.id}`)}
                  >
                    <td>{item.pay_date}</td>
                    <td className="fw-semibold">{item.invoice_number ? `#${item.invoice_number}` : "—"}</td>
                    <td className="fw-semibold" style={{ color: BRAND }}>{item.staff_name}</td>
                    <td>
                      <div>{isCheck ? "Check" : "Direct deposit"}{item.bank_last4 ? ` ••••${item.bank_last4}` : ""}</div>
                      {item.payout_status === "paid" ? (
                        <span style={{ fontSize: "0.73rem", color: "#15803d", fontWeight: 600 }}>● Sent to bank</span>
                      ) : isCheck || item.payout_status === "third_party" ? (
                        <span style={{ fontSize: "0.73rem", color: "#64748b" }}>● Synced (3rd-party)</span>
                      ) : (
                        <button
                          type="button"
                          disabled={retryingId === item.id}
                          onClick={(e) => handleRetry(e, item)}
                          style={{
                            marginTop: "0.2rem",
                            backgroundColor: BRAND,
                            color: "#fff",
                            border: "none",
                            borderRadius: "4px",
                            padding: "0.15rem 0.5rem",
                            fontSize: "0.71rem",
                            fontWeight: 600,
                            cursor: "pointer"
                          }}
                        >
                          <RefreshCw className="w-3 h-3 inline me-1" />
                          {retryingId === item.id ? "Sending..." : "Retry Direct Deposit"}
                        </button>
                      )}
                    </td>
                    <td>${Number(item.hourly_rate).toFixed(2)}</td>
                    <td>{item.hours_worked}h</td>
                    <td>{adjTotal > 0 ? `$${adjTotal.toFixed(2)}` : "—"}</td>
                    <td style={{ color: "#6b7280" }}>{item.memo || "—"}</td>
                    <td className="text-end fw-bold">${Number(item.net_pay).toFixed(2)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </Table>
      </div>
    </div>
  );
};

export default PayrollPayHistoryPage;
