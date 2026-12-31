import { useEffect, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { api } from "../../lib/api.ts"
import { Alert, Loading } from "../../components/ui.tsx"
import "../public.css"

export default function VerifyEmail() {
    const [params] = useSearchParams()
    const token = params.get("token")
    const [state, setState] = useState<{ loading?: boolean; ok?: boolean; status?: string; error?: string }>({ loading: !!token })
    const once = useRef(false)
    useEffect(() => {
        if (!token || once.current) return
        once.current = true
        api.post("/auth/verify-email", { token }).then(
            (r) => setState({ ok: true, status: r.status }),
            (e) => setState({ error: e.message })
        )
    }, [token])
    return (
        <div className="auth-wrap">
            <div className="auth-card stack">
                <h1>Email verification</h1>
                {!token && <Alert tone="error">This page needs the link from your verification email.</Alert>}
                {state.loading && <Loading />}
                {state.error && <Alert tone="error">{state.error}</Alert>}
                {state.ok && (
                    <Alert tone="success">
                        Your email address is verified.{" "}
                        {state.status === "active" ? "You can sign in now." : "Your account is now waiting for approval by our team. We will email you when it is approved."}
                    </Alert>
                )}
                <Link to="/login" className="btn btn-secondary">Go to sign in</Link>
            </div>
        </div>
    )
}
