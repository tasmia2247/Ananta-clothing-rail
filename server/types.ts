// Shared server types.

/** A database row. Columns are read dynamically, so values are loosely typed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>
/** A value that can be bound to a "?" placeholder. */
export type SqlValue = string | number | bigint | boolean | null | undefined | Buffer | Date

export type AppKind = "site" | "portal" | "admin"

/** The signed-in user loaded from the session cookie (req.user). */
export interface SessionUser {
    id: number
    email: string
    name: string
    status: "pending" | "active" | "suspended" | "rejected"
    email_verified_at: string | null
    role_id: number
    role: string
    role_name: string
    is_staff: boolean
    expires_at: string
    permissions: string[]
    buyer?: Row | null
}

declare global {
    namespace Express {
        interface Request {
            /** Set by the production listener for each app port. */
            appKind?: AppKind
            /** The app the request came through, or null for direct API calls. */
            app_kind: AppKind | null
            sessionCookie: string
            sessionToken?: string
            cookies: Record<string, string>
            user: SessionUser | null
        }
    }
}
