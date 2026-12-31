// 3D product viewing for any style: a drag-to-rotate turntable built from the colour's own uploaded
// views (front, side, back), and a clothing rail that hangs every colourway of one style.
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import ProductRail, { type RailItem } from "./ProductRail.tsx"
import { railKind } from "../public/site.tsx"
import type { Rec } from "../types.ts"
import "./garment3d.css"

/** First image of each view type for a colour (front, back, side). */
export function viewsOf(images: Rec[] = []): { front: string | undefined; back: string | undefined; side: string | undefined } {
    const pick = (t: string): string | undefined => images.filter((i) => i.view_type === t).sort((a, b) => a.display_order - b.display_order)[0]?.path
    const front = pick("front") || images.find((i) => !["fabric", "detail"].includes(i.view_type))?.path || images[0]?.path
    return { front, back: pick("back"), side: pick("side") }
}

const norm = (a: number) => ((a % 360) + 360) % 360

/**
 * Turntable viewer. With a side image it blends crossed planes (front, right, back, left) by angle,
 * which reads as a solid garment turning; without one it turns the front/back like a hung card.
 */
export interface SpinViewerProps {
    front?: string | null
    back?: string | null
    side?: string | null
    name?: string
    height?: number
    autoRotate?: boolean
}

export function SpinViewer({ front, back, side, name = "Garment", height = 520, autoRotate = true }: SpinViewerProps) {
    const [angle, setAngle] = useState(-18)
    const [auto, setAuto] = useState(autoRotate)
    const drag = useRef<{ x: number; angle: number } | null>(null)
    const raf = useRef(0)

    useEffect(() => {
        if (!auto) return undefined
        let last = performance.now()
        const tick = (t: number) => {
            setAngle((a) => a + (t - last) * 0.018)
            last = t
            raf.current = requestAnimationFrame(tick)
        }
        raf.current = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf.current)
    }, [auto])

    if (!front) return <div className="spin-empty muted">Upload a front image for this colour to see it in 3D.</div>

    const a = norm(angle)
    const rad = (d: number) => (d * Math.PI) / 180
    const backSrc = back || front
    const views: { key: string; src: string; base: number; mirror?: boolean; card?: boolean }[] = side
        ? [
              { key: "front", src: front, base: 0 },
              { key: "right", src: side, base: 90 },
              { key: "back", src: backSrc, base: 180, mirror: !back },
              { key: "left", src: side, base: 270, mirror: true },
          ]
        : [
              { key: "front", src: front, base: 0, card: true },
              { key: "back", src: backSrc, base: 180, card: true, mirror: !back },
          ]
    const weights = views.map((v) => Math.max(0, Math.cos(rad(a - v.base))))
    // The facing view stays fully solid underneath; the next view fades in on top as the garment turns,
    // so the garment never looks washed out between views.
    const order = weights.map((w, i) => i).sort((x, y) => weights[y] - weights[x])
    const [top1, top2] = order
    const opacityOf = (i: number) => {
        if (i === top1) return 1
        if (i !== top2) return 0
        const w1 = weights[top1], w2 = weights[top2]
        return Math.min(1, Math.max(0, (2 * w2) / (w1 + w2 || 1) - 0.15) ** 1.5)
    }
    // floor shadow follows the apparent width: wide facing front/back, narrow side-on
    const shadow = 0.38 + 0.62 * Math.abs(Math.cos(rad(a)))

    const onDown = (e: PointerEvent<HTMLDivElement>) => {
        setAuto(false)
        drag.current = { x: e.clientX, angle }
        e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    const onMove = (e: PointerEvent<HTMLDivElement>) => {
        if (!drag.current) return
        setAngle(drag.current.angle + (e.clientX - drag.current.x) * 0.6)
    }
    const onUp = () => (drag.current = null)
    const snap = (deg: number) => {
        setAuto(false)
        setAngle(deg)
    }
    const label = a < 45 || a >= 315 ? "Front" : a < 135 ? "Side" : a < 225 ? "Back" : "Side"

    return (
        <div className="spin">
            <div
                className="spin-stage"
                style={{ height }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") snap(angle - 15)
                    if (e.key === "ArrowRight") snap(angle + 15)
                }}
                tabIndex={0}
                role="img"
                aria-label={`${name}, 3D view, ${label.toLowerCase()} shown. Drag or use arrow keys to rotate.`}
            >
                <div className="spin-hanger" aria-hidden="true">
                    <svg viewBox="0 0 120 60" width="120" height="60">
                        <path d="M60 4 C66 4 70 8 70 13 C70 19 64 21 60 24 L60 30" fill="none" stroke="#8a8f96" strokeWidth="3" strokeLinecap="round" />
                        <path d="M60 30 L8 54 Q4 56 8 57 L112 57 Q116 56 112 54 Z" fill="#9a6b43" />
                    </svg>
                </div>
                <div className="spin-obj">
                    {views.map((v, i) => {
                        const rot = a - v.base
                        const op = v.card ? 1 : opacityOf(i)
                        return (
                            <img
                                key={v.key}
                                src={v.src}
                                alt=""
                                draggable={false}
                                className={`spin-face ${v.card ? "card" : ""}`}
                                style={{
                                    transform: `rotateY(${rot}deg)${v.mirror ? " scaleX(-1)" : ""}`,
                                    opacity: op,
                                    zIndex: v.card ? undefined : i === top1 ? 1 : i === top2 ? 2 : 0,
                                }}
                            />
                        )
                    })}
                </div>
                <div className="spin-shadow" style={{ transform: `translateX(-50%) scaleX(${shadow})` }} />
                <span className="spin-hint">{auto ? "Drag to rotate" : label}</span>
            </div>
            <div className="spin-controls">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => snap(0)}>Front</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => snap(90)}>Side</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => snap(180)}>Back</button>
                <span className="grow" />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAuto((x) => !x)}>
                    {auto ? "Pause" : "Auto-rotate"}
                </button>
            </div>
            {!side && <p className="small muted mt-2">Upload a Side image for this colour for a full 3D turn.</p>}
        </div>
    )
}

/** All colourways of one style hanging on the clothing rail (lift one to see front and back). */
export function ColourRail({ product, height = 560 }: { product: Rec; height?: number }) {
    const items = useMemo(
        (): RailItem[] =>
            (product.colours || [])
                .map((c: Rec) => ({ c, v: viewsOf(c.images) }))
                .filter(({ v }: { v: ReturnType<typeof viewsOf> }) => v.front)
                .slice(0, 16)
                .map(({ c, v }: { c: Rec; v: ReturnType<typeof viewsOf> }) => ({
                    id: `c-${c.id}`,
                    name: product.name,
                    kind: railKind(product.garment_kind),
                    color: c.hex || "#e8e4da",
                    tag: c.code || product.style_number,
                    description: [product.style_number, c.name].filter(Boolean).join(" · "),
                    details: (product.fabrics || []).slice(0, 3).map((f: Rec) => f.name).filter(Boolean).concat(product.fabrics?.length ? [] : [product.style_number]),
                    image: v.front,
                    backImage: v.back || v.front,
                    sideImage: v.side || v.front,
                })),
        [product]
    )
    if (!items.length) return <div className="spin-empty muted">Upload a front image for at least one colour to hang this style on the rail.</div>
    return (
        <div className="colour-rail" style={{ height }}>
            <ProductRail
                autoplay={items.length > 1}
                interval={3600}
                theme="light"
                hanger="wood"
                eyebrow=""
                heading=""
                caption=""
                buttonText=""
                items={items}
                labels={{ back: "Back", close: "Close", front: "Front", show: "Show" }}
                style={{ width: "100%", height: "100%" }}
            />
        </div>
    )
}
