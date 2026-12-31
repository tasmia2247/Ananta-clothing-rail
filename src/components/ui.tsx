// Shared UI building blocks used by the public site, buyer portal and admin panel.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type SVGProps } from "react"
import { ORDER_STATUS, PRODUCT_STATUS, ACCOUNT_STATUS } from "../lib/format.ts"
import type { StatusInfo, Tone } from "../types.ts"

// ---------- icons (inline SVG, stroke icons) ----------
const paths: Record<string, string> = {
    search: "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm10 2-4.35-4.35",
    heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8Z",
    cart: "M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6M10 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm9 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
    bell: "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
    user: "M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z",
    menu: "M3 6h18M3 12h18M3 18h18",
    x: "M18 6 6 18M6 6l12 12",
    plus: "M12 5v14M5 12h14",
    trash: "M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14",
    edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    download: "M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3",
    file: "M14 3H6v18h12V7zM14 3v4h4",
    grid: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
    box: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
    users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm14 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
    clipboard: "M9 4h6v3H9zM9 5H6v16h12V5h-3M9 12h6M9 16h4",
    layers: "m12 2 10 5-10 5L2 7zm-10 10 10 5 10-5M2 17l10 5 10-5",
    palette: "M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2a2 2 0 0 0-1.5 3.3A1.6 1.6 0 0 1 12 22ZM7.5 11a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm4-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm5 3a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
    ruler: "M3 17 17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2",
    home: "m3 10 9-7 9 7v11H3zM9 21v-7h6v7",
    shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z",
    activity: "M22 12h-4l-3 9L9 3l-3 9H2",
    settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
    image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
    folder: "M3 6h6l2 2h10v11H3z",
    chevronLeft: "m15 18-6-6 6-6",
    chevronRight: "m9 18 6-6-6-6",
    chevronDown: "m6 9 6 6 6-6",
    arrowUp: "M12 19V5m-6 6 6-6 6 6",
    arrowDown: "M12 5v14m6-6-6 6-6-6",
    check: "M20 6 9 17l-5-5",
    link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
    printer: "M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z",
    zoom: "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm10 2-4.35-4.35M11 8v6M8 11h6",
    logout: "M9 21H4V3h5M16 17l5-5-5-5M21 12H9",
    mail: "M3 5h18v14H3zM3 6l9 7 9-7",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    filter: "M3 5h18l-7 8v6l-4 2v-8z",
    star: "m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
}
export type IconProps = Omit<SVGProps<SVGSVGElement>, "stroke"> & { name: string; size?: number; stroke?: number }
export function Icon({ name, size = 18, stroke = 1.8, ...rest }: IconProps) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
            <path d={paths[name] || ""} />
        </svg>
    )
}

// ---------- feedback ----------
export const Loading = ({ label }: { label?: string }) => (
    <div className="loading" role="status" aria-label={label || "Loading"}>
        <div className="spinner" />
    </div>
)
export const Empty = ({ title, children, action }: { title?: ReactNode; children?: ReactNode; action?: ReactNode }) => (
    <div className="empty">
        {title && <h3>{title}</h3>}
        {children && <p>{children}</p>}
        {action && <div className="mt-4">{action}</div>}
    </div>
)
export function Alert({ tone = "info", children }: { tone?: Tone; children?: ReactNode }) {
    if (!children) return null
    return (
        <div className={`alert ${tone !== "info" ? `alert-${tone}` : ""}`} role={tone === "error" ? "alert" : "status"} style={{ whiteSpace: "pre-line" }}>
            {children}
        </div>
    )
}
export function Badge({ tone, children, title }: { tone?: Tone | string; children?: ReactNode; title?: string }) {
    return (
        <span className={`badge ${tone ? `badge-${tone}` : ""}`} title={title}>
            {children}
        </span>
    )
}
const statusMaps: Record<"order" | "product" | "account", Record<string, StatusInfo>> = { order: ORDER_STATUS, product: PRODUCT_STATUS, account: ACCOUNT_STATUS }
export function StatusBadge({ kind = "order", status }: { kind?: "order" | "product" | "account"; status: string }) {
    const s = statusMaps[kind][status] || { label: status, tone: "" }
    return <Badge tone={s.tone}>{s.label}</Badge>
}

// ---------- toasts ----------
export interface Toast {
    (message: string): void
    success: (message: string) => void
    error: (message: unknown) => void
}
const ToastCtx = createContext<Toast | null>(null)
export function ToastProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<{ id: number; message: string; tone: string }[]>([])
    const push = useCallback((message: string, tone = "") => {
        const id = Math.random()
        setItems((x) => [...x, { id, message, tone }])
        setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "error" ? 6000 : 3500)
    }, [])
    const toast = useCallback<Toast>(
        Object.assign((m: string) => push(m), {
            success: (m: string) => push(m, "success"),
            error: (m: unknown) => push(typeof m === "string" ? m : (m as Error)?.message || String(m), "error"),
        }),
        [push]
    )
    return (
        <ToastCtx.Provider value={toast}>
            {children}
            <div className="toasts" aria-live="polite">
                {items.map((t) => (
                    <div key={t.id} className={`toast ${t.tone ? `toast-${t.tone}` : ""}`} style={{ whiteSpace: "pre-line" }}>
                        {t.message}
                    </div>
                ))}
            </div>
        </ToastCtx.Provider>
    )
}
export function useToast(): Toast {
    const v = useContext(ToastCtx)
    if (!v) throw new Error("useToast must be used inside <ToastProvider>")
    return v
}

// ---------- modal & confirm ----------
export interface ModalProps {
    open: boolean
    onClose?: () => void
    title?: ReactNode
    children?: ReactNode
    footer?: ReactNode
    size?: "sm" | "lg" | "xl" | string
}
export function Modal({ open, onClose, title, children, footer, size }: ModalProps) {
    useEffect(() => {
        if (!open) return
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose?.()
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [open, onClose])
    if (!open) return null
    return (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
            <div className={`modal ${size ? `modal-${size}` : ""}`} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
                <div className="modal-head">
                    <h3>{title}</h3>
                    <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
                        <Icon name="x" />
                    </button>
                </div>
                <div className="modal-body">{children}</div>
                {footer && <div className="modal-foot">{footer}</div>}
            </div>
        </div>
    )
}

export interface ConfirmOptions {
    title?: ReactNode
    message?: ReactNode
    danger?: boolean
    confirmText?: string
    /** Label of a text input; the result is then { value } */
    input?: string
    inputRequired?: boolean
    multiline?: boolean
    defaultValue?: string
}
export type ConfirmResult = boolean | { value: string }
export type Confirm = {
    (opts: ConfirmOptions & { input: string }): Promise<false | { value: string }>
    (opts: ConfirmOptions): Promise<boolean>
}
const ConfirmCtx = createContext<Confirm | null>(null)
/** Promise-based confirm dialog: const ok = await confirm({ title, message, danger, confirmText, input }) */
export function ConfirmProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<(ConfirmOptions & { resolve: (r: ConfirmResult) => void }) | null>(null)
    const [value, setValue] = useState("")
    const confirm = useCallback(
        (opts: ConfirmOptions) =>
            new Promise<ConfirmResult>((resolve) => {
                setValue(opts.defaultValue || "")
                setState({ ...opts, resolve })
            }),
        []
    ) as Confirm
    const close = (result: ConfirmResult) => {
        state?.resolve(result)
        setState(null)
    }
    return (
        <ConfirmCtx.Provider value={confirm}>
            {children}
            <Modal
                open={!!state}
                onClose={() => close(false)}
                title={state?.title || "Are you sure?"}
                footer={
                    <>
                        <button className="btn btn-secondary" onClick={() => close(false)}>
                            Cancel
                        </button>
                        <button
                            className={`btn ${state?.danger ? "btn-danger" : ""}`}
                            disabled={!!(state?.input && state?.inputRequired && !value.trim())}
                            onClick={() => close(state?.input ? { value } : true)}
                        >
                            {state?.confirmText || "Confirm"}
                        </button>
                    </>
                }
            >
                {state?.message && <p style={{ whiteSpace: "pre-line" }}>{state.message}</p>}
                {state?.input && (
                    <label className="field mt-3">
                        <span className="label">{state.input}</span>
                        {state.multiline ? (
                            <textarea className="textarea" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
                        ) : (
                            <input className="input" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
                        )}
                    </label>
                )}
            </Modal>
        </ConfirmCtx.Provider>
    )
}
export function useConfirm(): Confirm {
    const v = useContext(ConfirmCtx)
    if (!v) throw new Error("useConfirm must be used inside <ConfirmProvider>")
    return v
}

// ---------- forms ----------
export function Field({ label, hint, error, children, required }: { label?: ReactNode; hint?: ReactNode; error?: ReactNode; children?: ReactNode; required?: boolean }) {
    return (
        <label className="field">
            {label && (
                <span className="label">
                    {label}
                    {required && <span style={{ color: "var(--danger)" }}> *</span>}
                </span>
            )}
            {children}
            {hint && !error && <span className="hint">{hint}</span>}
            {error && <span className="err">{error}</span>}
        </label>
    )
}
export function SearchBox({
    value,
    onChange,
    placeholder = "Search…",
    onSubmit,
    autoFocus,
    style,
}: {
    value: string
    onChange: (value: string) => void
    placeholder?: string
    onSubmit?: (value: string) => void
    autoFocus?: boolean
    style?: CSSProperties
}) {
    return (
        <form
            className="search-input"
            style={style}
            role="search"
            onSubmit={(e) => {
                e.preventDefault()
                onSubmit?.(value)
            }}
        >
            <Icon name="search" size={16} />
            <input className="input" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoFocus={autoFocus} />
        </form>
    )
}
export function Toggle({ checked, onChange, label }: { checked: unknown; onChange: (checked: boolean) => void; label?: ReactNode }) {
    return (
        <label className="check">
            <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
            {label}
        </label>
    )
}

// ---------- data helpers ----------
/** Runs an async loader and re-runs it when deps change. Returns { data, error, loading, reload, setData }. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useAsync<T = any>(fn: () => T | Promise<T>, deps: unknown[] = []) {
    const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true })
    const seq = useRef(0)
    const run = useCallback(() => {
        const id = ++seq.current
        setState((s) => ({ ...s, loading: true, error: null }))
        return Promise.resolve()
            .then(fn)
            .then(
                (data: T) => id === seq.current && setState({ data, error: null, loading: false }),
                (error: Error) => id === seq.current && setState((s) => ({ data: s.data, error, loading: false }))
            )
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps)
    useEffect(() => {
        run()
    }, [run])
    const setData = (d: T | null | ((prev: T | null) => T | null)) =>
        setState((s) => ({ ...s, data: typeof d === "function" ? (d as (prev: T | null) => T | null)(s.data) : d }))
    return { ...state, reload: run, setData }
}
export function useDebounced<T>(value: T, ms = 300): T {
    const [v, setV] = useState(value)
    useEffect(() => {
        const t = setTimeout(() => setV(value), ms)
        return () => clearTimeout(t)
    }, [value, ms])
    return v
}

export function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
    if (!pages || pages <= 1) return null
    return (
        <div className="row mt-4" style={{ justifyContent: "center" }}>
            <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
                <Icon name="chevronLeft" size={14} /> Previous
            </button>
            <span className="small muted">
                Page {page} of {pages}
            </span>
            <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
                Next <Icon name="chevronRight" size={14} />
            </button>
        </div>
    )
}

export const Swatch = ({ hex, size, title }: { hex?: string | null; size?: "sm" | "lg" | string; title?: string }) => <span className={`swatch ${size ? `swatch-${size}` : ""}`} style={{ background: hex ?? undefined }} title={title} />

export function Img({
    src,
    alt = "",
    className,
    style,
    fallback = "No image",
}: {
    src?: string | null
    alt?: string
    className?: string
    style?: CSSProperties
    fallback?: ReactNode
}) {
    const [bad, setBad] = useState(false)
    if (!src || bad)
        return (
            <div className={className} style={{ display: "flex", alignItems: "center", justifyContent: "center", color: "var(--grey-500)", fontSize: 12, ...style }}>
                {fallback}
            </div>
        )
    return <img src={src} alt={alt} className={className} style={style} loading="lazy" onError={() => setBad(true)} />
}

/** File picker / drop zone for JPEG/PNG images. */
const UPLOAD_MAX_BYTES = 10 * 1024 * 1024
const MAX_SIDE = 3200

function loadImage(file: File): Promise<{ img: HTMLImageElement; url: string }> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const img = new Image()
        img.onload = () => resolve({ img, url })
        img.onerror = () => {
            URL.revokeObjectURL(url)
            reject(new Error("unreadable"))
        }
        img.src = url
    })
}

/**
 * Returns a JPEG or PNG File the server accepts: JPEG/PNG under the size limit pass through unchanged;
 * other browser-readable formats (WebP, AVIF, GIF, BMP...) and oversized photos are re-encoded,
 * keeping transparency as PNG. Throws with a readable message if the browser cannot decode the file.
 */
export async function normaliseImage(file: File): Promise<File> {
    const isJpgPng = /^image\/(jpeg|png)$/.test(file.type) || /\.(jpe?g|jfif|png)$/i.test(file.name)
    if (isJpgPng && file.size <= UPLOAD_MAX_BYTES) return file
    let loaded
    try {
        loaded = await loadImage(file)
    } catch {
        throw new Error(`"${file.name}" could not be read. Save it as JPEG or PNG and try again.`)
    }
    const { img, url } = loaded
    try {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
        const w = Math.max(1, Math.round(img.naturalWidth * scale))
        const h = Math.max(1, Math.round(img.naturalHeight * scale))
        const canvas = document.createElement("canvas")
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext("2d")
        if (!ctx) throw new Error("Your browser cannot convert images. Save the file as JPEG or PNG and try again.")
        ctx.drawImage(img, 0, 0, w, h)
        // keep transparency (cut-out product shots) as PNG; everything else becomes JPEG
        let alpha = false
        if (!/jpe?g/i.test(file.type)) {
            const data = ctx.getImageData(0, 0, w, h).data
            for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < 250) { alpha = true; break }
        }
        const type = alpha ? "image/png" : "image/jpeg"
        const encode = (q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q))
        let blob = await encode(0.9)
        if (blob && blob.size > UPLOAD_MAX_BYTES && type === "image/jpeg") blob = await encode(0.75)
        if (!blob) throw new Error(`"${file.name}" could not be converted. Save it as JPEG or PNG and try again.`)
        if (blob.size > UPLOAD_MAX_BYTES) throw new Error(`"${file.name}" is larger than 10 MB even after resizing.`)
        const base = file.name.replace(/\.[^.]+$/, "") || "image"
        return new File([blob], `${base}.${alpha ? "png" : "jpg"}`, { type })
    } finally {
        URL.revokeObjectURL(url)
    }
}

export function ImageDrop({
    onFiles,
    multiple = true,
    label = "Drop images here, or click to choose",
    disabled,
}: {
    onFiles: (files: File[]) => void
    multiple?: boolean
    label?: ReactNode
    disabled?: boolean
}) {
    const ref = useRef<HTMLInputElement>(null)
    const toast = useContext(ToastCtx)
    const [over, setOver] = useState(false)
    const [working, setWorking] = useState(false)
    const pick = async (list: FileList | File[]) => {
        const chosen = [...list].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|jfif|png|webp|avif|gif|bmp|heic|heif)$/i.test(f.name))
        const skipped = list.length - chosen.length
        if (skipped) toast?.error?.(`${skipped} file(s) skipped: only image files can be uploaded.`)
        if (!chosen.length) return
        setWorking(true)
        const ready: File[] = []
        for (const f of multiple ? chosen : chosen.slice(0, 1)) {
            try {
                ready.push(await normaliseImage(f))
            } catch (e) {
                toast?.error?.((e as Error).message)
            }
        }
        setWorking(false)
        if (ready.length) onFiles(ready)
    }
    const off = disabled || working
    return (
        <div
            className={`dropzone ${over ? "over" : ""}`}
            role="button"
            tabIndex={0}
            aria-disabled={off}
            onClick={() => !off && ref.current?.click()}
            onKeyDown={(e) => !off && (e.key === "Enter" || e.key === " ") && ref.current?.click()}
            onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                if (!off) pick(e.dataTransfer.files)
            }}
        >
            <Icon name="image" /> <div className="small mt-1">{working ? "Preparing images…" : label}</div>
            <input ref={ref} type="file" accept="image/*" multiple={multiple} hidden onChange={(e) => (pick([...(e.target.files ?? [])]), (e.target.value = ""))} />
        </div>
    )
}

export function PageHead({ eyebrow, title, subtitle, actions }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="page-head">
            <div>
                {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
                <h1>{title}</h1>
                {subtitle && <p className="muted mt-1">{subtitle}</p>}
            </div>
            {actions && <div className="row-wrap">{actions}</div>}
        </div>
    )
}
