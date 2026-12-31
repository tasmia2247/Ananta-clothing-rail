import React, { useEffect, useMemo, useState } from "react"
import { api } from "../../lib/api.ts"
import { Alert, Badge, Field, Icon, Loading, Modal, PageHead, useAsync, useConfirm } from "../../components/ui.tsx"
import { useAction, useForm } from "./common.tsx"
import type { FormEvent } from "react"
import type { Rec } from "../../types.ts"
import "./ops.css"

const IMMUTABLE = ["super_admin", "buyer"]

function RoleModal({ open, onClose, role, roles, onSaved }: { open: boolean; onClose: () => void; role: Rec | null; roles: Rec[]; onSaved: () => void }) {
    const [run, busy] = useAction()
    const [v, set, setV] = useForm<Rec>({})
    useEffect(() => {
        if (open) setV(role ? { name: role.name, description: role.description || "" } : { name: "", description: "", copy_from: "" })
    }, [open, role]) // eslint-disable-line react-hooks/exhaustive-deps
    const save = async (e: FormEvent) => {
        e.preventDefault()
        const ok = role
            ? await run(() => api.put(`/admin/roles/${role.id}`, { name: v.name, description: v.description }), "Role saved.")
            : await run(() => api.post("/admin/roles", { name: v.name, description: v.description, permissions: roles.find((r) => String(r.id) === v.copy_from)?.permissions || [] }), "Role created. Tick its permissions in the matrix.")
        if (ok) onSaved()
    }
    return (
        <Modal
            open={open}
            onClose={onClose}
            title={role ? `Edit ${role.name}` : "New role"}
            footer={
                <>
                    <button className="btn btn-secondary" onClick={onClose}>
                        Cancel
                    </button>
                    <button className="btn" form="role-form" disabled={busy}>
                        Save
                    </button>
                </>
            }
        >
            <form id="role-form" className="stack" onSubmit={save}>
                <Field label="Role name" required>
                    <input className="input" value={v.name || ""} onChange={set("name")} required />
                </Field>
                <Field label="Description">
                    <input className="input" value={v.description || ""} onChange={set("description")} />
                </Field>
                {!role && (
                    <Field label="Start with permissions from">
                        <select className="select" value={v.copy_from} onChange={set("copy_from")}>
                            <option value="">No permissions</option>
                            {roles
                                .filter((r) => r.is_staff && r.key !== "super_admin")
                                .map((r) => (
                                    <option key={r.id} value={r.id}>
                                        {r.name}
                                    </option>
                                ))}
                        </select>
                    </Field>
                )}
            </form>
        </Modal>
    )
}

export default function Roles() {
    const confirm = useConfirm()
    const [run, busy] = useAction()
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/roles"), [])
    const [perms, setPerms] = useState<Record<string, Set<string>>>({}) // role id -> Set of permission keys (working copy)
    const [editing, setEditing] = useState<Rec | "new" | null>(null)
    useEffect(() => {
        if (data) setPerms(Object.fromEntries(data.roles.map((r: Rec) => [r.id, new Set<string>(r.permissions)])))
    }, [data])

    const staffRoles: Rec[] = (data?.roles || []).filter((r: Rec) => r.is_staff)
    const groups = useMemo(() => {
        const g: Record<string, Rec[]> = {}
        for (const p of data?.permissions || []) (g[p.group_name] ||= []).push(p)
        return Object.entries(g)
    }, [data])
    const dirtyRoles = staffRoles.filter((r) => {
        const cur = perms[r.id]
        return cur && (cur.size !== r.permissions.length || r.permissions.some((k: string) => !cur.has(k)))
    })

    const toggle = (role: Rec, key: string) => {
        if (IMMUTABLE.includes(role.key)) return
        const next = new Set(perms[role.id])
        next.has(key) ? next.delete(key) : next.add(key)
        setPerms({ ...perms, [role.id]: next })
    }
    const saveAll = async () => {
        const ok = await run(async () => {
            for (const r of dirtyRoles) await api.put(`/admin/roles/${r.id}`, { permissions: [...perms[r.id]] })
            return true
        }, `Permissions saved for ${dirtyRoles.map((r) => r.name).join(", ")}.`)
        if (ok) reload()
    }
    const remove = async (r: Rec) => {
        if (!(await confirm({ title: "Delete role?", message: `The ${r.name} role is deleted.`, danger: true, confirmText: "Delete" }))) return
        if (await run(() => api.del(`/admin/roles/${r.id}`), "Role deleted.")) reload()
    }

    if (loading && !data) return <Loading />
    return (
        <div>
            <PageHead
                eyebrow="Administration"
                title="Roles & permissions"
                subtitle="What each staff role can see and change. Super Admin always has every permission; the Buyer role is for buyer accounts only."
                actions={
                    <button className="btn btn-secondary" onClick={() => setEditing("new")}>
                        <Icon name="plus" size={16} /> New role
                    </button>
                }
            />
            <Alert tone="error">{error?.message}</Alert>
            <div className="table-wrap">
                <table className="table matrix-perm">
                    <thead>
                        <tr>
                            <th>Permission</th>
                            {staffRoles.map((r) => (
                                <th key={r.id} style={{ whiteSpace: "normal", minWidth: 110 }}>
                                    <div>{r.name}</div>
                                    <div className="tiny" style={{ textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>
                                        {r.user_count} user{r.user_count === 1 ? "" : "s"}
                                    </div>
                                    {!IMMUTABLE.includes(r.key) && (
                                        <div className="row mt-1" style={{ "--gap": "2px", justifyContent: "center" }}>
                                            <button className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
                                                <Icon name="edit" size={13} />
                                            </button>
                                            {!r.is_system && (
                                                <button className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} onClick={() => remove(r)} disabled={busy} aria-label={`Delete ${r.name}`}>
                                                    <Icon name="trash" size={13} />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {groups.map(([group, list]) => (
                            <React.Fragment key={group}>
                                <tr className="grp">
                                    <td colSpan={staffRoles.length + 1}>{group}</td>
                                </tr>
                                {list.map((p) => (
                                    <tr key={p.key}>
                                        <td>
                                            <div className="small">{p.name}</div>
                                            <div className="tiny muted mono">{p.key}</div>
                                        </td>
                                        {staffRoles.map((r) => (
                                            <td key={r.id}>
                                                <input
                                                    type="checkbox"
                                                    checked={r.key === "super_admin" || !!perms[r.id]?.has(p.key)}
                                                    disabled={IMMUTABLE.includes(r.key)}
                                                    onChange={() => toggle(r, p.key)}
                                                    aria-label={`${r.name}: ${p.name}`}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </React.Fragment>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="row mt-4" style={{ position: "sticky", bottom: 12 }}>
                <button className="btn" disabled={busy || !dirtyRoles.length} onClick={saveAll}>
                    Save permission changes
                </button>
                {dirtyRoles.length > 0 && (
                    <>
                        <Badge tone="warning">Unsaved: {dirtyRoles.map((r) => r.name).join(", ")}</Badge>
                        <button className="btn btn-ghost btn-sm" onClick={() => setPerms(Object.fromEntries(data.roles.map((r: Rec) => [r.id, new Set<string>(r.permissions)])))}>
                            Discard
                        </button>
                    </>
                )}
            </div>
            <p className="tiny muted mt-4">Permission changes apply to signed-in staff on their next request.</p>
            <RoleModal
                open={!!editing}
                onClose={() => setEditing(null)}
                role={editing === "new" ? null : editing}
                roles={data?.roles || []}
                onSaved={() => {
                    setEditing(null)
                    reload()
                }}
            />
        </div>
    )
}
