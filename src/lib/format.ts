import type { Rec, StatusInfo } from "../types.ts"

export const fmtNum = (n: number | string | null | undefined): string => (n == null ? "—" : Number(n).toLocaleString("en-US"))

/** Dates from the API are UTC "YYYY-MM-DD HH:MM:SS" or ISO strings. */
export function toDate(s: string | null | undefined): Date | null {
    if (!s) return null
    return new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z")
}
export function fmtDate(s: string | null | undefined, withTime = false): string {
    const d = toDate(s)
    if (!d || isNaN(d.getTime())) return "—"
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) })
}
export function timeAgo(s: string | null | undefined): string {
    const d = toDate(s)
    if (!d) return ""
    const sec = Math.round((Date.now() - d.getTime()) / 1000)
    if (sec < 60) return "just now"
    const min = Math.round(sec / 60)
    if (min < 60) return `${min} min ago`
    const h = Math.round(min / 60)
    if (h < 24) return `${h} h ago`
    const days = Math.round(h / 24)
    if (days < 30) return `${days} d ago`
    return fmtDate(s)
}

export const ORDER_STATUS: Record<string, StatusInfo> = {
    draft: { label: "Draft", tone: "" },
    submitted: { label: "Submitted", tone: "info" },
    under_review: { label: "Under Review", tone: "info" },
    approved: { label: "Approved", tone: "success" },
    rejected: { label: "Rejected", tone: "danger" },
    modification_required: { label: "Modification Required", tone: "warning" },
    confirmed: { label: "Confirmed", tone: "success" },
    in_production: { label: "In Production", tone: "navy" },
    completed: { label: "Completed", tone: "success" },
    cancelled: { label: "Cancelled", tone: "" },
}
export const PRODUCT_STATUS: Record<string, StatusInfo> = {
    available: { label: "Available", tone: "success" },
    new_development: { label: "New Development", tone: "info" },
    sampling: { label: "Sampling", tone: "warning" },
    discontinued: { label: "Discontinued", tone: "" },
}
export const ACCOUNT_STATUS: Record<string, StatusInfo> = {
    pending: { label: "Pending", tone: "warning" },
    active: { label: "Active", tone: "success" },
    suspended: { label: "Suspended", tone: "danger" },
    rejected: { label: "Rejected", tone: "" },
}
export const GENDER_LABEL: Record<string, string> = { men: "Men's", women: "Women's", kids: "Kids", unisex: "Unisex" }
export const VIEW_LABEL: Record<string, string> = { front: "Front", back: "Back", side: "Side", detail: "Detail", fabric: "Fabric close-up", other: "Other" }
export const fabricWeight = (f: Rec | null | undefined): string => (f?.weight_value ? `${f.weight_value} ${f.weight_unit === "oz" ? "oz" : "GSM"}` : "")
