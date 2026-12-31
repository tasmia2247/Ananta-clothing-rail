import { useState, type ChangeEvent, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { api, type ApiError } from "../../lib/api.ts"
import { Alert, Field } from "../../components/ui.tsx"
import "../public.css"

const EMPTY = { company_name: "", contact_name: "", designation: "", email: "", phone: "", country: "", city: "", address: "", website: "", password: "", confirm: "" }

export default function Register() {
    const [f, setF] = useState(EMPTY)
    const [err, setErr] = useState<Pick<ApiError, "message" | "details"> | null>(null)
    const [done, setDone] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const set = (k: keyof typeof EMPTY) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setErr(null)
        if (f.password !== f.confirm) return setErr({ message: "Passwords do not match." })
        setBusy(true)
        try {
            const { confirm, ...body } = f
            const r = await api.post("/auth/register", body)
            setDone(r.message)
        } catch (e2) {
            setErr(e2 as ApiError)
        } finally {
            setBusy(false)
        }
    }
    if (done)
        return (
            <div className="auth-wrap">
                <div className="auth-card stack">
                    <h1>Registration received</h1>
                    <Alert tone="success">{done}</Alert>
                    <ol className="small muted" style={{ paddingLeft: 18, margin: 0 }}>
                        <li>Open the verification link we emailed to {f.email}.</li>
                        <li>Our team reviews your company details.</li>
                        <li>You get an email when your account is approved, then you can sign in.</li>
                    </ol>
                    <Link to="/login" className="btn btn-secondary">Back to sign in</Link>
                </div>
            </div>
        )
    const missing = new Set<string>(err?.details?.fields || [])
    return (
        <div className="auth-wrap">
            <form className="auth-card wide stack" style={{ "--gap": "16px" }} onSubmit={submit}>
                <div>
                    <div className="eyebrow mb-2">Buyer registration</div>
                    <h1>Request buyer access</h1>
                    <p className="muted mt-1">Accounts are reviewed by Ananta before you can see the full catalogue and order.</p>
                </div>
                {err && <Alert tone="error">{err.message}</Alert>}
                <div className="grid grid-2" style={{ "--gap": "14px" }}>
                    <Field label="Company name" required error={missing.has("company_name") && "Required"}>
                        <input className="input" required value={f.company_name} onChange={set("company_name")} autoComplete="organization" />
                    </Field>
                    <Field label="Website">
                        <input className="input" value={f.website} onChange={set("website")} placeholder="https://" autoComplete="url" />
                    </Field>
                    <Field label="Contact person" required error={missing.has("contact_name") && "Required"}>
                        <input className="input" required value={f.contact_name} onChange={set("contact_name")} autoComplete="name" />
                    </Field>
                    <Field label="Designation">
                        <input className="input" value={f.designation} onChange={set("designation")} autoComplete="organization-title" />
                    </Field>
                    <Field label="Business email" required error={missing.has("email") && "Required"}>
                        <input className="input" type="email" required value={f.email} onChange={set("email")} autoComplete="email" />
                    </Field>
                    <Field label="Phone">
                        <input className="input" value={f.phone} onChange={set("phone")} autoComplete="tel" />
                    </Field>
                    <Field label="Country" required error={missing.has("country") && "Required"}>
                        <input className="input" required value={f.country} onChange={set("country")} autoComplete="country-name" />
                    </Field>
                    <Field label="City">
                        <input className="input" value={f.city} onChange={set("city")} autoComplete="address-level2" />
                    </Field>
                </div>
                <Field label="Address">
                    <textarea className="textarea" rows={2} value={f.address} onChange={set("address")} autoComplete="street-address" />
                </Field>
                <div className="grid grid-2" style={{ "--gap": "14px" }}>
                    <Field label="Password" required hint="At least 8 characters with letters and numbers.">
                        <input className="input" type="password" required minLength={8} value={f.password} onChange={set("password")} autoComplete="new-password" />
                    </Field>
                    <Field label="Confirm password" required>
                        <input className="input" type="password" required value={f.confirm} onChange={set("confirm")} autoComplete="new-password" />
                    </Field>
                </div>
                <button className="btn btn-lg" disabled={busy}>{busy ? "Submitting…" : "Submit registration"}</button>
                <p className="small muted">
                    Already registered? <Link className="link" to="/login">Sign in</Link>
                </p>
            </form>
        </div>
    )
}
