// Shared frontend types.

/** JSON from the API. Responses are read field by field, so values are loosely typed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any
/** A record as returned by the API (product, order, buyer...). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Rec = Record<string, any>

export type AppKind = "site" | "portal" | "admin"

export interface User {
    id: number
    email: string
    name: string
    status: "pending" | "active" | "suspended" | "rejected"
    email_verified_at: string | null
    /** Sent by /auth/me: true once the email address is confirmed. */
    email_verified?: boolean
    role_id: number
    role: string
    role_name: string
    is_staff: boolean
    permissions: string[]
    buyer?: Rec | null
}

export type Tone = "" | "info" | "success" | "warning" | "danger" | "navy" | "error"
export interface StatusInfo {
    label: string
    tone: Tone
}
