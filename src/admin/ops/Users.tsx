import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import type { Rec, User } from "../../types.ts"
import { api } from "../../lib/api.ts"
import { useAuth } from "../../lib/auth.tsx"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Field, Icon, Loading, Modal, PageHead, SearchBox, StatusBadge, useAsync, useConfirm, useDebounced, useToast } from "../../components/ui.tsx"
import { useAction, useForm } from "./common.tsx"

function UserModal({ open, onClose, user, roles, onSaved, me }: { open: boolean; onClose: () => void; user: Rec | null; roles: Rec[]; onSaved: () => void; me: User }) {
    const [run, busy] = useAction()
    const [v, set, setV] = useForm<Rec>({})
    useEffect(() => {
        if (open) setV(user ? { name: user.name, email: user.email, role_id: String(user.role_id), status: user.status } : { name: "", email: "", role_id: "", password: "", invite: true })
    }, [open, user]) // eslint-disable-line react-hooks/exhaustive-deps
    const isSelf = !!user && user.id === me.id
    const save = async (e: FormEvent) => {
        e.preventDefault()
        const body = user ? { name: v.name, email: v.email, ...(isSelf ? {} : { role_id: Number(v.role_id), status: v.status }) } : { name: v.name, email: v.email, role_id: Number(v.role_id), ...(v.invite ? {} : { password: v.password }) }
        const ok = await run(() => (user ? api.put(`/admin/users/${user.id}`, body) : api.post("/admin/users", body)), user ? "User saved." : v.invite ? "User created. A link to set their password was emailed." : "User created.")
        if (ok) onSaved()
    }
    const assignable = roles.filter((r: Rec) => r.is_staff && (r.key !== "super_admin" || me.role === "super_admin"))
    return (
        <Modal
            open={open}
            onClose={onClose}
            title={user ? `Edit ${user.name}` : "Add staff user"}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="user-form" disabled={busy}>
                        Save
                    </button>
                </>
            }
        >
            <form id="user-form" className="stack" onSubmit={save}>
                <Field label="Name" required>
                    <input className="input" value={v.name || ""} onChange={set("name")} required />
                </Field>
                <Field label="Email" required>
                    <input className="input" type="email" value={v.email || ""} onChange={set("email")} required />
                </Field>
                <Field label="Role" required hint={isSelf ? "You cannot change your own role." : undefined}>
                    <select className="select" value={v.role_id || ""} onChange={set("role_id")} required disabled={isSelf}>
                        <option value="">Choose a role…</option>
                        {(isSelf ? roles.filter((r: Rec) => String(r.id) === v.role_id) : assignable).map((r: Rec) => (
                            <option key={r.id} value={r.id}>
                                {r.name}
                            </option>
                        ))}
                    </select>
                </Field>
                {user && !isSelf && (
                    <Field label="Status">
                        <select className="select" value={v.status} onChange={set("status")}>
                            <option value="active">Active</option>
                            <option value="suspended">Suspended (cannot sign in)</option>
                        </select>
                    </Field>
                )}
                {!user && (
                    <>
                        <label className="check">
                            <input type="checkbox" checked={!!v.invite} onChange={set("invite")} /> Email the user a link to choose their own password
                        </label>
                        {!v.invite && (
                            <Field label="Initial password" required hint="At least 8 characters with letters and numbers. Share it securely.">
                                <input className="input" type="password" autoComplete="new-password" value={v.password || ""} onChange={set("password")} required />
                            </Field>
                        )}
                    </>
                )}
            </form>
        </Modal>
    )
}

export default function Users() {
    const me = useAuth().user!
    const confirm = useConfirm()
    const toast = useToast()
    const [run, busy] = useAction()
    const [q, setQ] = useState("")
    const dq = useDebounced(q)
    const [editing, setEditing] = useState<Rec | "new" | null>(null) // user, or "new"
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/users", { q: dq }), [dq])
    const { data: roleData } = useAsync(() => api.get("/admin/roles"), [])
    const roles: Rec[] = roleData?.roles || []
    const locked = (u: Rec) => u.role === "super_admin" && me.role !== "super_admin"

    const resetPw = async (u: Rec) => {
        if (!(await confirm({ title: "Send password reset?", message: `A reset link is emailed to ${u.email}.`, confirmText: "Send link" }))) return
        const r = await run(() => api.post(`/admin/users/${u.id}/reset-password`))
        if (r) toast.success(r.message)
    }
    const remove = async (u: Rec) => {
        if (!(await confirm({ title: "Delete staff user?", message: `${u.name} (${u.email}) is deleted permanently and can no longer sign in. Their past actions stay in the activity log.`, danger: true, confirmText: "Delete permanently" }))) return
        if (await run(() => api.del(`/admin/users/${u.id}`), "User deleted.")) reload()
    }

    return (
        <div>
            <PageHead
                eyebrow="Administration"
                title="Staff users"
                subtitle="Ananta team members who can sign in to the admin panel."
                actions={
                    <button className="btn" onClick={() => setEditing("new")}>
                        <Icon name="plus" size={16} /> Add user
                    </button>
                }
            />
            <div className="toolbar">
                <SearchBox value={q} onChange={setQ} placeholder="Search name or email" style={{ width: 300 }} />
            </div>
            <Alert tone="error">{error?.message}</Alert>
            {loading && !data ? (
                <Loading />
            ) : !data?.items.length ? (
                <Empty title="No staff users found" />
            ) : (
                <div className="table-wrap">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Role</th>
                                <th>Status</th>
                                <th>Last sign-in</th>
                                <th>Created</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.items.map((u: Rec) => (
                                <tr key={u.id}>
                                    <td>
                                        <div className="strong">
                                            {u.name} {u.id === me.id && <Badge tone="info">You</Badge>}
                                        </div>
                                        <div className="tiny muted">{u.email}</div>
                                    </td>
                                    <td>
                                        <Badge tone={u.role === "super_admin" ? "navy" : ""}>{u.role_name}</Badge>
                                    </td>
                                    <td>
                                        <StatusBadge kind="account" status={u.status} />
                                    </td>
                                    <td className="small">{fmtDate(u.last_login_at, true)}</td>
                                    <td className="small muted">{fmtDate(u.created_at)}</td>
                                    <td className="right">
                                        {!locked(u) && (
                                            <div className="row" style={{ "--gap": "4px", justifyContent: "flex-end" }}>
                                                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => resetPw(u)}>
                                                    Reset password
                                                </button>
                                                <button className="btn btn-ghost btn-icon" onClick={() => setEditing(u)} aria-label={`Edit ${u.name}`}>
                                                    <Icon name="edit" size={15} />
                                                </button>
                                                {u.id !== me.id && (
                                                    <button className="btn btn-ghost btn-icon" disabled={busy} onClick={() => remove(u)} aria-label={`Delete ${u.name}`}>
                                                        <Icon name="trash" size={15} />
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <UserModal
                open={!!editing}
                onClose={() => setEditing(null)}
                user={editing === "new" ? null : editing}
                roles={roles}
                me={me}
                onSaved={() => {
                    setEditing(null)
                    reload()
                }}
            />
        </div>
    )
}
