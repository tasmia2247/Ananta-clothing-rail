import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import type { RailItem, RailKind } from "../components/ProductRail.tsx"
import type { Rec } from "../types.ts"

/** Content links are entered in the CMS. Catalogue links point into the buyer portal (sign-in required). */
export function siteLink(href: string | null | undefined): string | null {
    if (!href) return null
    if (href.startsWith("/catalog")) return "/portal" + href
    return href
}
export function SmartLink({ href, className, children }: { href?: string | null; className?: string; children?: ReactNode }) {
    const to = siteLink(href)
    if (!to) return null
    if (/^(https?:|mailto:|tel:)/.test(to)) return <a className={className} href={to} target={to.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{children}</a>
    return <Link className={className} to={to}>{children}</Link>
}

/** Maps garment kinds to the clothing rail's hanger shapes (used only when an image is missing). */
const RAIL_KIND: Record<string, RailKind> = { tee: "tee", polo: "tee", shirt: "shirt", sweatshirt: "knit", hoodie: "hoodie", jacket: "jacket", denim_jacket: "jacket", coat: "coat" }
export const railKind = (k: string | null | undefined): RailKind => (k ? RAIL_KIND[k] : undefined) || "tee"

/** Converts featured products from the API into ProductRail items (max 16). */
export function toRailItems(featured: Rec[] | null | undefined, { linkBase }: { linkBase?: string } = {}): RailItem[] {
    return (featured || []).slice(0, 16).map((p: Rec) => ({
        id: `p-${p.id}`,
        name: p.name,
        kind: railKind(p.garment_kind),
        color: p.colours?.[0]?.hex || "#e8e4da",
        tag: p.style_number,
        description: [p.category, p.colours?.[0]?.name].filter(Boolean).join(" · "),
        // Empty details would show the demo's chips; fall back to the style number.
        details: p.details?.length ? p.details : [p.style_number],
        image: p.main_image || undefined,
        backImage: p.back_image || p.main_image || undefined,
        // The rail falls back to its demo artwork when a view is missing, so reuse the front image instead.
        sideImage: p.side_image || p.main_image || undefined,
        link: linkBase ? `${linkBase}/${encodeURIComponent(p.style_number)}` : undefined,
    }))
}
