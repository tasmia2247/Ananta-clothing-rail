import { useEffect, useState } from "react"
import type { ChangeEvent, FormEvent } from "react"
import type { Rec } from "../../types.ts"
import { api } from "../../lib/api.ts"
import { fmtDate } from "../../lib/format.ts"
import { Alert, Badge, Empty, Field, Icon, ImageDrop, Loading, PageHead, useAsync, useConfirm } from "../../components/ui.tsx"
import { move, useAction } from "./common.tsx"

const HEX_RE = /^#[0-9A-Fa-f]{6}$/

function Editor({ t, onSaved, onDeleted }: { t: Rec; onSaved: () => void; onDeleted: () => void }) {
    const confirm = useConfirm()
    const [run, busy] = useAction()
    const [v, setV] = useState<Rec>(t)
    const [previewStyle, setPreviewStyle] = useState("AN-DNM-001")
    useEffect(() => { setV(t) }, [t])
    const set = (k: string) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value })
    const dirty = JSON.stringify(v) !== JSON.stringify(t)

    const save = async (e?: FormEvent) => {
        e?.preventDefault()
        if (!v.name?.trim()) return
        if (v.accent_color && !HEX_RE.test(v.accent_color)) return run(() => Promise.reject(new Error("Accent colour must be a HEX value like #1B2A41.")))
        const body = {
            name: v.name,
            company_name: v.company_name || "",
            header_text: v.header_text || "",
            footer_text: v.footer_text || "",
            accent_color: v.accent_color,
            page_size: v.page_size,
            fields: v.fields.map((f: Rec) => ({ key: f.key, is_visible: f.is_visible })),
        }
        if (await run(() => api.put(`/admin/documents/templates/${t.id}`, body), "Template saved.")) onSaved()
    }
    const makeDefault = async () => {
        if (await run(() => api.put(`/admin/documents/templates/${t.id}`, { is_default: true }), `${t.name} is now the default template.`)) onSaved()
    }
    const remove = async () => {
        if (!(await confirm({ title: "Delete template?", message: `"${t.name}" is deleted. Generated PDF history keeps its records.`, danger: true, confirmText: "Delete" }))) return
        if (await run(() => api.del(`/admin/documents/templates/${t.id}`), "Template deleted.")) onDeleted()
    }
    const uploadLogo = async (files: File[]) => {
        if (await run(() => api.upload(`/admin/documents/templates/${t.id}/logo`, files[0]), "Logo uploaded.")) onSaved()
    }
    const removeLogo = async () => {
        if (await run(() => api.del(`/admin/documents/templates/${t.id}/logo`), "Logo removed.")) onSaved()
    }
    const preview = () => {
        if (dirty) return run(() => Promise.reject(new Error("Save your changes first, then preview.")))
        window.open(`/api/pdf/style/${encodeURIComponent(previewStyle.trim() || "AN-DNM-001")}?template=${t.id}`, "_blank", "noopener")
    }

    return (
        <form className="panel stack" onSubmit={save}>
            <div className="row between">
                <div className="row" style={{ "--gap": "8px" }}>
                    <h3>{t.name}</h3>
                    {t.is_default && <Badge tone="navy">Default</Badge>}
                </div>
                <div className="row" style={{ "--gap": "6px" }}>
                    {!t.is_default && (
                        <>
                            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={makeDefault}>
                                Make default
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={remove} aria-label="Delete template">
                                <Icon name="trash" size={15} />
                            </button>
                        </>
                    )}
                </div>
            </div>
            <div className="grid grid-2" style={{ "--gap": "12px" }}>
                <Field label="Template name" required>
                    <input className="input" value={v.name || ""} onChange={set("name")} required />
                </Field>
                <Field label="Company name on sheet">
                    <input className="input" value={v.company_name || ""} onChange={set("company_name")} />
                </Field>
                <Field label="Header text" hint="Shown under the company name on every page.">
                    <input className="input" value={v.header_text || ""} onChange={set("header_text")} />
                </Field>
                <Field label="Footer text">
                    <input className="input" value={v.footer_text || ""} onChange={set("footer_text")} />
                </Field>
                <Field label="Accent colour">
                    <div className="row" style={{ "--gap": "8px" }}>
                        <input type="color" value={HEX_RE.test(v.accent_color || "") ? v.accent_color : "#1B2A41"} onChange={(e) => setV({ ...v, accent_color: e.target.value.toUpperCase() })} style={{ width: 44, height: 38, padding: 2, border: "1px solid var(--grey-300)", borderRadius: 6 }} aria-label="Pick accent colour" />
                        <input className="input" value={v.accent_color || ""} onChange={set("accent_color")} placeholder="#1B2A41" />
                    </div>
                </Field>
                <Field label="Page size">
                    <select className="select" value={v.page_size} onChange={set("page_size")}>
                        <option value="A4">A4</option>
                        <option value="LETTER">US Letter</option>
                    </select>
                </Field>
            </div>
            <div>
                <div className="label mb-2">Logo</div>
                <div className="row" style={{ alignItems: "flex-start" }}>
                    {t.logo_path ? (
                        <div className="thumb" style={{ width: 140 }}>
                            <img src={t.logo_path} alt="Template logo" style={{ aspectRatio: "3 / 1", objectFit: "contain", background: "#fff" }} />
                            <div className="cap">
                                <span>Logo</span>
                                <button type="button" className="link tiny" onClick={removeLogo}>
                                    Remove
                                </button>
                            </div>
                        </div>
                    ) : null}
                    <div className="grow">
                        <ImageDrop multiple={false} onFiles={uploadLogo} label={t.logo_path ? "Replace logo (JPEG or PNG)" : "Upload a logo (JPEG or PNG)"} disabled={busy} />
                    </div>
                </div>
            </div>
            <div>
                <div className="label mb-2">Fields on the style sheet</div>
                <p className="tiny muted mb-2">Choose which sections appear and in what order.</p>
                <div className="table-wrap">
                    <table className="table">
                        <tbody>
                            {v.fields.map((f: Rec, i: number) => (
                                <tr key={f.key}>
                                    <td style={{ width: 40 }}>
                                        <input
                                            type="checkbox"
                                            checked={f.is_visible}
                                            onChange={(e) => setV({ ...v, fields: v.fields.map((x: Rec) => (x.key === f.key ? { ...x, is_visible: e.target.checked } : x)) })}
                                            aria-label={`Show ${f.label}`}
                                        />
                                    </td>
                                    <td className={f.is_visible ? "" : "muted"}>{f.label}</td>
                                    <td className="right">
                                        <button type="button" className="btn btn-ghost btn-icon" disabled={i === 0} onClick={() => setV({ ...v, fields: move(v.fields, i, -1) })} aria-label={`Move ${f.label} up`}>
                                            <Icon name="arrowUp" size={15} />
                                        </button>
                                        <button type="button" className="btn btn-ghost btn-icon" disabled={i === v.fields.length - 1} onClick={() => setV({ ...v, fields: move(v.fields, i, 1) })} aria-label={`Move ${f.label} down`}>
                                            <Icon name="arrowDown" size={15} />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            <div className="row between" style={{ flexWrap: "wrap" }}>
                <div className="row" style={{ "--gap": "8px" }}>
                    <input className="input input-sm" style={{ width: 150 }} value={previewStyle} onChange={(e) => setPreviewStyle(e.target.value)} aria-label="Style number to preview" />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={preview}>
                        <Icon name="eye" size={15} /> Preview PDF
                    </button>
                </div>
                <div className="row" style={{ "--gap": "8px" }}>
                    {dirty && (
                        <button type="button" className="btn btn-ghost" onClick={() => setV(t)}>
                            Discard
                        </button>
                    )}
                    <button className="btn" disabled={busy || !dirty}>
                        Save template
                    </button>
                </div>
            </div>
            <div className="tiny muted">Last updated {fmtDate(t.updated_at, true)}</div>
        </form>
    )
}

export default function Templates() {
    const confirm = useConfirm()
    const [run, busy] = useAction()
    const [selected, setSelected] = useState<number | null>(null)
    const { data, error, loading, reload } = useAsync(() => api.get("/admin/documents/templates"), [])
    const items: Rec[] = data?.items || []
    const current = items.find((t) => t.id === selected) || items[0]

    const create = async () => {
        const r = await confirm({ title: "New template", input: "Template name", inputRequired: true, confirmText: "Create" })
        if (!r) return
        const res = await run(() => api.post("/admin/documents/templates", { name: r.value, company_name: current?.company_name, header_text: current?.header_text, footer_text: current?.footer_text, accent_color: current?.accent_color }), "Template created.")
        if (res) {
            await reload()
            setSelected(res.id)
        }
    }

    if (loading && !data) return <Loading />
    return (
        <div>
            <PageHead
                eyebrow="Documents"
                title="Style sheet templates"
                subtitle="Branding and field selection for style sheet PDFs. Buyers always get the default template."
                actions={
                    <button className="btn" onClick={create} disabled={busy}>
                        <Icon name="plus" size={16} /> New template
                    </button>
                }
            />
            <Alert tone="error">{error?.message}</Alert>
            {!items.length ? (
                <Empty title="No templates yet" />
            ) : (
                <div className="ops-split-left">
                    <div className="panel">
                        <div className="list-nav">
                            {items.map((t) => (
                                <button key={t.id} className={current?.id === t.id ? "active" : ""} onClick={() => setSelected(t.id)}>
                                    <span>{t.name}</span>
                                    {t.is_default && <span className="tiny muted">Default</span>}
                                </button>
                            ))}
                        </div>
                    </div>
                    {current && <Editor key={current.id} t={current} onSaved={reload} onDeleted={() => (setSelected(null), reload())} />}
                </div>
            )}
        </div>
    )
}
