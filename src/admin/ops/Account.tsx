import { useState } from "react"
import type { FormEvent } from "react"
import { api } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { Badge, Field, PageHead, useToast } from "../../components/ui.tsx"
import { KV, useAction } from "./common.tsx"

export default function Account() {
    const { user, refresh } = useAuth()
    const toast = useToast()
    const [run, busy] = useAction()
    const [name, setName] = useState(user?.name || "")
    const [pw, setPw] = useState({ current_password: "", new_password: "", confirm: "" })
    const [pwErr, setPwErr] = useState("")

    const saveProfile = async (e: FormEvent) => {
        e.preventDefault()
        if (await run(() => api.put("/account/profile", { name }), "Profile saved.")) refresh()
    }
    const changePassword = async (e: FormEvent) => {
        e.preventDefault()
        setPwErr("")
        if (pw.new_password !== pw.confirm) return setPwErr("The new passwords do not match.")
        const r = await run(() => api.post("/account/password", { current_password: pw.current_password, new_password: pw.new_password }))
        if (r) {
            toast.success(r.message)
            setPw({ current_password: "", new_password: "", confirm: "" })
        }
    }

    return (
        <div style={{ maxWidth: 900 }}>
            <PageHead eyebrow="My account" title={user?.name} subtitle={user?.email} />
            <div className="grid grid-2">
                <form className="panel stack" onSubmit={saveProfile}>
                    <h3>Profile</h3>
                    <Field label="Name" required>
                        <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
                    </Field>
                    <KV label="Email">{user?.email}</KV>
                    <KV label="Role">
                        <Badge tone="navy">{user?.role_name}</Badge>
                    </KV>
                    <p className="tiny muted">To change your email address or role, ask a user administrator.</p>
                    <div>
                        <button className="btn" disabled={busy || !name.trim() || name === user?.name}>
                            Save profile
                        </button>
                    </div>
                </form>
                <form className="panel stack" onSubmit={changePassword}>
                    <h3>Change password</h3>
                    <Field label="Current password" required>
                        <input className="input" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} required />
                    </Field>
                    <Field label="New password" required hint="At least 8 characters, with letters and numbers.">
                        <input className="input" type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} required />
                    </Field>
                    <Field label="Repeat new password" required error={pwErr}>
                        <input className="input" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
                    </Field>
                    <p className="tiny muted">Changing your password signs out your other sessions.</p>
                    <div>
                        <button className="btn" disabled={busy}>
                            Change password
                        </button>
                    </div>
                </form>
            </div>
            <div className="panel mt-6">
                <h3 className="mb-2">Your permissions</h3>
                <div className="row-wrap" style={{ "--gap": "6px" }}>
                    {user?.permissions?.includes("*") ? <Badge tone="navy">All permissions (Super Admin)</Badge> : user?.permissions?.map((p) => <Badge key={p}>{p}</Badge>)}
                </div>
            </div>
        </div>
    )
}
