import { useState, type FormEvent } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { api, type ApiError } from "../../lib/api.ts"
import { Alert, Field } from "../../components/ui.tsx"
import "../public.css"

export default function ResetPassword() {
    const [params] = useSearchParams()
    const token = params.get("token") || ""
    const [pw, setPw] = useState("")
    const [pw2, setPw2] = useState("")
    const [msg, setMsg] = useState<string | null>(null)
    const [err, setErr] = useState<Pick<ApiError, "message"> | null>(null)
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setErr(null)
        if (pw !== pw2) return setErr({ message: "Passwords do not match." })
        try {
            setMsg((await api.post("/auth/reset-password", { token, password: pw })).message)
        } catch (e2) {
            setErr(e2 as ApiError)
        }
    }
    return (
        <div className="auth-wrap">
            <form className="auth-card stack" style={{ "--gap": "16px" }} onSubmit={submit}>
                <h1>Choose a new password</h1>
                {!token && <Alert tone="error">This page needs the link from your reset email.</Alert>}
                {err && <Alert tone="error">{err.message}</Alert>}
                {msg ? (
                    <>
                        <Alert tone="success">{msg}</Alert>
                        <Link to="/login" className="btn">Sign in</Link>
                    </>
                ) : (
                    <>
                        <Field label="New password" hint="At least 8 characters with letters and numbers.">
                            <input className="input" type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
                        </Field>
                        <Field label="Confirm new password">
                            <input className="input" type="password" required value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
                        </Field>
                        <button className="btn btn-lg" disabled={!token}>Update password</button>
                    </>
                )}
            </form>
        </div>
    )
}
