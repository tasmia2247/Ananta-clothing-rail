import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { api, type ApiError } from "../../lib/api.ts"
import { Alert, Field } from "../../components/ui.tsx"
import "../public.css"

export default function ForgotPassword() {
    const [email, setEmail] = useState("")
    const [msg, setMsg] = useState<string | null>(null)
    const [err, setErr] = useState<ApiError | null>(null)
    const [busy, setBusy] = useState(false)
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setBusy(true)
        setErr(null)
        try {
            setMsg((await api.post("/auth/forgot-password", { email })).message)
        } catch (e2) {
            setErr(e2 as ApiError)
        } finally {
            setBusy(false)
        }
    }
    return (
        <div className="auth-wrap">
            <form className="auth-card stack" style={{ "--gap": "16px" }} onSubmit={submit}>
                <div>
                    <h1>Reset your password</h1>
                    <p className="muted mt-1">We will email you a link to set a new password.</p>
                </div>
                {msg && <Alert tone="success">{msg}</Alert>}
                {err && <Alert tone="error">{err.message}</Alert>}
                <Field label="Email">
                    <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
                </Field>
                <button className="btn btn-lg" disabled={busy}>Send reset link</button>
                <Link to="/login" className="link small">Back to sign in</Link>
            </form>
        </div>
    )
}
