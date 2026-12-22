import React, { useState, useEffect } from "react";
import { CircleDollarSign, Printer, FileText, Landmark, ShieldCheck, AlertCircle } from "lucide-react";
import { Modal, Button, Table } from "react-bootstrap";
import { useNavigate } from "react-router-dom";
import { getMyPayHistory } from "../../services/payrollService";
import { getMyProfile } from "../../services/profileService";
import "../../styles/GustoTheme.css";

const BRAND = "var(--gusto-primary, #673de6)";

const GustoPayPage = () => {
  const navigate = useNavigate();
  const [payments, setPayments] = useState([]);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedPay, setSelectedPay] = useState(null);

  useEffect(() => {
    Promise.all([
      getMyPayHistory().catch(() => ({ payments: [] })),
      getMyProfile().catch(() => null)
    ])
      .then(([payRes, profRes]) => {
        setPayments(payRes?.payments || []);
        setProfile(profRes);
      })
      .finally(() => setLoading(false));
  }, []);

  const isUsWorker = (() => {
    const c = (profile?.country || "United States of America").toLowerCase();
    return c.includes("united states") || c === "us" || c === "usa";
  })();

  const hasBankReady = Boolean(
    profile?.direct_deposit_ready ||
    (profile?.stripe_connect_account_id && profile?.bank_account_last4)
  );

  return (
    <div style={{ maxWidth: "980px", margin: "0 auto", paddingBottom: "4rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontSize: "1.85rem", fontWeight: 700, color: "#111827", marginBottom: "0.35rem" }}>
            Pay
          </h1>
          <p style={{ color: "#6b7280", fontSize: "0.9rem", margin: 0 }}>
            View your processed payments and direct deposit receipts. Check your{" "}
            <button
              type="button"
              onClick={() => navigate("/time-tracking/documents")}
              style={{ background: "none", border: "none", padding: 0, color: BRAND, textDecoration: "underline", fontWeight: 600, cursor: "pointer" }}
            >
              Pay Schedule
            </button>{" "}
            in Documents for upcoming paydays.
          </p>
        </div>

        <Button
          size="sm"
          variant="outline-secondary"
          onClick={() => navigate("/time-tracking/profile?tab=pay")}
          style={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
        >
          <Landmark className="w-4 h-4" />
          {hasBankReady
            ? `Direct Deposit •••• ${profile.bank_account_last4}`
            : "Manage Bank Account"}
        </Button>
      </div>

      {profile && isUsWorker && !hasBankReady && (profile.payment_method || "").toLowerCase() !== "check" && (
        <div
          style={{
            backgroundColor: "#fffbeb",
            border: "1px solid #fde68a",
            borderRadius: "10px",
            padding: "0.9rem 1.15rem",
            marginBottom: "1.25rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            fontSize: "0.86rem",
            color: "#92400e"
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>
              <strong>Add your bank account for Direct Deposit:</strong> Enter your routing and account number so Accounting can deposit your pay straight to your bank on payday.
            </span>
          </div>
          <Button
            size="sm"
            onClick={() => navigate("/time-tracking/profile?tab=pay")}
            style={{ backgroundColor: "#673de6", borderColor: "#673de6", fontWeight: 600 }}
          >
            Add Bank Account
          </Button>
        </div>
      )}

      <div style={{ backgroundColor: "#ffffff", border: "1px solid #e5e7eb", borderRadius: "10px", overflow: "hidden" }}>
        <Table hover responsive style={{ fontSize: "0.875rem", marginBottom: 0 }}>
          <thead>
            <tr style={{ backgroundColor: "#f9fafb" }}>
              <th>Pay Date</th>
              <th>Invoice #</th>
              <th>Payout Status</th>
              <th>Hours</th>
              <th>Rate</th>
              <th>Adjustments</th>
              <th className="text-end">Net Pay</th>
              <th className="text-end">Stub</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="text-center py-4 text-muted">Loading payments...</td></tr>
            ) : payments.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-5 text-muted">
                  <CircleDollarSign className="w-8 h-8 mx-auto mb-2 text-gray-400" />
                  No processed payments yet. Payments appear here as soon as Accounting approves payroll.
                </td>
              </tr>
            ) : (
              payments.map((p) => {
                const extras =
                  Number(p.flat_amount || 0) +
                  Number(p.bonus || 0) +
                  Number(p.reimbursement || 0) +
                  Number(p.tips || 0) +
                  Number(p.cash_tips || 0);
                return (
                  <tr key={p.id}>
                    <td className="fw-semibold">{p.pay_date}</td>
                    <td>{p.invoice_number ? `#${p.invoice_number}` : "—"}</td>
                    <td>
                      {p.payout_status === "paid" ? (
                        <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#15803d", backgroundColor: "#dcfce7", padding: "0.18rem 0.55rem", borderRadius: "9999px" }}>
                          <ShieldCheck className="w-3.5 h-3.5 inline me-1" />
                          Direct Deposit{p.bank_last4 ? ` ••••${p.bank_last4}` : " Sent"}
                        </span>
                      ) : (p.payment_method || "").toLowerCase() === "check" ? (
                        <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#374151", backgroundColor: "#f3f4f6", padding: "0.18rem 0.55rem", borderRadius: "9999px" }}>
                          Processed
                        </span>
                      ) : (
                        <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#b45309", backgroundColor: "#fef3c7", padding: "0.18rem 0.55rem", borderRadius: "9999px" }}>
                          Processing Direct Deposit
                        </span>
                      )}
                    </td>
                    <td>{p.hours_worked}h</td>
                    <td>${Number(p.hourly_rate).toFixed(2)}/hr</td>
                    <td>${extras.toFixed(2)}</td>
                    <td className="text-end fw-bold" style={{ color: BRAND }}>${Number(p.net_pay).toFixed(2)}</td>
                    <td className="text-end">
                      <button
                        type="button"
                        onClick={() => setSelectedPay(p)}
                        style={{ background: "none", border: "none", color: BRAND, fontWeight: 600, cursor: "pointer" }}
                      >
                        <FileText className="w-4 h-4 inline me-1" /> View
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </Table>
      </div>

      <Modal show={!!selectedPay} onHide={() => setSelectedPay(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title style={{ fontSize: "1.1rem", fontWeight: 700 }}>
            Payment Receipt {selectedPay?.invoice_number ? `— Invoice #${selectedPay.invoice_number}` : ""}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {selectedPay && (
            <div style={{ fontSize: "0.9rem" }}>
              <div className="d-flex justify-content-between mb-2"><span>Pay Date:</span><strong>{selectedPay.pay_date}</strong></div>
              {selectedPay.pay_period_start && selectedPay.pay_period_end && (
                <div className="d-flex justify-content-between mb-2">
                  <span>Pay Period:</span>
                  <strong>{selectedPay.pay_period_start} – {selectedPay.pay_period_end}</strong>
                </div>
              )}
              <div className="d-flex justify-content-between mb-2">
                <span>Payment Method:</span>
                <strong>
                  {selectedPay.payment_method}
                  {selectedPay.bank_last4 ? ` (${selectedPay.bank_name || "Bank"} •••• ${selectedPay.bank_last4})` : ""}
                </strong>
              </div>
              <div className="d-flex justify-content-between mb-2">
                <span>Hours Worked:</span>
                <strong>{selectedPay.hours_worked}h @ ${Number(selectedPay.hourly_rate).toFixed(2)}/hr</strong>
              </div>
              <div className="d-flex justify-content-between mb-2"><span>Regular Pay:</span><strong>${Number(selectedPay.regular_pay).toFixed(2)}</strong></div>
              {Number(selectedPay.flat_amount || 0) > 0 && (
                <div className="d-flex justify-content-between mb-2"><span>Flat Amount:</span><strong>${Number(selectedPay.flat_amount).toFixed(2)}</strong></div>
              )}
              {Number(selectedPay.bonus || 0) > 0 && (
                <div className="d-flex justify-content-between mb-2"><span>Bonus:</span><strong>${Number(selectedPay.bonus).toFixed(2)}</strong></div>
              )}
              {Number(selectedPay.reimbursement || 0) > 0 && (
                <div className="d-flex justify-content-between mb-2"><span>Reimbursement:</span><strong>${Number(selectedPay.reimbursement).toFixed(2)}</strong></div>
              )}
              {(Number(selectedPay.tips || 0) + Number(selectedPay.cash_tips || 0)) > 0 && (
                <div className="d-flex justify-content-between mb-2">
                  <span>Tips:</span>
                  <strong>${(Number(selectedPay.tips || 0) + Number(selectedPay.cash_tips || 0)).toFixed(2)}</strong>
                </div>
              )}
              {selectedPay.memo && (
                <div className="p-2 bg-light rounded mb-2 small">
                  <strong>Note:</strong> {selectedPay.memo}
                </div>
              )}
              <hr />
              <div className="d-flex justify-content-between fs-5 fw-bold" style={{ color: BRAND }}>
                <span>Total Net Pay:</span>
                <span>${Number(selectedPay.net_pay).toFixed(2)}</span>
              </div>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={() => window.print()}>
            <Printer className="w-4 h-4 me-1 inline" /> Print
          </Button>
          <Button variant="secondary" onClick={() => setSelectedPay(null)}>Close</Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default GustoPayPage;
