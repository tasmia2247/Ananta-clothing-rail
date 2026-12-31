import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { Navigate, useLocation } from "react-router-dom"
import { api } from "./api.ts"
import { Loading } from "../components/ui.tsx"
import type { User } from "../types.ts"

export interface AuthValue {
    /** undefined while loading, null when signed out */
    user: User | null | undefined
    refresh: () => Promise<User | null>
    login: (email: string, password: string) => Promise<User | null>
    logout: () => Promise<void>
    can: (perm: string) => boolean
}
const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null | undefined>(undefined)
    const refresh = useCallback(async (): Promise<User | null> => {
        try {
            const { user } = await api.get<{ user: User | null }>("/auth/me")
            setUser(user)
            return user
        } catch {
            setUser(null)
            return null
        }
    }, [])
    useEffect(() => {
        refresh()
        // Re-check who is signed in when the API reports a changed session, or when the tab regains focus
        // (sessions are shared by every tab of the browser).
        const onChange = () => refresh()
        const onVisible = () => document.visibilityState === "visible" && refresh()
        window.addEventListener("ananta:session-changed", onChange)
        document.addEventListener("visibilitychange", onVisible)
        return () => {
            window.removeEventListener("ananta:session-changed", onChange)
            document.removeEventListener("visibilitychange", onVisible)
        }
    }, [refresh])
    const login = async (email: string, password: string) => {
        await api.post("/auth/login", { email, password })
        return refresh()
    }
    const logout = async () => {
        await api.post("/auth/logout")
        setUser(null)
    }
    const can = (perm: string) => !!user && (user.permissions?.includes("*") || user.permissions?.includes(perm))
    return <AuthContext.Provider value={{ user, refresh, login, logout, can }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
    const v = useContext(AuthContext)
    if (!v) throw new Error("useAuth must be used inside <AuthProvider>")
    return v
}

/** Route guard. kind: "buyer" | "staff". perm: optional permission (or list) for staff routes. */
export function RequireAuth({ kind, perm, children }: { kind: "buyer" | "staff"; perm?: string | string[]; children: ReactNode }) {
    const { user, can } = useAuth()
    const loc = useLocation()
    if (user === undefined) return <Loading />
    if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
    if (kind === "buyer" && user.role !== "buyer") return <Navigate to="/admin" replace />
    // Signed in as a buyer: ask for a staff sign-in instead of silently leaving the admin panel.
    if (kind === "staff" && !user.is_staff) return <Navigate to={`/login?staff=1&next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
    if (perm && !([] as string[]).concat(perm).some(can))
        return (
            <div className="empty">
                <h3>No access</h3>
                <p>Your role does not include permission for this page.</p>
            </div>
        )
    return <>{children}</>
}
