// In-app notifications and outgoing email (SMTP if configured, otherwise an outbox table).
import nodemailer from "nodemailer"
import type { Transporter } from "nodemailer"
import { run, all } from "../db.ts"

let transport: Transporter | null = null
if (process.env.SMTP_HOST) {
    transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
}
// Kept for older code paths: links that open the buyer portal.
export { APP_URLS } from "./apps.ts"
import { APP_URLS as URLS } from "./apps.ts"
export const APP_URL = process.env.APP_URL || URLS.portal
const FROM = process.env.MAIL_FROM || "Ananta Buyer Portal <no-reply@localhost>"

export async function sendMail(to: string, subject: string, body: string): Promise<void> {
    const { lastInsertRowid } = await run("INSERT INTO email_outbox (to_address, subject, body) VALUES (?, ?, ?)", to, subject, body)
    if (!transport) {
        if (process.env.NODE_ENV !== "test") console.log(`[mail outbox] to=${to} subject="${subject}"\n${body}\n`)
        return
    }
    transport
        .sendMail({ from: FROM, to, subject, text: body })
        .then(async () => await run("UPDATE email_outbox SET sent_at = datetime('now') WHERE id = ?", lastInsertRowid))
        .catch(async (e: Error) => await run("UPDATE email_outbox SET error = ? WHERE id = ?", String(e.message).slice(0, 500), lastInsertRowid))
}

export async function notify(userId: number, type: string, title: string, body: string | null = null, link: string | null = null): Promise<void> {
    await run("INSERT INTO notifications (user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?)", userId, type, title, body, link)
}

/** Notifies every active staff user holding one of the given permissions. */
export async function notifyStaff(perms: string[], type: string, title: string, body: string | null = null, link: string | null = null): Promise<void> {
    const placeholders = perms.map(() => "?").join(",")
    const users = await all(
        `SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id = u.role_id
         LEFT JOIN role_permissions rp ON rp.role_id = r.id LEFT JOIN permissions p ON p.id = rp.permission_id
         WHERE u.status = 'active' AND r.is_staff = 1 AND (r.key = 'super_admin' OR p.key IN (${placeholders}))`,
        ...perms
    )
    for (const u of users) await notify(u.id, type, title, body, link)
}
