// Helpers shared by the admin operations pages.
import { useState } from "react"
import type { ChangeEvent, Dispatch, ReactNode, SetStateAction } from "react"
import type { Rec } from "../../types.ts"
import { useToast } from "../../components/ui.tsx"
import { errorText } from "../../lib/api.ts"
import "./ops.css"

/** Wraps an async action: tracks busy state and toasts errors (and an optional success message). */
export type RunAction = <T>(fn: () => T | Promise<T>, success?: string | ((r: T) => string)) => Promise<T | undefined>

export function useAction(): [RunAction, boolean] {
    const toast = useToast()
    const [busy, setBusy] = useState(false)
    const run: RunAction = async (fn, success) => {
        setBusy(true)
        try {
            const r = await fn()
            if (success) toast.success(typeof success === "function" ? success(r) : success)
            return r
        } catch (e) {
            toast.error(errorText(e))
            return undefined
        } finally {
            setBusy(false)
        }
    }
    return [run, busy]
}

/** Controlled-form state helper. */
type FieldEvent = ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
/** set(key) returns a handler accepting either a change event or a raw value. */
export type FormSetter = (k: string) => (e: FieldEvent | unknown) => void

export function useForm<T extends Rec = Rec>(initial: T): [T, FormSetter, Dispatch<SetStateAction<T>>] {
    const [values, setValues] = useState<T>(initial)
    const set: FormSetter = (k) => (e) => {
        const t = (e as FieldEvent | null | undefined)?.target
        const v = t ? (t.type === "checkbox" ? (t as HTMLInputElement).checked : t.value) : e
        setValues((s) => ({ ...s, [k]: v }))
    }
    return [values, set, setValues]
}

export function KV({ label, children }: { label: ReactNode; children?: ReactNode }) {
    return (
        <div className="kv">
            <span className="kv-label">{label}</span>
            <span className="kv-value">{children ?? "—"}</span>
        </div>
    )
}

/** Move an item in an array up (-1) or down (+1); returns a new array. */
export function move<T>(list: T[], index: number, dir: number): T[] {
    const j = index + dir
    if (j < 0 || j >= list.length) return list
    const next = [...list]
    ;[next[index], next[j]] = [next[j], next[index]]
    return next
}

export const CountryList = ({ id, countries }: { id: string; countries: string[] }) => (
    <datalist id={id}>
        {countries.map((c) => (
            <option key={c} value={c} />
        ))}
    </datalist>
)

export const prettyJson = (s: unknown) => {
    if (!s) return ""
    try {
        return JSON.stringify(typeof s === "string" ? JSON.parse(s) : s, null, 2)
    } catch {
        return String(s)
    }
}
