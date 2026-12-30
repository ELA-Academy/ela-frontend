import React, { useState, useEffect, useMemo } from "react";
import { Modal, Button, Form, Alert, Row, Col, InputGroup } from "react-bootstrap";
import {
  Calendar,
  Clock,
  CheckCircle2,
  FileText,
  User,
  Receipt,
  Plus,
  Trash2,
  Percent
} from "lucide-react";
import {
  updateSubscription,
  getPresetItems,
  getPresetDiscounts
} from "../../../services/billingService";
import { getSubsidies } from "../../../services/subsidyService";

const makeRowId = () => `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const EditPlanModal = ({ show, onHide, plan, onSuccess }) => {
  const [planName, setPlanName] = useState("");
  const [status, setStatus] = useState("Active");
  const [cycle, setCycle] = useState("Monthly");

  const [schedulePreset, setSchedulePreset] = useState("1st");
  const [dueDay, setDueDay] = useState(1);
  const [invoiceGenDay, setInvoiceGenDay] = useState(26);

  const [nextInvoiceDate, setNextInvoiceDate] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Editable recurring invoice charges / discounts
  const [items, setItems] = useState([]);
  const [presetItems, setPresetItems] = useState([]);
  const [presetDiscounts, setPresetDiscounts] = useState([]);
  const [subsidies, setSubsidies] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Load preset charge items, discounts, and subsidies when modal opens
  useEffect(() => {
    if (!show) return;
    let active = true;
    Promise.all([
      getPresetItems().catch(() => []),
      getPresetDiscounts().catch(() => []),
      getSubsidies().catch(() => [])
    ]).then(([pi, pd, subs]) => {
      if (!active) return;
      setPresetItems(Array.isArray(pi) ? pi : []);
      setPresetDiscounts(Array.isArray(pd) ? pd : []);
      setSubsidies(Array.isArray(subs) ? subs : []);
    });
    return () => {
      active = false;
    };
  }, [show]);

  // Sync plan state whenever plan or presets change on open
  useEffect(() => {
    if (!plan) return;
    setPlanName(plan.plan_name || "Monthly Tuition Fee");
    setStatus(plan.status || "Active");
    setCycle(plan.cycle || "Monthly");

    const dDay = plan.due_day != null ? Number(plan.due_day) : 1;
    const gDay = plan.invoice_generation_day != null ? Number(plan.invoice_generation_day) : 26;

    setDueDay(dDay);
    setInvoiceGenDay(gDay);

    if (dDay === 1 && (gDay === 26 || gDay === 27)) {
      setSchedulePreset("1st");
    } else if (dDay === 15 && gDay === 10) {
      setSchedulePreset("15th");
    } else {
      setSchedulePreset("custom");
    }

    setNextInvoiceDate(plan.next_invoice_date ? plan.next_invoice_date.split("T")[0] : "");
    setStartDate(plan.start_date ? plan.start_date.split("T")[0] : "");
    setEndDate(plan.end_date ? plan.end_date.split("T")[0] : "");

    const rawItems = Array.isArray(plan.items_json) ? plan.items_json : [];
    const mapped = rawItems.map((it) => {
      const rawAmt = Number(it.amount ?? it.value ?? 0);
      const desc = it.description || "";
      const isDiscount =
        it.type === "Discount" ||
        (rawAmt < 0 && !it.subsidy_id && it.type !== "Subsidy");
      const isSubsidy = it.type === "Subsidy" || Boolean(it.subsidy_id);

      let resolvedType = "New Item";
      if (isSubsidy) {
        resolvedType = "Subsidy";
      } else if (isDiscount) {
        resolvedType = "Discount";
      } else if (it.type === "Preset Item") {
        resolvedType = "Preset Item";
      }

      return {
        id: makeRowId(),
        type: resolvedType,
        description: desc,
        value: String(Math.abs(rawAmt)),
        unit: "$",
        subsidy_id: it.subsidy_id || null
      };
    });
    setItems(mapped);
    setError("");
  }, [plan]);

  // Upgrade matching charge rows to "Preset Item" automatically once presetItems load
  useEffect(() => {
    if (!presetItems.length) return;
    setItems((prev) =>
      prev.map((row) => {
        if (row.type !== "New Item") return row;
        const match = presetItems.find(
          (p) => (p.description || "").trim().toLowerCase() === (row.description || "").trim().toLowerCase()
        );
        if (match) {
          return { ...row, type: "Preset Item", description: match.description };
        }
        return row;
      })
    );
  }, [presetItems]);

  const handleSchedulePresetChange = (preset) => {
    setSchedulePreset(preset);
    if (preset === "1st") {
      setDueDay(1);
      setInvoiceGenDay(26);
    } else if (preset === "15th") {
      setDueDay(15);
      setInvoiceGenDay(10);
    }
  };

  // Compute live subtotal of positive charges (for % discounts)
  const chargesSubtotal = useMemo(() => {
    return items.reduce((sum, row) => {
      if (row.type === "Discount" || row.type === "Subsidy") return sum;
      return sum + (parseFloat(row.value) || 0);
    }, 0);
  }, [items]);

  // Compute normalized line items + live total
  const computedItems = useMemo(() => {
    return items.map((row) => {
      const numericVal = Math.abs(parseFloat(row.value) || 0);
      let amount = numericVal;
      if (row.type === "Discount") {
        amount =
          row.unit === "%"
            ? -Number(((numericVal / 100) * chargesSubtotal).toFixed(2))
            : -numericVal;
      } else if (row.type === "Subsidy") {
        amount = -numericVal;
      }
      return {
        ...row,
        computedAmount: Number(amount.toFixed(2))
      };
    });
  }, [items, chargesSubtotal]);

  const liveTotal = useMemo(
    () => computedItems.reduce((sum, r) => sum + r.computedAmount, 0),
    [computedItems]
  );

  const handleItemChange = (rowId, field, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        let next = { ...row, [field]: value };

        if (field === "type") {
          next = {
            ...next,
            type: value,
            unit: "$",
            subsidy_id: null
          };
          if (value === "Preset Item") {
            const match = presetItems.find(
              (p) => (p.description || "").trim().toLowerCase() === (row.description || "").trim().toLowerCase()
            );
            if (match) {
              next.description = match.description;
              next.value = String(match.amount);
            } else if (presetItems.length > 0 && !row.description) {
              next.description = presetItems[0].description;
              next.value = String(presetItems[0].amount);
            }
          } else if (value === "Discount" && !next.description) {
            next.description = presetDiscounts[0]?.description || "One Flat Rate Discount";
          } else if (value === "Subsidy" && !next.description && subsidies.length > 0) {
            next.description = subsidies[0].name;
            next.subsidy_id = subsidies[0].id;
          }
        }

        if (field === "description" && next.type === "Preset Item") {
          const preset = presetItems.find((p) => p.description === value);
          if (preset) {
            next.value = String(preset.amount);
          }
        }

        if (field === "description" && next.type === "Subsidy") {
          const subObj = subsidies.find((s) => s.name === value);
          next.subsidy_id = subObj ? subObj.id : null;
        }

        return next;
      })
    );
  };

  const handleAddCharge = (type = "Preset Item") => {
    if (type === "Preset Item" && presetItems.length > 0) {
      setItems((prev) => [
        ...prev,
        {
          id: makeRowId(),
          type: "Preset Item",
          description: "",
          value: "",
          unit: "$",
          subsidy_id: null
        }
      ]);
      return;
    }
    if (type === "Discount") {
      setItems((prev) => [
        ...prev,
        {
          id: makeRowId(),
          type: "Discount",
          description: presetDiscounts[0]?.description || "One Flat Rate Discount",
          value: "",
          unit: "$",
          subsidy_id: null
        }
      ]);
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        id: makeRowId(),
        type: "New Item",
        description: "",
        value: "",
        unit: "$",
        subsidy_id: null
      }
    ]);
  };

  const handleRemoveItem = (rowId) => {
    setItems((prev) => prev.filter((r) => r.id !== rowId));
  };

  // Calculate projected Next Due Date for preview
  const calculatedNextDue = useMemo(() => {
    if (!nextInvoiceDate) return "N/A";
    const [y, m, d] = nextInvoiceDate.split("-").map(Number);
    if (!y || !m || !d) return "N/A";

    const targetDueDay = schedulePreset === "1st" ? 1 : schedulePreset === "15th" ? 15 : Number(dueDay || 1);

    let dueYear = y;
    let dueMonth = m;
    if (d > targetDueDay) {
      dueMonth = m + 1;
      if (dueMonth > 12) {
        dueMonth = 1;
        dueYear += 1;
      }
    }
    const dueObj = new Date(dueYear, dueMonth - 1, targetDueDay);
    return dueObj.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }, [nextInvoiceDate, schedulePreset, dueDay]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!plan) return;

    const validItems = computedItems
      .filter((r) => (r.description || "").trim() || r.computedAmount !== 0)
      .map((r) => {
        const out = {
          description: (r.description || "").trim() || (r.type === "Discount" ? "One Flat Rate Discount" : "Tuition Item"),
          amount: r.computedAmount,
          type: r.type
        };
        if (r.subsidy_id) out.subsidy_id = r.subsidy_id;
        return out;
      });

    if (validItems.length === 0) {
      setError("Please keep at least one charge item on this recurring plan.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      const payload = {
        plan_name: planName,
        status: status,
        cycle: cycle,
        schedule_preset: schedulePreset,
        due_day: schedulePreset === "1st" ? 1 : schedulePreset === "15th" ? 15 : Number(dueDay),
        invoice_generation_day:
          schedulePreset === "1st" ? 26 : schedulePreset === "15th" ? 10 : Number(invoiceGenDay),
        next_invoice_date: nextInvoiceDate || null,
        start_date: startDate || null,
        end_date: endDate || null,
        items_json: validItems
      };

      await updateSubscription(plan.id, payload);
      if (onSuccess) onSuccess();
      onHide();
    } catch (err) {
      console.error(err);
      setError(err?.response?.data?.error || "Failed to update recurring plan.");
    } finally {
      setLoading(false);
    }
  };

  if (!plan) return null;

  return (
    <Modal show={show} onHide={onHide} centered size="lg" backdrop="static" scrollable>
      <Modal.Header closeButton className="border-bottom pb-3">
        <Modal.Title className="d-flex align-items-center gap-2 fw-bold text-slate-800" style={{ fontSize: "1.15rem" }}>
          <FileText className="text-primary" size={20} />
          <span>Edit Recurring Tuition Plan</span>
        </Modal.Title>
      </Modal.Header>

      <Form onSubmit={handleSubmit}>
        <Modal.Body className="p-4" style={{ maxHeight: "75vh", overflowY: "auto" }}>
          {error && <Alert variant="danger">{error}</Alert>}

          {/* Student Banner with Live Updated Total */}
          <div className="p-3 mb-4 rounded-3 d-flex align-items-center justify-content-between bg-light border">
            <div className="d-flex align-items-center gap-3">
              <div
                className="d-flex align-items-center justify-content-center bg-primary text-white fw-bold rounded-circle"
                style={{ width: "42px", height: "42px", fontSize: "14px" }}
              >
                <User size={20} />
              </div>
              <div>
                <h6 className="mb-0 fw-bold text-slate-800">{plan.student_name}</h6>
                <span className="small text-muted">{plan.grade_level || "Student"} • Plan ID #{plan.id}</span>
              </div>
            </div>

            <div className="text-end">
              <span className="small text-muted d-block">{cycle} Total</span>
              <span className="fw-bold text-slate-900 fs-5">
                ${liveTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <Row className="g-3 mb-3">
            <Col md={6}>
              <Form.Label className="small fw-semibold text-slate-700">Plan Name</Form.Label>
              <Form.Control
                type="text"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                required
              />
            </Col>

            <Col md={3}>
              <Form.Label className="small fw-semibold text-slate-700">Billing Cycle</Form.Label>
              <Form.Select value={cycle} onChange={(e) => setCycle(e.target.value)}>
                <option value="Monthly">Monthly</option>
                <option value="Weekly">Weekly</option>
                <option value="Bi-Weekly">Bi-Weekly</option>
                <option value="Quarterly">Quarterly</option>
              </Form.Select>
            </Col>

            <Col md={3}>
              <Form.Label className="small fw-semibold text-slate-700">Plan Status</Form.Label>
              <Form.Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="Active">Active</option>
                <option value="Paused">Paused</option>
                <option value="Cancelled">Cancelled</option>
              </Form.Select>
            </Col>
          </Row>

          <hr className="my-3 text-slate-200" />

          {/* Recurring Invoice Charges & Discounts Editor */}
          <div className="mb-3">
            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
              <label className="fw-bold text-slate-800 d-flex align-items-center gap-1.5 mb-0" style={{ fontSize: "0.92rem" }}>
                <Receipt size={16} className="text-primary" />
                <span>Recurring Invoice Charges &amp; Discounts</span>
              </label>
              <div className="d-flex gap-2">
                <Button
                  type="button"
                  variant="outline-primary"
                  size="sm"
                  onClick={() => handleAddCharge(presetItems.length > 0 ? "Preset Item" : "New Item")}
                  className="d-inline-flex align-items-center gap-1"
                  style={{ fontSize: "0.78rem", fontWeight: 600 }}
                >
                  <Plus size={13} /> Add Charge / Fee
                </Button>
                <Button
                  type="button"
                  variant="outline-secondary"
                  size="sm"
                  onClick={() => handleAddCharge("Discount")}
                  className="d-inline-flex align-items-center gap-1"
                  style={{ fontSize: "0.78rem", fontWeight: 600 }}
                >
                  <Percent size={12} /> Add Discount
                </Button>
              </div>
            </div>

            <div className="border rounded-3 p-2.5 bg-light">
              {computedItems.length === 0 ? (
                <div className="text-center text-muted small py-3">
                  No charges on this recurring plan yet. Click &quot;Add Charge / Fee&quot; above.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {computedItems.map((row) => {
                    const isDiscountOrSub = row.type === "Discount" || row.type === "Subsidy";
                    const hasMatchingPreset = presetItems.some((p) => p.description === row.description);
                    const hasMatchingDiscount = presetDiscounts.some((d) => d.description === row.description);

                    return (
                      <div
                        key={row.id}
                        className="bg-white border rounded-2 p-2"
                        style={{ borderColor: "#e2e8f0" }}
                      >
                        <Row className="g-2 align-items-center">
                          <Col md={3}>
                            <Form.Select
                              size="sm"
                              value={row.type}
                              onChange={(e) => handleItemChange(row.id, "type", e.target.value)}
                              style={{ fontSize: "0.8rem" }}
                            >
                              <option value="Preset Item">Preset Charge</option>
                              <option value="New Item">Custom Charge</option>
                              <option value="Discount">Discount</option>
                              <option value="Subsidy">Subsidy</option>
                            </Form.Select>
                          </Col>

                          <Col md={5}>
                            {row.type === "Preset Item" ? (
                              <Form.Select
                                size="sm"
                                value={row.description}
                                onChange={(e) => handleItemChange(row.id, "description", e.target.value)}
                                style={{ fontSize: "0.8rem" }}
                              >
                                <option value="">Select preset charge / fee...</option>
                                {!hasMatchingPreset && row.description && (
                                  <option value={row.description}>{row.description}</option>
                                )}
                                {presetItems.map((p) => (
                                  <option key={p.id} value={p.description}>
                                    {p.description} (${Number(p.amount || 0).toFixed(2)})
                                  </option>
                                ))}
                              </Form.Select>
                            ) : row.type === "Discount" ? (
                              <Form.Select
                                size="sm"
                                value={hasMatchingDiscount ? row.description : "__custom__"}
                                onChange={(e) => {
                                  if (e.target.value === "__custom__") {
                                    handleItemChange(row.id, "description", "One Flat Rate Discount");
                                  } else {
                                    handleItemChange(row.id, "description", e.target.value);
                                  }
                                }}
                                style={{ fontSize: "0.8rem" }}
                              >
                                {presetDiscounts.map((d) => (
                                  <option key={d.id} value={d.description}>
                                    {d.description}
                                  </option>
                                ))}
                                <option value="__custom__">
                                  {!hasMatchingDiscount && row.description ? row.description : "One Flat Rate Discount"}
                                </option>
                              </Form.Select>
                            ) : row.type === "Subsidy" ? (
                              <Form.Select
                                size="sm"
                                value={row.description}
                                onChange={(e) => handleItemChange(row.id, "description", e.target.value)}
                                style={{ fontSize: "0.8rem" }}
                              >
                                <option value="">Select subsidy...</option>
                                {subsidies.map((s) => (
                                  <option key={s.id} value={s.name}>
                                    {s.name}
                                  </option>
                                ))}
                              </Form.Select>
                            ) : (
                              <Form.Control
                                size="sm"
                                type="text"
                                placeholder="Charge description (e.g. Transaction Fee - Card)"
                                value={row.description}
                                onChange={(e) => handleItemChange(row.id, "description", e.target.value)}
                                style={{ fontSize: "0.8rem" }}
                              />
                            )}
                          </Col>

                          <Col md={3}>
                            <InputGroup size="sm">
                              {row.type === "Discount" ? (
                                <Form.Select
                                  size="sm"
                                  value={row.unit}
                                  onChange={(e) => handleItemChange(row.id, "unit", e.target.value)}
                                  style={{ maxWidth: "52px", fontSize: "0.78rem", padding: "0.25rem 0.35rem" }}
                                >
                                  <option value="$">$</option>
                                  <option value="%">%</option>
                                </Form.Select>
                              ) : (
                                <InputGroup.Text style={{ fontSize: "0.78rem", padding: "0.25rem 0.45rem" }}>
                                  {isDiscountOrSub ? "-$" : "$"}
                                </InputGroup.Text>
                              )}
                              <Form.Control
                                size="sm"
                                type="number"
                                step="0.01"
                                min="0"
                                placeholder="0.00"
                                value={row.value}
                                onChange={(e) => handleItemChange(row.id, "value", e.target.value)}
                                style={{ fontSize: "0.8rem" }}
                              />
                            </InputGroup>
                          </Col>

                          <Col md={1} className="d-flex align-items-center justify-content-end gap-1">
                            <Button
                              type="button"
                              variant="link"
                              className="text-danger p-1"
                              onClick={() => handleRemoveItem(row.id)}
                              title="Remove line item"
                            >
                              <Trash2 size={15} />
                            </Button>
                          </Col>
                        </Row>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="d-flex justify-content-between align-items-center mt-2 pt-2 border-top px-1">
                <span className="small text-muted">
                  Changes apply to the next generated invoice and future recurring invoices.
                </span>
                <span className="fw-bold text-slate-900" style={{ fontSize: "0.92rem" }}>
                  Total: ${liveTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>

          <hr className="my-3 text-slate-200" />

          {/* Schedule Rules */}
          <div className="mb-3">
            <label className="fw-bold text-slate-800 d-flex align-items-center gap-1.5 mb-2" style={{ fontSize: "0.92rem" }}>
              <Clock size={16} className="text-primary" />
              <span>Billing Due Date Schedule</span>
            </label>

            <Row className="g-2.5 mb-2">
              <Col md={6}>
                <div
                  onClick={() => handleSchedulePresetChange("1st")}
                  className={`p-3 rounded-3 cursor-pointer border transition-all ${
                    schedulePreset === "1st" ? "border-primary bg-primary bg-opacity-10 shadow-sm" : "bg-white"
                  }`}
                  style={{ borderWidth: schedulePreset === "1st" ? "2px" : "1px" }}
                >
                  <div className="d-flex align-items-center justify-content-between mb-1">
                    <span className="fw-bold text-slate-800">1st of the Month Due</span>
                    {schedulePreset === "1st" && <CheckCircle2 size={16} className="text-primary" />}
                  </div>
                  <div className="small text-slate-600">
                    Invoice generates <strong>5 days prior</strong> on the <strong>26th</strong>.
                  </div>
                </div>
              </Col>

              <Col md={6}>
                <div
                  onClick={() => handleSchedulePresetChange("15th")}
                  className={`p-3 rounded-3 cursor-pointer border transition-all ${
                    schedulePreset === "15th" ? "border-primary bg-primary bg-opacity-10 shadow-sm" : "bg-white"
                  }`}
                  style={{ borderWidth: schedulePreset === "15th" ? "2px" : "1px" }}
                >
                  <div className="d-flex align-items-center justify-content-between mb-1">
                    <span className="fw-bold text-slate-800">15th of the Month Due</span>
                    {schedulePreset === "15th" && <CheckCircle2 size={16} className="text-primary" />}
                  </div>
                  <div className="small text-slate-600">
                    Invoice generates <strong>5 days prior</strong> on the <strong>10th</strong>.
                  </div>
                </div>
              </Col>
            </Row>

            <div className="d-flex align-items-center gap-2 mt-2">
              <Form.Check
                type="checkbox"
                id="single-custom-schedule"
                label="Custom day schedule"
                checked={schedulePreset === "custom"}
                onChange={(e) => setSchedulePreset(e.target.checked ? "custom" : "1st")}
                className="small text-slate-700"
              />
            </div>

            {schedulePreset === "custom" && (
              <Row className="g-3 mt-1 p-3 bg-light rounded-3 border">
                <Col md={6}>
                  <Form.Label className="small fw-semibold text-slate-700">Invoice Gen Day</Form.Label>
                  <Form.Control
                    type="number"
                    min="1"
                    max="31"
                    value={invoiceGenDay}
                    onChange={(e) => setInvoiceGenDay(e.target.value)}
                    size="sm"
                  />
                </Col>
                <Col md={6}>
                  <Form.Label className="small fw-semibold text-slate-700">Due Day</Form.Label>
                  <Form.Control
                    type="number"
                    min="1"
                    max="31"
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                    size="sm"
                  />
                </Col>
              </Row>
            )}
          </div>

          <hr className="my-3 text-slate-200" />

          {/* Next Invoice & Due Date */}
          <div className="mb-3">
            <label className="fw-bold text-slate-800 d-flex align-items-center gap-1.5 mb-2" style={{ fontSize: "0.92rem" }}>
              <Calendar size={16} className="text-primary" />
              <span>Next Invoice &amp; Due Dates</span>
            </label>

            <Row className="g-3 align-items-center">
              <Col md={6}>
                <Form.Label className="small fw-semibold text-slate-700">Next Invoice Date</Form.Label>
                <Form.Control
                  type="date"
                  value={nextInvoiceDate}
                  onChange={(e) => setNextInvoiceDate(e.target.value)}
                  required
                />
              </Col>
              <Col md={6}>
                <div className="p-2.5 bg-light rounded-2 border">
                  <span className="small text-muted text-uppercase fw-bold d-block" style={{ fontSize: "10.5px" }}>
                    Projected Next Due Date
                  </span>
                  <span className="fw-bold text-success fs-6">{calculatedNextDue}</span>
                </div>
              </Col>
            </Row>
          </div>

          <hr className="my-3 text-slate-200" />

          {/* Plan Period */}
          <div className="mb-2">
            <label className="fw-bold text-slate-800 mb-2" style={{ fontSize: "0.92rem" }}>
              Contract Plan Period
            </label>
            <Row className="g-3">
              <Col md={6}>
                <Form.Label className="small fw-semibold text-slate-700">Contract Start Date</Form.Label>
                <Form.Control
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </Col>
              <Col md={6}>
                <Form.Label className="small fw-semibold text-slate-700">Contract End Date</Form.Label>
                <Form.Control
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  placeholder="Ongoing (no end date)"
                />
                <Form.Text className="text-muted small">Clear date for ongoing plan.</Form.Text>
              </Col>
            </Row>
          </div>
        </Modal.Body>

        <Modal.Footer className="border-top bg-light px-4 py-3">
          <Button variant="outline-secondary" onClick={onHide} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={loading} className="d-flex align-items-center gap-1.5 px-3">
            {loading ? (
              <span>Saving...</span>
            ) : (
              <>
                <CheckCircle2 size={16} />
                <span>Save Changes</span>
              </>
            )}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
};

export default EditPlanModal;
