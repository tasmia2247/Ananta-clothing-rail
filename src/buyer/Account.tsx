import { useState, type ChangeEvent, type FormEvent } from "react"
import { api, errorText } from "../lib/api.ts"
import { useAuth } from "../lib/auth.tsx"
import { Alert, Field, PageHead, StatusBadge, useToast } from "../components/ui.tsx"
import type { Rec } from "../types.ts"

const FIELDS: [key: string, label: string, required?: boolean][] = [
    ["company_name", "Company name", true],
    ["contact_name", "Contact person", true],
    ["designation", "Designation"],
    ["phone", "Phone"],
    ["country", "Country", true],
    ["city", "City"],
    ["website", "Website"],
]

export default function Account() {
    const { user, refresh } = useAuth()
    const toast = useToast()
    const b: Rec = user?.buyer || {}
    const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries([...FIELDS.map(([k]) => [k, b[k] || ""]), ["address", b.address || ""]]))
    const [pw, setPw] = useState({ current_password: "", new_password: "", confirm: "" })
    const [busy, setBusy] = useState(false)
    const [pwErr, setPwErr] = useState("")
    const [err, setErr] = useState("")

    const saveProfile = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setErr("")
        setBusy(true)
        try {
            await api.put("/account/profile", form)
            await refresh()
            toast.success("Profile saved")
        } catch (e2) {
            setErr(errorText(e2))
        } finally {
            setBusy(false)
        }
    }
    const changePw = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        setPwErr("")
        if (pw.new_password !== pw.confirm) return setPwErr("The new passwords do not match.")
        setBusy(true)
        try {
            const r = await api.post("/account/password", { current_password: pw.current_password, new_password: pw.new_password })
            setPw({ current_password: "", new_password: "", confirm: "" })
            toast.success(r.message || "Password changed")
        } catch (e2) {
            setPwErr(errorText(e2))
        } finally {
            setBusy(false)
        }
    }
    const set = (k: string) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

    return (
        <div style={{ maxWidth: 920 }}>
            <PageHead eyebrow="Account" title="Account & company" subtitle="Your contact and company details are shared with Ananta's merchandising team." />
            <div className="panel mb-6">
                <div className="grid grid-3" style={{ "--gap": "16px" }}>
                    <div>
                        <div className="eyebrow">Sign-in email</div>
                        <div className="mt-1">{user?.email}</div>
                    </div>
                    <div>
                        <div className="eyebrow">Account status</div>
                        <div className="mt-1">
                            <StatusBadge kind="account" status={user?.status ?? ""} />
                        </div>
                    </div>
                    <div>
                        <div className="eyebrow">Email</div>
                        <div className="mt-1">{user?.email_verified ? <span className="badge badge-success">Verified</span> : <span className="badge badge-warning">Not verified</span>}</div>
                    </div>
                </div>
                <p className="tiny muted mt-3">To change your sign-in email, contact your Ananta account manager.</p>
            </div>

            <form className="panel stack mb-6" onSubmit={saveProfile}>
                <h3>Company & contact</h3>
                <div className="grid grid-2" style={{ "--gap": "14px" }}>
                    {FIELDS.map(([k, label, req]) => (
                        <Field key={k} label={label} required={req}>
                            <input className="input" value={form[k]} onChange={set(k)} required={req} maxLength={200} type={k === "website" ? "url" : k === "phone" ? "tel" : "text"} />
                        </Field>
                    ))}
                </div>
                <Field label="Address">
                    <textarea className="textarea" value={form.address} onChange={set("address")} maxLength={500} rows={2} />
                </Field>
                {err && <Alert tone="error">{err}</Alert>}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button className="btn" disabled={busy}>
                        Save details
                    </button>
                </div>
            </form>

            <form className="panel stack" onSubmit={changePw} autoComplete="off">
                <h3>Change password</h3>
                <div className="grid grid-3" style={{ "--gap": "14px" }}>
                    <Field label="Current password" required>
                        <input className="input" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} required />
                    </Field>
                    <Field label="New password" required hint="At least 8 characters with letters and numbers.">
                        <input className="input" type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} required minLength={8} />
                    </Field>
                    <Field label="Repeat new password" required>
                        <input className="input" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
                    </Field>
                </div>
                {pwErr && <Alert tone="error">{pwErr}</Alert>}
                <div className="row between">
                    <span className="tiny muted">Changing your password signs out your other sessions.</span>
                    <button className="btn" disabled={busy}>
                        Change password
                    </button>
                </div>
            </form>
        </div>
    )
}
