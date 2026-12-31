import { useState, type FormEvent } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { useAuth } from "../../lib/auth.tsx"
import { api, type ApiError } from "../../lib/api.ts"
import { Alert, Field } from "../../components/ui.tsx"
import { APP, AppLink } from "../../lib/apps.tsx"
import "../public.css"

export default function Login() {
    const { login, user } = useAuth()
    const nav = useNavigate()
    const [params] = useSearchParams()
    const [form, setForm] = useState({ email: "", password: "" })
    const [err, setErr] = useState<ApiError | null>(null)
    const [info, setInfo] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setBusy(true)
        setErr(null)
        setInfo(null)
        try {
            const user = await login(form.email, form.password)
            const next = params.get("next")
            const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null
            if (user?.is_staff) nav(safeNext?.startsWith("/admin") ? safeNext : "/admin", { replace: true })
            else nav(safeNext?.startsWith("/portal") ? safeNext : "/portal", { replace: true })
        } catch (e2) {
            setErr(e2 as ApiError)
        } finally {
            setBusy(false)
        }
    }
    const resend = async () => {
        const r = await api.post("/auth/resend-verification", { email: form.email })
        setInfo(r.message)
        setErr(null)
    }
    return (
        <div className="auth-wrap">
            <form className="auth-card stack" style={{ "--gap": "16px" }} onSubmit={submit}>
                <div>
                    <div className="eyebrow mb-2">{APP === "admin" ? "Admin panel" : "Buyer portal"}</div>
                    <h1>{APP === "admin" ? "Staff sign in" : "Sign in"}</h1>
                    <p className="muted mt-1">
                        {APP === "admin" ? "Ananta staff accounts only." : APP === "portal" ? "Approved buyer accounts." : "Approved buyers and Ananta staff."}
                    </p>
                </div>
                {err && (
                    <Alert tone={err.details?.code === "pending" ? "warning" : "error"}>
                        {err.message}
                        {err.details?.code === "unverified" && (
                            <>
                                {" "}
                                <button type="button" className="link" onClick={resend}>Resend verification email</button>
                            </>
                        )}
                    </Alert>
                )}
                {info && <Alert tone="success">{info}</Alert>}
                {params.get("staff") && user && !user.is_staff && (
                    <Alert tone="warning">
                        You are signed in as a buyer ({user.email}). The admin panel needs a staff account: sign in with one below, or{" "}
                        <AppLink className="link" to="/portal">go back to the buyer portal</AppLink>.
                    </Alert>
                )}
                <Field label="Email">
                    <input className="input" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </Field>
                <Field label="Password">
                    <input className="input" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </Field>
                <div className="row between">
                    <Link to="/forgot-password" className="link small">Forgot password?</Link>
                </div>
                <button className="btn btn-lg btn-block" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
                {APP === "admin" ? (
                    <p className="small muted center">
                        Buyer? <AppLink className="link" to="/login" app="portal">Sign in to the buyer portal</AppLink>
                    </p>
                ) : (
                    <p className="small muted center">
                        New buyer? <AppLink className="link" to="/register">Request an account</AppLink>
                    </p>
                )}
            </form>
        </div>
    )
}
