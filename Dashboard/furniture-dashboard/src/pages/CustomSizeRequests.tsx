import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Search,
  Clock3,
  FileCheck2,
  SendHorizontal,
  CheckCircle2,
  XCircle,
  Inbox,
  ExternalLink,
  Eye,
  AlertCircle,
  X,
  MessageCircle,
  Box,
} from "lucide-react";
import {
  apiError,
  CUSTOM_REQUESTS_CHANGED,
  getCustomSizeRequests,
  getMediaUrl,
  reviewCustomSizeRequest,
  sendCustomSizeQuotation,
  type CustomSizeRequestRecord,
  } from "../services/api";

import StatCard from "../components/common/StatCard";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

type StatusKey = CustomSizeRequestRecord["status"];

const STATUS_CONFIG: Record<StatusKey, { badgeClass: string }> = {
  Pending: { badgeClass: "bg-yellow-50 text-yellow-700" },
  "Under Review": { badgeClass: "bg-blue-50 text-blue-700" },
  "Quotation Sent": { badgeClass: "bg-violet-50 text-violet-700" },
  Approved: { badgeClass: "bg-green-50 text-green-700" },
  Rejected: { badgeClass: "bg-red-50 text-red-700" },
};

const PRIMARY_BUTTON =
  "inline-flex h-9 items-center gap-2 bg-green-600 px-3 text-sm font-semibold text-white transition hover:bg-green-700";

const sizeLabel = (request: CustomSizeRequestRecord) =>
  `${Number(request.length_cm)} × ${Number(request.width_cm)} × ${Number(request.height_cm)} CM`;

// validity_date is a plain calendar day
const formatDay = (value: string) =>
  new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

const formatCurrency = (val: string | number | null | undefined) => {
  if (val == null || val === "") return "—";
  const num = Number(val);
  return Number.isFinite(num) ? `₹${num.toLocaleString("en-IN")}` : "—";
};

const formatDate = (dateString?: string | null) => {
  if (!dateString) return "—";
  try {
    return new Date(dateString).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return dateString;
  }
};

// Digits with at most two decimals; returns null when the typed value should be ignored.
const parseAmountInput = (value: string) => {
  const amount = value.replace(/[^\d.]/g, "");
  return /^(\d{0,10}|\d{1,10}\.\d{0,2})$/.test(amount) ? amount : null;
};

// What the customer pays at checkout.
const quotationTotal = (request: CustomSizeRequestRecord) =>
  Number(request.quotation_amount || 0) + Number(request.additional_charges || 0);

// A new quotation can follow once the last one can no longer be accepted.
const canRevise = (request: CustomSizeRequestRecord) =>
  request.status === "Rejected" || Boolean(request.quotation_expired);

const todayInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Opens WhatsApp with the message ready; staff press send themselves.
const whatsAppLink = (request: CustomSizeRequestRecord) => {
  const digits = (request.customer_phone || "").replace(/\D/g, "").replace(/^0+/, "");
  const phone = digits.length === 10 ? `91${digits}` : digits;
  if (phone.length < 11 || phone.length > 15) return null;
  const message = [
    `Hello ${request.customer_name},`,
    `Your quotation for ${request.product_name} (${sizeLabel(request)}) is ready.`,
    `Total: ${formatCurrency(quotationTotal(request))}`,
    ...(request.validity_date ? [`Valid until: ${formatDay(request.validity_date)}`] : []),
    `Request ID: ${request.request_id}`,
    "Please log in to our website and open \"My Custom Size Requests\" to accept or reject it.",
    "- Staging Spaces",
  ].join("\n");
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
};

export default function CustomSizeRequests() {
  const [requests, setRequests] = useState<CustomSizeRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Modal / drawer states
  const [openedRequest, setSelectedRequest] = useState<CustomSizeRequestRecord | null>(null);
  // Notifications link to one request with ?request=<id>
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedId = Number(searchParams.get("request"));
  const selectedRequest = openedRequest ?? requests.find((request) => Number(request.id) === linkedId) ?? null;
  const closeDetails = () => {
    setSelectedRequest(null);
    if (searchParams.has("request")) setSearchParams({}, { replace: true });
  };
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  // Review form
  const [reviewRemarks, setReviewRemarks] = useState("");

  // Quotation form
  const [quoteForm, setQuoteForm] = useState({
    quotation_amount: "",
    additional_charges: "",
    quotation_details: "",
    terms_and_conditions:
      "1. Standard production time is 7-10 business days upon confirmation.\n2. Dimensions and finishes are manufactured strictly to client specifications.\n3. Custom pieces are tailored specifically for you and are non-cancellable once in production.",
    validity_date: "",
    admin_remarks: "",
  });

  const loadRequests = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await getCustomSizeRequests();
      const rows = (response.data.data || []) as CustomSizeRequestRecord[];
      setRequests(rows);
      setError("");

      // Refresh selected request if it's currently open
      setSelectedRequest((current) => current && (rows.find((r) => r.id === current.id) ?? current));
    } catch (err) {
      setError(apiError(err, "Failed to load custom size requests."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const refreshRequests = useCallback(() => void loadRequests(true), [loadRequests]);
  useAutoRefresh(refreshRequests);

  useEffect(() => {
    const modalIsOpen = Boolean(selectedRequest || reviewModalOpen || quoteModalOpen);
    if (!modalIsOpen) return;

    const previousBodyOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
    };
  }, [selectedRequest, reviewModalOpen, quoteModalOpen]);

  // Summary counts
  const summary = useMemo(() => {
    const total = requests.length;
    const pending = requests.filter((r) => r.status === "Pending").length;
    const underReview = requests.filter((r) => r.status === "Under Review").length;
    const quotationSent = requests.filter((r) => r.status === "Quotation Sent").length;
    const approved = requests.filter((r) => r.status === "Approved").length;
    const rejected = requests.filter((r) => r.status === "Rejected").length;
    return { total, pending, underReview, quotationSent, approved, rejected };
  }, [requests]);

  // Filtered requests
  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      const matchesStatus = statusFilter === "All" || r.status === statusFilter;
      const matchesQuery =
        !q ||
        [r.request_id, r.customer_name, r.customer_email, r.customer_phone, r.product_name]
          .some((val) => String(val || "").toLowerCase().includes(q));
      return matchesStatus && matchesQuery;
    });
  }, [requests, search, statusFilter]);

  // Actions
  const handleOpenReview = (request: CustomSizeRequestRecord) => {
    setSelectedRequest(request);
    setReviewRemarks(request.admin_remarks || "");
    setActionError("");
    setReviewModalOpen(true);
  };

  const handleOpenQuote = (request: CustomSizeRequestRecord) => {
    setSelectedRequest(request);
    // Set 14 days default validity if not set
    const defaultValidity = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const previousValidity = request.validity_date?.slice(0, 10) ?? "";

    setQuoteForm({
      quotation_amount: request.quotation_amount ? String(request.quotation_amount) : "",
      additional_charges: request.additional_charges ? String(request.additional_charges) : "0",
      quotation_details:
        request.quotation_details ||
        `Custom manufacturing of ${request.product_name} (${sizeLabel(request)}) using premium grade materials and finishes.`,
      terms_and_conditions:
        request.terms_and_conditions ||
        "1. Standard production time is 7-10 business days upon confirmation.\n2. Dimensions and finishes are manufactured strictly to client specifications.\n3. Custom pieces are tailored specifically for you and are non-cancellable once in production.",
      validity_date: previousValidity >= todayInIndia() ? previousValidity : defaultValidity,
      admin_remarks: request.admin_remarks || "",
    });
    setActionError("");
    setQuoteModalOpen(true);
  };

  const handleSubmitReview = async () => {
    if (!selectedRequest) return;
    setActionBusy(true);
    setActionError("");
    try {
      const res = await reviewCustomSizeRequest(selectedRequest.id, {
        admin_remarks: reviewRemarks,
      });
      const updated = res.data.data as CustomSizeRequestRecord;
      setRequests((curr) => curr.map((item) => (item.id === updated.id ? updated : item)));
      setSelectedRequest(updated);
      setSuccess(`${updated.request_id} has been moved to Under Review.`);
      setReviewModalOpen(false);
      window.dispatchEvent(new Event(CUSTOM_REQUESTS_CHANGED));
    } catch (err) {
      setActionError(apiError(err, "Failed to update review status."));
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitQuotation = async () => {
    if (!selectedRequest) return;
    setActionBusy(true);
    setActionError("");

    const amount = Number(quoteForm.quotation_amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setActionError("Please enter a valid positive quotation amount.");
      setActionBusy(false);
      return;
    }

    if (!quoteForm.quotation_details.trim()) {
      setActionError("Please enter detailed quotation information.");
      setActionBusy(false);
      return;
    }

    try {
      const res = await sendCustomSizeQuotation(selectedRequest.id, {
        quotation_amount: amount,
        additional_charges: Number(quoteForm.additional_charges || 0),
        quotation_details: quoteForm.quotation_details,
        terms_and_conditions: quoteForm.terms_and_conditions,
        validity_date: quoteForm.validity_date || undefined,
        admin_remarks: quoteForm.admin_remarks,
      });
      const updated = res.data.data as CustomSizeRequestRecord;
      setRequests((curr) => curr.map((item) => (item.id === updated.id ? updated : item)));
      setSelectedRequest(updated);
      setSuccess(res.data.emailed
        ? `Quotation sent and emailed to ${updated.customer_email} (${updated.request_id}).`
        : `Quotation is ready on the website (${updated.request_id}), but no email was sent. Please let the customer know.`);
      setQuoteModalOpen(false);
      window.dispatchEvent(new Event(CUSTOM_REQUESTS_CHANGED));
    } catch (err) {
      setActionError(apiError(err, "Failed to send quotation."));
    } finally {
      setActionBusy(false);
    }
  };

  const summaryCards = [
    { title: "Total Requests", status: "All", value: summary.total, icon: Inbox, iconStyle: "text-emerald-600", valueStyle: "text-slate-900" },
    { title: "Pending", status: "Pending", value: summary.pending, icon: Clock3, iconStyle: "text-amber-500", valueStyle: "text-amber-600" },
    { title: "Under Review", status: "Under Review", value: summary.underReview, icon: FileCheck2, iconStyle: "text-blue-600", valueStyle: "text-slate-900" },
    { title: "Quotation Sent", status: "Quotation Sent", value: summary.quotationSent, icon: SendHorizontal, iconStyle: "text-violet-600", valueStyle: "text-slate-900" },
    { title: "Approved", status: "Approved", value: summary.approved, icon: CheckCircle2, iconStyle: "text-green-600", valueStyle: "text-green-600" },
    { title: "Rejected", status: "Rejected", value: summary.rejected, icon: XCircle, iconStyle: "text-red-500", valueStyle: "text-red-600" },
  ];

  return (
    <div className="min-h-screen bg-white">
      <div className="p-4 sm:p-5 lg:p-6 xl:p-8">
        <div className="mb-7">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-[28px]">Custom Size Requests</h1>
        </div>

        {error && (
          <div role="alert" className="mb-5 flex items-center gap-3 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
            <button type="button" aria-label="Dismiss message" onClick={() => setError("")} className="ml-auto text-red-500 hover:text-red-700">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {success && (
          <div role="status" className="mb-5 flex items-center gap-3 border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{success}</span>
            <button type="button" aria-label="Dismiss message" onClick={() => setSuccess("")} className="ml-auto text-green-600 hover:text-green-800">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {summaryCards.map(({ title, status, value, icon: Icon, iconStyle, valueStyle }) => (
            <StatCard
              key={status}
              active={statusFilter === status}
              onClick={() => { setStatusFilter(status); setSearch(""); }}
              className="min-w-0 border border-gray-200 bg-white p-4 sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="min-h-8 text-[11px] font-semibold uppercase leading-tight tracking-wide text-slate-500 sm:text-xs">{title}</p>
                  <h3 className={`mt-2 text-2xl font-bold sm:text-[28px] ${valueStyle}`}>{value}</h3>
                </div>
                <Icon className={`h-5 w-5 shrink-0 ${iconStyle}`} />
              </div>
            </StatCard>
          ))}
        </section>

        <section className="mt-6 flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by request ID, customer or product..."
              className="h-11 w-full rounded-none border border-gray-200 bg-white pl-10 pr-4 text-sm text-slate-700 outline-none placeholder:text-gray-400 focus:border-green-500"
            />
          </div>
          <select
            aria-label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-11 min-w-52 rounded-none border border-gray-200 bg-white px-4 text-sm text-slate-700 outline-none hover:bg-gray-50 focus:border-green-500"
          >
            <option value="All">All Statuses</option>
            {Object.keys(STATUS_CONFIG).map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </section>

        <section className="mt-6 overflow-hidden border border-gray-200 bg-white">
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left">
              <thead>
                <tr className="border-b border-gray-200 bg-white">
                  {["Request", "Customer", "Size (L × W × H)", "Status", "Quotation", "Date", "Actions"].map((heading) => (
                    <th key={heading} className="px-5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-slate-500">Loading custom size requests...</td></tr>
                ) : filteredRequests.length === 0 ? (
                  <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-slate-500">No custom size requests found.</td></tr>
                ) : filteredRequests.map((row) => (
                  <tr key={row.id} onClick={() => setSelectedRequest(row)} className="cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        {row.product_image ? (
                          <img src={getMediaUrl(row.product_image)} alt="" className="h-11 w-11 shrink-0 border border-gray-100 bg-white object-contain" />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center bg-gray-50 text-slate-400"><Box className="h-5 w-5" /></div>
                        )}
                        <div className="min-w-0">
                          <p className="max-w-[240px] truncate text-sm font-medium text-slate-800" title={row.product_name}>{row.product_name}</p>
                          <p className="whitespace-nowrap text-xs text-slate-500">{row.request_id}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm font-medium text-slate-800">{row.customer_name}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-sm text-slate-700">{sizeLabel(row)}</td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex whitespace-nowrap px-2.5 py-1 text-xs font-semibold ${(STATUS_CONFIG[row.status] || STATUS_CONFIG.Pending).badgeClass}`}>{row.status}</span>
                      {row.quotation_expired && <p className="mt-1 text-xs font-medium text-red-600">Quotation expired</p>}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-sm font-semibold text-slate-900">
                      {row.quotation_amount != null ? formatCurrency(quotationTotal(row)) : <span className="font-normal text-slate-400">Not quoted</span>}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-sm text-slate-500">{new Date(row.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</td>
                    <td className="px-5 py-4" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-2">
                        <button type="button" title="View request details" aria-label="View request details" onClick={() => setSelectedRequest(row)} className="flex h-8 w-8 items-center justify-center text-slate-500 hover:text-slate-800">
                          <Eye className="h-4 w-4" />
                        </button>
                        {row.status === "Pending" && (
                          <button type="button" onClick={() => handleOpenReview(row)} className="inline-flex h-8 items-center whitespace-nowrap bg-green-600 px-3 text-xs font-semibold text-white transition hover:bg-green-700">Review Request</button>
                        )}
                        {(row.status === "Under Review" || canRevise(row)) && (
                          <button type="button" onClick={() => handleOpenQuote(row)} className="inline-flex h-8 items-center whitespace-nowrap bg-green-600 px-3 text-xs font-semibold text-white transition hover:bg-green-700">
                            {canRevise(row) ? "Revise Quotation" : "Send Quotation"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Request details drawer */}
      {selectedRequest && (
        <div className="fixed inset-0 z-[100] flex justify-end">
          <button type="button" aria-label="Close request details" onClick={closeDetails} className="absolute inset-0 bg-slate-900/30" />
          <aside role="dialog" aria-modal="true" aria-labelledby="request-details-title" className="relative flex h-full w-full max-w-[620px] flex-col border-l border-gray-200 bg-white shadow-2xl">
            <header className="flex h-[68px] shrink-0 items-center justify-between border-b border-gray-200 px-5">
              <div>
                <h2 id="request-details-title" className="text-lg font-bold text-slate-900">Custom Size Request</h2>
                <p className="text-xs text-slate-500">{selectedRequest.request_id}</p>
              </div>
              <button type="button" onClick={closeDetails} aria-label="Close" className="p-2 text-slate-400 hover:text-slate-800"><X className="h-5 w-5" /></button>
            </header>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm text-slate-700">
              <section className="border border-gray-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-slate-400">Status</p>
                    <span className={`mt-2 inline-flex px-2.5 py-1 text-xs font-semibold ${(STATUS_CONFIG[selectedRequest.status] || STATUS_CONFIG.Pending).badgeClass}`}>{selectedRequest.status}</span>
                  </div>
                  {selectedRequest.status === "Pending" && (
                    <button type="button" onClick={() => handleOpenReview(selectedRequest)} className={PRIMARY_BUTTON}><FileCheck2 className="h-4 w-4" /> Review Request</button>
                  )}
                  {selectedRequest.status === "Quotation Sent" && !selectedRequest.quotation_expired && whatsAppLink(selectedRequest) && (
                    <a href={whatsAppLink(selectedRequest)!} target="_blank" rel="noreferrer" className={PRIMARY_BUTTON}><MessageCircle className="h-4 w-4" /> Tell Customer on WhatsApp</a>
                  )}
                  {(selectedRequest.status === "Under Review" || canRevise(selectedRequest)) && (
                    <button type="button" onClick={() => handleOpenQuote(selectedRequest)} className={PRIMARY_BUTTON}><SendHorizontal className="h-4 w-4" /> {canRevise(selectedRequest) ? "Revise Quotation" : "Send Quotation"}</button>
                  )}
                </div>
                <p className="mt-3 text-xs text-slate-500">Submitted: {formatDate(selectedRequest.created_at)}</p>
                {selectedRequest.quotation_expired && (
                  <p className="mt-2 text-red-600">This quotation has expired. Send a revised one so the customer can accept it.</p>
                )}
                {selectedRequest.status === "Approved" && (
                  <p className="mt-2 text-green-700">
                    Customer accepted the quotation on {formatDate(selectedRequest.customer_decided_at)}.
                    {selectedRequest.order_id && ` Converted to Order #${selectedRequest.order_id}.`}
                  </p>
                )}
                {selectedRequest.status === "Rejected" && (
                  <p className="mt-2 text-red-600">
                    Customer rejected the quotation on {formatDate(selectedRequest.customer_decided_at)}.
                    {selectedRequest.customer_rejection_reason && ` Reason: "${selectedRequest.customer_rejection_reason}"`}
                  </p>
                )}
              </section>

              <section className="border border-gray-200 p-4">
                <p className="text-[11px] font-semibold uppercase text-slate-400">Customer</p>
                <p className="mt-1 font-semibold text-slate-900">{selectedRequest.customer_name}</p>
                {selectedRequest.customer_phone && <p className="mt-1"><a href={`tel:${selectedRequest.customer_phone}`} className="hover:underline">{selectedRequest.customer_phone}</a></p>}
                <p className="break-all"><a href={`mailto:${selectedRequest.customer_email}`} className="hover:underline">{selectedRequest.customer_email}</a></p>
              </section>

              <section className="border border-gray-200 p-4">
                <p className="text-[11px] font-semibold uppercase text-slate-400">Product &amp; Size</p>
                <div className="mt-2 flex items-center gap-3">
                  {selectedRequest.product_image ? (
                    <img src={getMediaUrl(selectedRequest.product_image)} alt={selectedRequest.product_name} className="h-16 w-16 shrink-0 border border-gray-100 bg-white object-contain" />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center bg-gray-50 text-slate-400"><Box className="h-6 w-6" /></div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{selectedRequest.product_name}</p>
                    <p className="text-xs text-slate-500">Product ID: #{selectedRequest.product_id ?? "—"}</p>
                    <p className="mt-1">{sizeLabel(selectedRequest)} <span className="text-xs text-slate-500">(L × W × H)</span></p>
                  </div>
                </div>
                {selectedRequest.additional_requirements && (
                  <p className="mt-3 whitespace-pre-wrap border-t border-gray-100 pt-3"><strong>Additional requirements:</strong> {selectedRequest.additional_requirements}</p>
                )}
                {selectedRequest.reference_image && (
                  <a href={getMediaUrl(selectedRequest.reference_image)} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:underline">
                    <ExternalLink className="h-4 w-4" /> Reference Image / Drawing
                  </a>
                )}
              </section>

              <section className="border border-gray-200 p-4">
                <p className="text-[11px] font-semibold uppercase text-slate-400">Quotation</p>
                {selectedRequest.quotation_amount != null ? (
                  <>
                    <div className="mt-2 space-y-2">
                      <div className="flex justify-between gap-3"><span>Quotation amount</span><span className="font-medium">{formatCurrency(selectedRequest.quotation_amount)}</span></div>
                      <div className="flex justify-between gap-3"><span>Additional charges</span><span className="font-medium">{formatCurrency(selectedRequest.additional_charges || 0)}</span></div>
                      <div className="flex justify-between gap-3 border-t border-gray-100 pt-2 font-bold text-slate-900"><span>Total</span><span>{formatCurrency(quotationTotal(selectedRequest))}</span></div>
                    </div>
                    <p className="mt-3"><strong>Valid until:</strong> {selectedRequest.validity_date ? formatDay(selectedRequest.validity_date) : "No expiry"}</p>
                    <p className="mt-2"><strong>Sent on:</strong> {formatDate(selectedRequest.quotation_sent_at)}</p>
                    {selectedRequest.quotation_details && <p className="mt-2 whitespace-pre-wrap"><strong>Details:</strong> {selectedRequest.quotation_details}</p>}
                    {selectedRequest.terms_and_conditions && <p className="mt-2 whitespace-pre-wrap"><strong>Terms and conditions:</strong>{"\n"}{selectedRequest.terms_and_conditions}</p>}
                  </>
                ) : (
                  <p className="mt-2 text-slate-500">No quotation has been sent for this request yet.</p>
                )}
                {selectedRequest.admin_remarks && <p className="mt-3 whitespace-pre-wrap border-t border-gray-100 pt-3"><strong>Admin remarks:</strong> {selectedRequest.admin_remarks}</p>}
              </section>

              <section className="border border-gray-200 p-4">
                <p className="text-[11px] font-semibold uppercase text-slate-400">Status History</p>
                {!selectedRequest.status_history?.length ? (
                  <p className="mt-2 text-slate-500">No status changes recorded yet.</p>
                ) : (
                  <ol className="mt-2 divide-y divide-gray-100">
                    {selectedRequest.status_history.map((entry, index) => (
                      <li key={entry.id || index} className="py-3 first:pt-1 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`inline-flex px-2.5 py-1 text-xs font-semibold ${(STATUS_CONFIG[entry.to_status as StatusKey] || STATUS_CONFIG.Pending).badgeClass}`}>{entry.to_status}</span>
                          <span className="text-xs text-slate-500">{formatDate(entry.created_at)}</span>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-500">By {entry.action_by_name || entry.action_by_type}</p>
                        {entry.remarks && <p className="mt-0.5 whitespace-pre-wrap">{entry.remarks}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          </aside>
        </div>
      )}

      {/* Review Request Modal (Pending -> Under Review) */}
      {reviewModalOpen && selectedRequest && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/40 p-4">
          <div className="relative w-full max-w-lg bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                Review Custom Size Request
              </h3>
              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <p className="text-xs text-slate-500">
                Marking this request as <strong>Under Review</strong> signals that engineering/production is assessing design feasibility and material costs.
              </p>

              <div className="bg-gray-50 p-3 text-xs text-slate-700 space-y-1">
                <div><strong>Product:</strong> {selectedRequest.product_name}</div>
                <div><strong>Customer:</strong> {selectedRequest.customer_name} ({selectedRequest.customer_email})</div>
                <div><strong>Requested:</strong> {sizeLabel(selectedRequest)}</div>
              </div>

              {actionError && (
                <p className="bg-red-50 p-2.5 text-sm text-red-600">{actionError}</p>
              )}

              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Admin Remarks / Notes (Optional)
                </span>
                <textarea
                  rows={3}
                  value={reviewRemarks}
                  onChange={(e) => setReviewRemarks(e.target.value)}
                  placeholder="e.g. Dimensions checked with factory engineer; preparing quotation..."
                  className="mt-1 w-full border border-gray-200 p-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-300 focus:border-green-500"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewModalOpen(false)}
                  disabled={actionBusy}
                  className="border border-gray-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitReview()}
                  disabled={actionBusy}
                  className="inline-flex items-center gap-1.5 bg-green-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-green-700 disabled:opacity-50"
                >
                  {actionBusy ? "Saving..." : "Confirm: Mark Under Review"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Send Quotation Modal (Under Review, rejected or expired -> Quotation Sent) */}
      {quoteModalOpen && selectedRequest && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/40 p-4">
          <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <div>
                <span className="text-xs text-slate-500">
                  {selectedRequest.request_id}
                </span>
                <h3 className="text-lg font-bold text-slate-900">
                  {canRevise(selectedRequest) ? "Send Revised Quotation" : "Send Quotation to Customer"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuoteModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-4">
              <div className="bg-gray-50 p-3 text-sm text-slate-700">
                Customer <strong>{selectedRequest.customer_name}</strong> requested{" "}
                <strong>{sizeLabel(selectedRequest)}</strong> for {selectedRequest.product_name}.
              </div>

              {actionError && (
                <p className="bg-red-50 p-2.5 text-sm text-red-600">{actionError}</p>
              )}

              {/* Amount & Additional Charges */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Quotation Amount (₹) <span className="text-red-500">*</span>
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={quoteForm.quotation_amount}
                    onChange={(e) => {
                      const amount = parseAmountInput(e.target.value);
                      if (amount !== null) setQuoteForm({ ...quoteForm, quotation_amount: amount });
                    }}
                    placeholder="e.g. 18500"
                    className="mt-1 h-10 w-full border border-gray-200 px-3 text-sm text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-300 focus:border-green-500"
                    required
                  />
                </label>

                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Additional Charges (₹)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={quoteForm.additional_charges}
                    onChange={(e) => {
                      const amount = parseAmountInput(e.target.value);
                      if (amount !== null) setQuoteForm({ ...quoteForm, additional_charges: amount });
                    }}
                    placeholder="0"
                    className="mt-1 h-10 w-full border border-gray-200 px-3 text-sm text-slate-800 outline-none placeholder:text-slate-300 focus:border-green-500"
                  />
                </label>
              </div>

              <p className="flex items-center justify-between bg-gray-50 px-3 py-2 text-xs text-slate-600">
                Total the customer pays
                <strong className="text-sm text-slate-900">
                  {formatCurrency(Number(quoteForm.quotation_amount || 0) + Number(quoteForm.additional_charges || 0))}
                </strong>
              </p>

              {/* Validity Date */}
              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Quotation Validity Date
                </span>
                <input
                  type="date"
                  min={todayInIndia()}
                  value={quoteForm.validity_date}
                  onChange={(e) => setQuoteForm({ ...quoteForm, validity_date: e.target.value })}
                  className="mt-1 h-10 w-full border border-gray-200 px-3 text-sm text-slate-800 outline-none focus:border-green-500"
                />
              </label>

              {/* Quotation Details */}
              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Quotation Details & Scope <span className="text-red-500">*</span>
                </span>
                <textarea
                  rows={3}
                  value={quoteForm.quotation_details}
                  onChange={(e) =>
                    setQuoteForm({ ...quoteForm, quotation_details: e.target.value })
                  }
                  placeholder="Specify material grades, colors, included accessories..."
                  className="mt-1 w-full border border-gray-200 p-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-300 focus:border-green-500"
                  required
                />
              </label>

              {/* Terms and Conditions */}
              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Terms and Conditions
                </span>
                <textarea
                  rows={3}
                  value={quoteForm.terms_and_conditions}
                  onChange={(e) =>
                    setQuoteForm({ ...quoteForm, terms_and_conditions: e.target.value })
                  }
                  placeholder="Terms and conditions..."
                  className="mt-1 w-full border border-gray-200 p-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-300 focus:border-green-500"
                />
              </label>

              {/* Remarks */}
              <label className="block">
                <span className="text-sm font-medium text-slate-700">
                  Optional Admin Remarks
                </span>
                <input
                  type="text"
                  value={quoteForm.admin_remarks}
                  onChange={(e) => setQuoteForm({ ...quoteForm, admin_remarks: e.target.value })}
                  placeholder="Internal notes or quick notes to customer"
                  className="mt-1 h-10 w-full border border-gray-200 px-3 text-sm text-slate-800 outline-none placeholder:text-slate-300 focus:border-green-500"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                type="button"
                onClick={() => setQuoteModalOpen(false)}
                disabled={actionBusy}
                className="border border-gray-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitQuotation()}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 bg-green-600 px-5 py-2 text-sm font-semibold text-white shadow transition hover:bg-green-700 disabled:opacity-50"
              >
                <SendHorizontal className="h-4 w-4" />
                {actionBusy ? "Sending Quotation..." : "Send Quotation to Customer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
