import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { api } from "../lib/api.ts"
import { timeAgo } from "../lib/format.ts"
import { Icon } from "./ui.tsx"
import type { Rec } from "../types.ts"

/** Bell with unread count; polls every 60 s. */
export default function NotificationsBell({ dark }: { dark?: boolean }) {
    const [data, setData] = useState<{ items: Rec[]; unread: number }>({ items: [], unread: 0 })
    const [open, setOpen] = useState(false)
    const nav = useNavigate()
    const ref = useRef<HTMLDivElement>(null)
    const load = () => api.get("/account/notifications").then(setData).catch(() => {})
    useEffect(() => {
        load()
        const t = setInterval(load, 60000)
        return () => clearInterval(t)
    }, [])
    useEffect(() => {
        const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
        document.addEventListener("mousedown", close)
        return () => document.removeEventListener("mousedown", close)
    }, [])
    const openItem = async (n: Rec) => {
        if (!n.read_at) await api.post("/account/notifications/read", { ids: [n.id] }).catch(() => {})
        setOpen(false)
        load()
        if (n.link) nav(n.link)
    }
    return (
        <div className="menu-wrap" ref={ref}>
            <button className={`btn btn-ghost btn-icon`} style={dark ? { color: "inherit" } : undefined} onClick={() => setOpen((o) => !o)} aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ""}`}>
                <Icon name="bell" />
                {data.unread > 0 && (
                    <span className="count-badge" style={{ position: "absolute", top: -2, right: -2 }}>
                        {data.unread}
                    </span>
                )}
            </button>
            {open && (
                <div className="menu" style={{ width: 340, maxHeight: 420, overflowY: "auto" }}>
                    <div className="row between" style={{ padding: "6px 10px" }}>
                        <strong>Notifications</strong>
                        {data.unread > 0 && (
                            <button className="link small" style={{ width: "auto", padding: 0 }} onClick={() => api.post("/account/notifications/read").then(load)}>
                                Mark all read
                            </button>
                        )}
                    </div>
                    {!data.items.length && <div className="small muted" style={{ padding: "12px 10px" }}>No notifications yet.</div>}
                    {data.items.map((n) => (
                        <button key={n.id} onClick={() => openItem(n)} style={{ alignItems: "flex-start", flexDirection: "column", gap: 2, background: n.read_at ? "none" : "var(--beige-2)" }}>
                            <span className="small strong">{n.title}</span>
                            {n.body && <span className="tiny muted">{n.body}</span>}
                            <span className="tiny muted">{timeAgo(n.created_at)}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}
