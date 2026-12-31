// Buyer form fields and status actions, shared by the buyers list and buyer detail pages.
import type { Rec } from "../../types.ts"
import type { FormSetter, RunAction } from "./common.tsx"
import { api } from "../../lib/api.ts"
import { Field } from "../../components/ui.tsx"
import type { Confirm, ConfirmResult } from "../../components/ui.tsx"

export const BUYER_FIELDS: [string, string, boolean?][] = [
    ["company_name", "Company name", true],
    ["contact_name", "Contact name", true],
    ["designation", "Designation"],
    ["email", "Email", true],
    ["phone", "Phone"],
    ["country", "Country", true],
    ["city", "City"],
    ["website", "Website"],
]

export function BuyerFormFields({ values, set, countries = [] }: { values: Rec; set: FormSetter; countries?: string[] }) {
    return (
        <div className="stack">
            <div className="grid grid-2" style={{ "--gap": "12px" }}>
                {BUYER_FIELDS.map(([k, label, req]) => (
                    <Field key={k} label={label} required={req}>
                        <input
                            className="input"
                            type={k === "email" ? "email" : "text"}
                            value={values[k] || ""}
                            onChange={set(k)}
                            list={k === "country" ? "ops-countries" : undefined}
                            required={req}
                        />
                    </Field>
                ))}
            </div>
            <Field label="Address">
                <textarea className="textarea" value={values.address || ""} onChange={set("address")} style={{ minHeight: 60 }} />
            </Field>
            <Field label="Internal notes" hint="Visible to staff only.">
                <textarea className="textarea" value={values.notes || ""} onChange={set("notes")} style={{ minHeight: 60 }} />
            </Field>
            <datalist id="ops-countries">
                {countries.map((c) => (
                    <option key={c} value={c} />
                ))}
            </datalist>
        </div>
    )
}

/** Which actions apply to an account status. */
export const actionsFor = (status: string): string[] =>
    ({
        pending: ["approve", "reject"],
        active: ["suspend"],
        suspended: ["activate"],
        rejected: ["activate"],
    } as Record<string, string[]>)[status] || []

const ACTION_TEXT: Record<string, { label: string; title: string; msg: string; danger: boolean; input?: string }> = {
    approve: { label: "Approve", title: "Approve this buyer?", msg: "The buyer gets an email and can sign in and order straight away.", danger: false },
    reject: { label: "Reject", title: "Reject this registration?", msg: "The buyer is emailed that the registration was not approved.", danger: true, input: "Reason (included in the email)" },
    suspend: { label: "Suspend", title: "Suspend this buyer?", msg: "The buyer is signed out and cannot sign in until reactivated. Orders are kept.", danger: true, input: "Reason (included in the email)" },
    activate: { label: "Activate", title: "Activate this buyer?", msg: "The buyer can sign in again and is notified by email.", danger: false },
}
const PAST: Record<string, string> = { approve: "approved", reject: "rejected", suspend: "suspended", activate: "activated" }
export const actionLabel = (a: string) => ACTION_TEXT[a].label

/** Confirms and performs a status action. Returns true when done. */
export async function buyerStatusAction({ buyer, action, confirm, run }: { buyer: Rec; action: string; confirm: Confirm; run: RunAction }) {
    const t = ACTION_TEXT[action]
    const res = await confirm({ title: t.title, message: `${buyer.company_name}\n\n${t.msg}`, danger: t.danger, confirmText: t.label, input: t.input, multiline: true }) as ConfirmResult
    if (!res) return false
    const reason = typeof res === "object" ? res.value : undefined
    const done = await run(() => api.post(`/admin/buyers/${buyer.id}/status`, { action, reason }), `${buyer.company_name} ${PAST[action]}. The buyer was emailed.`)
    return !!done
}
