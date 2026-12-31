// Draws flat technical sketches of garments as PNG files (no native dependencies).
// Used only to seed the catalog with one real image file per colour and view, so that
// colour switching works with genuine per-colour uploads. Admins replace them with photos.
import zlib from "node:zlib"

export const ART_W = 600
export const ART_H = 930

/** An RGB colour, 0-255 per channel. */
type Rgb = number[]
/** A 2D point. */
type Pt = [number, number]
/** A list of closed polygons (subpaths). */
type Shape = Pt[][]

// ---------- PNG encoding ----------
function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, "ascii"), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
}
export function encodePNG(width: number, height: number, rgba: Buffer): Buffer {
    const raw = Buffer.alloc((width * 4 + 1) * height)
    for (let y = 0; y < height; y++) {
        raw[y * (width * 4 + 1)] = 0
        rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
    }
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(width, 0)
    ihdr.writeUInt32BE(height, 4)
    ihdr[8] = 8
    ihdr[9] = 6
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", ihdr),
        chunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
        chunk("IEND", Buffer.alloc(0)),
    ])
}

// ---------- colour helpers ----------
export function hexToRgb(hex: string): Rgb {
    const h = hex.replace("#", "")
    const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const lum = ([r, g, b]: Rgb): number => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v + (b[i] - v) * t))

// ---------- raster canvas ----------
class Canvas {
    w: number
    h: number
    px: Buffer
    cov: Float32Array
    atop: boolean
    constructor(w: number, h: number) {
        this.w = w
        this.h = h
        this.px = Buffer.alloc(w * h * 4)
        this.cov = new Float32Array(w)
        this.atop = false
    }
    fill(subpaths: Shape, rgb: Rgb, alpha = 1): void {
        const edges: [number, number, number, number, number][] = []
        let minY = Infinity,
            maxY = -Infinity,
            minX = Infinity,
            maxX = -Infinity
        for (const pts of subpaths) {
            for (let i = 0; i < pts.length; i++) {
                const [x0, y0] = pts[i]
                const [x1, y1] = pts[(i + 1) % pts.length]
                if (y0 === y1) continue
                edges.push(y0 < y1 ? [x0, y0, x1, y1, 1] : [x1, y1, x0, y0, -1])
                minY = Math.min(minY, y0, y1)
                maxY = Math.max(maxY, y0, y1)
                minX = Math.min(minX, x0, x1)
                maxX = Math.max(maxX, x0, x1)
            }
        }
        if (!edges.length) return
        const y0 = Math.max(0, Math.floor(minY)),
            y1 = Math.min(this.h - 1, Math.ceil(maxY))
        const xa = Math.max(0, Math.floor(minX)),
            xb = Math.min(this.w - 1, Math.ceil(maxX))
        const cov = this.cov
        const SUB = 4
        const xs: [number, number][] = []
        for (let y = y0; y <= y1; y++) {
            cov.fill(0, xa, xb + 1)
            for (let s = 0; s < SUB; s++) {
                const sy = y + (s + 0.5) / SUB
                xs.length = 0
                for (const e of edges) {
                    if (sy >= e[1] && sy < e[3]) xs.push([e[0] + ((sy - e[1]) * (e[2] - e[0])) / (e[3] - e[1]), e[4]])
                }
                if (!xs.length) continue
                xs.sort((a, b) => a[0] - b[0])
                let wind = 0
                for (let i = 0; i < xs.length - 1; i++) {
                    wind += xs[i][1]
                    if (wind !== 0) this._span(xs[i][0], xs[i + 1][0], 1 / SUB)
                }
            }
            const row = y * this.w * 4
            for (let x = xa; x <= xb; x++) {
                const i = row + x * 4
                const da = this.px[i + 3] / 255
                const c = Math.min(1, cov[x]) * alpha * (this.atop ? da : 1)
                if (c <= 0.002) continue
                const oa = c + da * (1 - c)
                for (let k = 0; k < 3; k++) {
                    this.px[i + k] = Math.round((rgb[k] * c + this.px[i + k] * da * (1 - c)) / oa)
                }
                this.px[i + 3] = Math.round(oa * 255)
            }
        }
    }
    _span(a: number, b: number, w: number): void {
        a = Math.max(0, a)
        b = Math.min(this.w, b)
        if (b <= a) return
        const ia = Math.floor(a),
            ib = Math.floor(b)
        const cov = this.cov
        if (ia === ib) {
            cov[ia] += (b - a) * w
            return
        }
        cov[ia] += (ia + 1 - a) * w
        for (let i = ia + 1; i < ib; i++) cov[i] += w
        if (ib < this.w) cov[ib] += (b - ib) * w
    }
    png(): Buffer {
        return encodePNG(this.w, this.h, this.px)
    }
}

// ---------- path helpers ----------
class Path {
    subs: Shape
    cur: Pt[] | null
    constructor() {
        this.subs = []
        this.cur = null
    }
    M(x: number, y: number): this {
        this.cur = [[x, y]]
        this.subs.push(this.cur)
        return this
    }
    L(x: number, y: number): this {
        this.cur!.push([x, y])
        return this
    }
    Q(cx: number, cy: number, x: number, y: number, n = 14): this {
        const cur = this.cur!
        const [sx, sy] = cur[cur.length - 1]
        for (let i = 1; i <= n; i++) {
            const t = i / n
            const u = 1 - t
            cur.push([u * u * sx + 2 * u * t * cx + t * t * x, u * u * sy + 2 * u * t * cy + t * t * y])
        }
        return this
    }
    get p(): Shape {
        return this.subs
    }
}
const circle = (cx: number, cy: number, r: number, n = 28): Shape => [
    Array.from({ length: n }, (_, i): Pt => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)]),
]
function line(x0: number, y0: number, x1: number, y1: number, w: number): Shape {
    const dx = x1 - x0,
        dy = y1 - y0
    const len = Math.hypot(dx, dy) || 1
    const nx = (-dy / len) * (w / 2),
        ny = (dx / len) * (w / 2)
    return [
        [
            [x0 + nx, y0 + ny],
            [x1 + nx, y1 + ny],
            [x1 - nx, y1 - ny],
            [x0 - nx, y0 - ny],
        ],
    ]
}
/** Polyline as dashed or solid stroke. */
function stroke(points: Pt[], w: number, dash = 0, gap = 0): Shape {
    const out: Shape = []
    for (let i = 0; i < points.length - 1; i++) {
        const [x0, y0] = points[i],
            [x1, y1] = points[i + 1]
        if (!dash) {
            out.push(...line(x0, y0, x1, y1, w))
            continue
        }
        const len = Math.hypot(x1 - x0, y1 - y0)
        for (let d = 0; d < len; d += dash + gap) {
            const e = Math.min(len, d + dash)
            out.push(...line(x0 + ((x1 - x0) * d) / len, y0 + ((y1 - y0) * d) / len, x0 + ((x1 - x0) * e) / len, y0 + ((y1 - y0) * e) / len, w))
        }
    }
    return out
}
const quadPts = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, n = 16): Pt[] =>
    Array.from({ length: n + 1 }, (_, i): Pt => {
        const t = i / n,
            u = 1 - t
        return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]
    })

// ---------- palette per garment colour ----------
interface Palette {
    base: Rgb
    shade: Rgb
    deep: Rgb
    light: Rgb
    line: Rgb
    stitch: Rgb
    button: Rgb
    metal: Rgb
}
function palette(hex: string, denim: boolean): Palette {
    const base = hexToRgb(hex)
    const L = lum(base)
    return {
        base,
        shade: mix(base, [0, 0, 0], L < 0.15 ? 0.22 : 0.09),
        deep: mix(base, [0, 0, 0], L < 0.15 ? 0.4 : 0.22),
        light: mix(base, [255, 255, 255], L < 0.15 ? 0.06 : 0.07),
        line: L < 0.2 ? mix(base, [255, 255, 255], 0.28) : mix(base, [0, 0, 0], 0.38),
        stitch: denim ? [201, 140, 64] : L < 0.2 ? mix(base, [255, 255, 255], 0.35) : mix(base, [0, 0, 0], 0.3),
        button: L > 0.75 ? [235, 232, 225] : L < 0.2 ? [60, 60, 62] : mix(base, [255, 255, 255], 0.55),
        metal: [176, 122, 64],
    }
}

// ---------- garments ----------
interface TopOptions {
    boxy?: number
    hem?: number
    shirttail?: boolean
}
function topBody(c: Canvas, k: Palette, view: string, longSleeve: boolean, opt: TopOptions = {}) {
    const boxy = opt.boxy || 0
    const hem = opt.hem ?? 800
    const L = 165 - boxy,
        R = 435 + boxy
    const body = new Path()
    body.M(248, 102).Q(300, view === "back" ? 112 : 110, 352, 102)
    body.L(452 + boxy, 128)
    if (longSleeve) {
        body.Q(500 + boxy, 170, 516 + boxy, 300).L(548 + boxy, 640).L(486 + boxy, 652).L(452 + boxy, 380).L(R, 268)
    } else {
        body.Q(500 + boxy, 165, 532 + boxy, 260).L(476 + boxy, 300).L(R, 250)
    }
    if (opt.shirttail) body.L(R, hem - 30).Q(R - 40, hem + 18, 300, hem + 20).Q(L + 40, hem + 18, L, hem - 30)
    else body.L(R + 4, hem).L(L - 4, hem)
    if (longSleeve) body.L(L, 268).L(148 - boxy, 380).L(114 - boxy, 652).L(52 - boxy, 640).L(84 - boxy, 300).Q(100 - boxy, 170, 148 - boxy, 128)
    else body.L(L, 250).L(124 - boxy, 300).L(68 - boxy, 260).Q(100 - boxy, 165, 148 - boxy, 128)
    body.L(248, 102)
    c.fill(body.p, k.base)
    c.atop = true
    // side shading and sleeve shadows
    c.fill([[[L - 4, hem], [L + 26, hem], [L + 22, 260], [L, 255]]], k.shade, 0.55)
    c.fill([[[R + 4, hem], [R - 26, hem], [R - 22, 260], [R, 255]]], k.shade, 0.55)
    if (longSleeve) {
        c.fill([[[452 + boxy, 380], [486 + boxy, 652], [504 + boxy, 650], [464 + boxy, 380]]], k.shade, 0.7)
        c.fill([[[148 - boxy, 380], [114 - boxy, 652], [96 - boxy, 650], [136 - boxy, 380]]], k.shade, 0.7)
    }
    // soft centre highlight
    c.fill([[[270, 180], [330, 180], [345, hem - 40], [255, hem - 40]]], k.light, 0.16)
    // seams
    c.fill(stroke([[L, 250], [L + 4, hem - 4]], 2), k.line, 0.35)
    c.fill(stroke([[R, 250], [R - 4, hem - 4]], 2), k.line, 0.35)
    c.fill(stroke([[148 - boxy, 128], [L, 262]], 2), k.line, 0.4)
    c.fill(stroke([[452 + boxy, 128], [R, 262]], 2), k.line, 0.4)
    if (!opt.shirttail) c.fill(stroke([[L, hem - 22], [R, hem - 22]], 2, 7, 5), k.stitch, 0.7)
    c.atop = false
    return { L, R, hem }
}

function neckRib(c: Canvas, k: Palette, view: string): void {
    const inner = new Path()
    if (view === "back") {
        inner.M(250, 103).Q(300, 113, 350, 103).Q(300, 126, 250, 103)
        c.fill(inner.p, k.deep, 0.9)
        c.fill(stroke(quadPts(248, 103, 300, 132, 352, 103), 9), k.shade)
        return
    }
    inner.M(250, 103).Q(300, 112, 350, 103).Q(300, 170, 250, 103)
    c.fill(inner.p, k.deep)
    c.fill(stroke(quadPts(246, 102, 300, 182, 354, 102), 12), k.shade)
    c.fill(stroke(quadPts(244, 108, 300, 192, 356, 108), 1.6, 6, 4), k.stitch, 0.8)
}

function drawTee(c: Canvas, k: Palette, view: string, opt: TopOptions): void {
    topBody(c, k, view, false, { hem: 720, ...opt })
    neckRib(c, k, view)
    // sleeve hems
    c.fill(stroke([[476, 300], [532, 260]], 2, 7, 5), k.stitch, 0.7)
    c.fill(stroke([[124, 300], [68, 260]], 2, 7, 5), k.stitch, 0.7)
}

function drawPolo(c: Canvas, k: Palette, view: string): void {
    topBody(c, k, view, false, { hem: 720 })
    c.fill(stroke([[470, 292], [526, 252]], 14), k.shade)
    c.fill(stroke([[130, 292], [74, 252]], 14), k.shade)
    if (view === "back") {
        const col = new Path().M(244, 100).Q(300, 80, 356, 100).L(360, 128).Q(300, 116, 240, 128).L(244, 100)
        c.fill(col.p, k.shade)
        c.fill(stroke(quadPts(240, 128, 300, 116, 360, 128), 2), k.line, 0.5)
        return
    }
    c.fill([[[278, 112], [322, 112], [322, 290], [278, 290]]], k.base)
    c.fill(stroke([[278, 112], [278, 290], [322, 290], [322, 112]], 2), k.line, 0.5)
    for (const y of [160, 210, 258]) c.fill(circle(300, y, 7), k.button)
    const left = new Path().M(248, 100).Q(262, 150, 300, 172).L(262, 196).Q(232, 150, 236, 104).L(248, 100)
    const right = new Path().M(352, 100).Q(338, 150, 300, 172).L(338, 196).Q(368, 150, 364, 104).L(352, 100)
    c.fill(left.p, k.light)
    c.fill(right.p, k.light)
    c.fill(stroke([[248, 100], [300, 172], [352, 100]], 2), k.line, 0.45)
}

function drawShirt(c: Canvas, k: Palette, view: string): void {
    topBody(c, k, view, true, { shirttail: true, hem: 730 })
    // cuffs
    c.fill([[[486, 652], [548, 640], [543, 600], [482, 610]]], k.light, 0.5)
    c.fill([[[114, 652], [52, 640], [57, 600], [118, 610]]], k.light, 0.5)
    c.fill(stroke([[482, 610], [543, 600]], 2), k.line, 0.5)
    c.fill(stroke([[118, 610], [57, 600]], 2), k.line, 0.5)
    if (view === "back") {
        c.fill(stroke(quadPts(152, 190, 300, 210, 448, 190), 2), k.line, 0.5)
        c.fill(stroke([[300, 205], [300, 260]], 2), k.line, 0.4)
        c.fill(new Path().M(246, 98).Q(300, 84, 354, 98).L(358, 122).Q(300, 110, 242, 122).L(246, 98).p, k.shade)
        return
    }
    c.fill([[[286, 150], [314, 150], [314, 750], [286, 750]]], k.light, 0.35)
    c.fill(stroke([[286, 150], [286, 748]], 1.6), k.line, 0.5)
    c.fill(stroke([[314, 150], [314, 748]], 1.6), k.line, 0.5)
    for (let y = 175; y < 730; y += 84) c.fill(circle(300, y, 6.5), k.button)
    // chest pocket
    c.fill(stroke([[340, 250], [400, 250], [400, 320], [370, 332], [340, 320], [340, 250]], 2), k.line, 0.55)
    // collar
    const left = new Path().M(246, 98).L(300, 150).L(258, 190).L(232, 108).L(246, 98)
    const right = new Path().M(354, 98).L(300, 150).L(342, 190).L(368, 108).L(354, 98)
    c.fill(new Path().M(246, 98).Q(300, 84, 354, 98).L(300, 150).L(246, 98).p, k.deep)
    c.fill(left.p, k.light)
    c.fill(right.p, k.light)
    c.fill(stroke([[232, 108], [258, 190], [300, 150], [342, 190], [368, 108]], 2), k.line, 0.55)
}

function drawSweat(c: Canvas, k: Palette, view: string, hood: boolean): void {
    topBody(c, k, view, true, { boxy: 8, hem: 770 })
    // rib cuffs and hem band
    c.fill([[[488, 652], [556, 640], [550, 606], [483, 616]]], k.shade, 0.8)
    c.fill([[[112, 652], [44, 640], [50, 606], [117, 616]]], k.shade, 0.8)
    c.fill([[[153, 770], [447, 770], [447, 722], [153, 722]]], k.shade, 0.75)
    for (let x = 160; x < 446; x += 10) c.fill(stroke([[x, 726], [x, 766]], 1.2), k.line, 0.18)
    if (hood) {
        if (view === "back") {
            const h = new Path().M(238, 104).Q(232, 40, 300, 30).Q(368, 40, 362, 104).Q(372, 200, 300, 250).Q(228, 200, 238, 104)
            c.fill(h.p, k.base)
            c.fill(stroke([[300, 34], [300, 248]], 2), k.line, 0.45)
            c.fill(new Path().M(300, 250).Q(240, 200, 240, 120).L(250, 120).Q(256, 190, 300, 236).p, k.shade, 0.5)
        } else {
            const h = new Path().M(232, 112).Q(220, 40, 300, 34).Q(380, 40, 368, 112).Q(340, 200, 300, 206).Q(260, 200, 232, 112)
            c.fill(h.p, k.base)
            const opening = new Path().M(252, 112).Q(252, 60, 300, 56).Q(348, 60, 348, 112).Q(330, 180, 300, 186).Q(270, 180, 252, 112)
            c.fill(opening.p, k.deep)
            c.fill(stroke([[276, 190], [270, 330]], 4), k.button)
            c.fill(stroke([[324, 190], [330, 330]], 4), k.button)
            // kangaroo pocket
            const pk = new Path().M(210, 520).L(390, 520).L(430, 700).L(170, 700).L(210, 520)
            c.fill(pk.p, k.shade, 0.35)
            c.fill(stroke([[210, 520], [390, 520], [430, 700]], 2), k.line, 0.5)
            c.fill(stroke([[210, 520], [170, 700]], 2), k.line, 0.5)
        }
    } else neckRib(c, k, view)
}

function drawJacket(c: Canvas, k: Palette, view: string, denim: boolean): void {
    topBody(c, k, view, true, { boxy: 14, hem: 760 })
    c.fill([[[150, 760], [450, 760], [450, 720], [150, 720]]], k.shade, 0.7)
    c.fill(stroke([[150, 740], [450, 740]], 2, 7, 5), k.stitch, 0.8)
    c.fill([[[494, 652], [562, 640], [557, 604], [488, 614]]], k.shade, 0.7)
    c.fill([[[106, 652], [38, 640], [43, 604], [112, 614]]], k.shade, 0.7)
    if (view === "back") {
        c.fill(stroke(quadPts(146, 230, 300, 260, 454, 230), 2.4), k.stitch, 0.8)
        c.fill(new Path().M(240, 100).Q(300, 86, 360, 100).L(364, 130).Q(300, 118, 236, 130).L(240, 100).p, k.shade)
        if (denim) {
            c.fill(stroke([[200, 250], [200, 700]], 2, 7, 5), k.stitch, 0.7)
            c.fill(stroke([[400, 250], [400, 700]], 2, 7, 5), k.stitch, 0.7)
        }
        return
    }
    // collar
    c.fill(new Path().M(240, 100).Q(300, 86, 360, 100).L(300, 160).L(240, 100).p, k.deep)
    c.fill(new Path().M(240, 100).L(300, 160).L(248, 210).L(214, 112).L(240, 100).p, k.light)
    c.fill(new Path().M(360, 100).L(300, 160).L(352, 210).L(386, 112).L(360, 100).p, k.light)
    if (denim) {
        c.fill(stroke([[300, 160], [300, 720]], 2), k.line, 0.5)
        for (let y = 200; y < 700; y += 90) c.fill(circle(318, y, 7), k.metal)
        for (const s of [-1, 1]) {
            const x0 = 300 + s * 40,
                x1 = 300 + s * 130
            c.fill(stroke([[x0, 250], [x1, 250], [x1, 330], [(x0 + x1) / 2, 345], [x0, 330], [x0, 250]], 2, 7, 5), k.stitch, 0.85)
            c.fill(stroke([[x0, 270], [x1, 270]], 2, 7, 5), k.stitch, 0.85)
            c.fill(stroke([[300 + s * 30, 360], [300 + s * 30, 700]], 2, 7, 5), k.stitch, 0.7)
        }
    } else {
        c.fill(stroke([[300, 160], [300, 760]], 5), k.deep)
        c.fill(stroke([[300, 160], [300, 760]], 2, 3, 3), k.button, 0.9)
        c.fill([[[296, 160], [304, 160], [304, 182], [296, 182]]], k.button)
        for (const s of [-1, 1]) c.fill(stroke([[300 + s * 70, 470], [300 + s * 120, 600]], 6), k.deep, 0.8)
    }
}

interface PantsOptions {
    shorts?: boolean
    wide?: number
    cargo?: boolean
    jogger?: boolean
    denim?: boolean
}
function drawPants(c: Canvas, k: Palette, view: string, opt: PantsOptions): void {
    const { shorts, wide = 0, cargo, jogger, denim } = opt
    const hem = shorts ? 470 : 880
    const crotch = shorts ? 360 : 400
    const legOut = shorts ? 8 : -4 - wide
    const legIn = shorts ? 4 : 8
    const p = new Path()
    p.M(175, 88).L(425, 88).L(428, 128).Q(446, 230, 440, 320).L(426 - legOut, hem).L(312 + legIn, hem).L(302, crotch)
    p.L(298, crotch).L(288 - legIn, hem).L(174 + legOut, hem).L(160, 320).Q(154, 230, 172, 128).L(175, 88)
    c.fill(p.p, k.base)
    c.atop = true
    // leg shading
    c.fill([[[302, crotch], [312 + legIn, hem], [332 + legIn, hem], [318, crotch + 10]]], k.shade, 0.6)
    c.fill([[[298, crotch], [288 - legIn, hem], [268 - legIn, hem], [282, crotch + 10]]], k.shade, 0.6)
    c.fill([[[160, 320], [174 + legOut, hem], [196 + legOut, hem], [182, 320]]], k.shade, 0.45)
    c.fill([[[440, 320], [426 - legOut, hem], [404 - legOut, hem], [418, 320]]], k.shade, 0.45)
    c.fill([[[230, 180], [262, 180], [248, hem - 20], [222, hem - 20]]], k.light, 0.18)
    c.fill([[[338, 180], [370, 180], [378, hem - 20], [352, hem - 20]]], k.light, 0.18)
    c.atop = false
    // waistband
    c.fill([[[175, 88], [425, 88], [428, 128], [172, 128]]], jogger ? k.shade : k.base)
    c.fill(stroke([[172, 128], [428, 128]], 2), k.line, 0.5)
    c.fill(stroke([[176, 96], [424, 96]], 1.6, 6, 4), k.stitch, 0.8)
    c.fill(stroke([[174, 120], [426, 120]], 1.6, 6, 4), k.stitch, 0.8)
    // hems
    if (jogger) {
        c.fill([[[174 + legOut, hem], [288 - legIn, hem], [287 - legIn, hem - 40], [176 + legOut, hem - 40]]], k.shade, 0.8)
        c.fill([[[312 + legIn, hem], [426 - legOut, hem], [424 - legOut, hem - 40], [313 + legIn, hem - 40]]], k.shade, 0.8)
    } else {
        c.fill(stroke([[176 + legOut, hem - 18], [287 - legIn, hem - 18]], 1.6, 6, 4), k.stitch, 0.8)
        c.fill(stroke([[313 + legIn, hem - 18], [424 - legOut, hem - 18]], 1.6, 6, 4), k.stitch, 0.8)
    }
    // belt loops
    if (!jogger) for (const x of [200, 255, 345, 400]) c.fill([[[x - 5, 84], [x + 5, 84], [x + 5, 132], [x - 5, 132]]], k.shade)
    if (view === "back") {
        c.fill(stroke([[300, 128], [300, crotch]], 2), k.line, 0.5)
        if (denim) c.fill(stroke([[172, 175], [300, 205], [428, 175]], 2, 6, 4), k.stitch, 0.85)
        if (!jogger) {
            for (const s of [-1, 1]) {
                const cx = 300 + s * 70
                const pk: Pt[] = [[cx - 46, 220], [cx + 46, 220], [cx + 42, 310], [cx, 330], [cx - 42, 310], [cx - 46, 220]]
                c.fill([pk], k.shade, 0.25)
                c.fill(stroke(pk, 2, denim ? 6 : 0, denim ? 4 : 0), denim ? k.stitch : k.line, 0.8)
                if (denim) c.fill(stroke(quadPts(cx - 28, 260, cx, 290, cx + 28, 260), 2, 6, 4), k.stitch, 0.8)
            }
        }
    } else {
        // fly and pockets
        if (!jogger) {
            c.fill(stroke([[300, 128], [300, crotch - 30]], 2), k.line, 0.5)
            c.fill(stroke([[326, 132], [326, crotch - 60], ...quadPts(326, crotch - 60, 326, crotch - 28, 302, crotch - 24).slice(1)], 2, denim ? 6 : 0, denim ? 4 : 0), denim ? k.stitch : k.line, 0.85)
            c.fill(circle(300, 108, 6), denim ? k.metal : k.button)
        } else {
            c.fill(stroke([[288, 128], [282, 230]], 4), k.button)
            c.fill(stroke([[312, 128], [318, 230]], 4), k.button)
        }
        c.fill(stroke(quadPts(178, 160, 236, 168, 250, 128), 2, denim ? 6 : 0, denim ? 4 : 0), denim ? k.stitch : k.line, 0.85)
        c.fill(stroke(quadPts(422, 160, 364, 168, 350, 128), 2, denim ? 6 : 0, denim ? 4 : 0), denim ? k.stitch : k.line, 0.85)
        if (denim) {
            c.fill(stroke([[372, 132], [374, 168], [404, 166], [402, 132]], 1.6, 5, 3), k.stitch, 0.85)
            for (const [x, y] of [[250, 132], [350, 132], [180, 158], [420, 158]]) c.fill(circle(x, y, 4), k.metal)
        }
    }
    if (cargo) {
        for (const s of [-1, 1]) {
            const x = s < 0 ? 168 : 432
            const pk: Pt[] = s < 0 ? [[x, 430], [x + 62, 430], [x + 66, 560], [x + 6, 560]] : [[x, 430], [x - 62, 430], [x - 66, 560], [x - 6, 560]]
            c.fill([pk], k.shade, 0.35)
            c.fill(stroke([...pk, pk[0]], 2), k.line, 0.6)
            const flap: Pt[] = s < 0 ? [[x - 2, 420], [x + 66, 420], [x + 66, 452], [x, 452]] : [[x + 2, 420], [x - 66, 420], [x - 66, 452], [x, 452]]
            c.fill([flap], k.base)
            c.fill(stroke([...flap, flap[0]], 2), k.line, 0.6)
        }
    }
}

/** Fabric close-up texture (detail view). */
function drawFabric(c: Canvas, k: Palette, texture: string): void {
    const W = c.w,
        H = c.h
    c.fill([[[0, 0], [W, 0], [W, H], [0, H]]], k.base)
    if (texture === "denim") {
        for (let d = -H; d < W + H; d += 9) c.fill(stroke([[d, 0], [d + H * 0.55, H]], 3), k.light, 0.35)
        for (let d = -H; d < W + H; d += 9) c.fill(stroke([[d + 4, 0], [d + 4 + H * 0.55, H]], 1.4), k.deep, 0.35)
    } else if (texture === "knit") {
        for (let y = 0; y < H; y += 14)
            for (let x = 0; x < W; x += 14) {
                c.fill(stroke([[x, y], [x + 7, y + 12], [x + 14, y]], 2.2), k.shade, 0.45)
            }
    } else {
        for (let x = 0; x < W; x += 6) c.fill(stroke([[x, 0], [x, H]], 1.4), k.shade, 0.3)
        for (let y = 0; y < H; y += 6) c.fill(stroke([[0, y], [W, y]], 1.4), k.light, 0.25)
    }
    // soft fold shadow
    c.fill([[[0, H * 0.62], [W, H * 0.5], [W, H * 0.58], [0, H * 0.7]]], k.deep, 0.18)
}

/** Side profile (garment seen edge-on, as it hangs on a rail). Drawn on a narrow canvas. */
export const SIDE_W = 180
function drawSide(c: Canvas, k: Palette, kind: string): void {
    const bottoms = ["jeans", "wide_jeans", "chino", "cargo", "jogger", "shorts", "denim_shorts"].includes(kind)
    const denim = ["jeans", "wide_jeans", "denim_shorts", "denim_jacket"].includes(kind)
    if (bottoms) {
        const shorts = kind === "shorts" || kind === "denim_shorts"
        const hem = shorts ? 470 : 880
        const flare = kind === "wide_jeans" ? 14 : kind === "cargo" ? 6 : 0
        const p = new Path()
        p.M(48, 88).L(132, 88).L(136, 128).Q(152, 250, 140, 380).L(128 + flare, hem).L(56 - flare, hem).L(46, 380).Q(36, 230, 44, 128).L(48, 88)
        c.fill(p.p, k.base)
        c.atop = true
        c.fill([[[112, 128], [140, 200], [140, 380], [128 + flare, hem], [104, hem], [116, 380]]], k.shade, 0.55)
        c.fill([[[52, 140], [70, 140], [66, hem - 10], [56 - flare + 4, hem - 10]]], k.light, 0.22)
        c.atop = false
        c.fill([[[48, 88], [132, 88], [136, 128], [44, 128]]], kind === "jogger" ? k.shade : k.base)
        c.fill(stroke([[44, 128], [136, 128]], 2), k.line, 0.5)
        c.fill(stroke([[50, 96], [130, 96]], 1.6, 6, 4), k.stitch, 0.8)
        c.fill(stroke([[80, 128], [74, hem - 6]], 1.4), k.line, 0.35)
        if (kind !== "jogger") for (const x of [62, 118]) c.fill([[[x - 5, 84], [x + 5, 84], [x + 5, 132], [x - 5, 132]]], k.shade)
        if (kind === "cargo") {
            c.fill([[[70, 430], [120, 430], [124, 560], [74, 560]]], k.shade, 0.4)
            c.fill(stroke([[70, 430], [120, 430], [124, 560], [74, 560], [70, 430]], 2), k.line, 0.6)
        }
        if (kind === "jogger") c.fill([[[56, hem], [128, hem], [126, hem - 40], [58, hem - 40]]], k.shade, 0.8)
        else c.fill(stroke([[58 - flare, hem - 18], [126 + flare, hem - 18]], 1.6, 6, 4), k.stitch, 0.8)
        if (denim) for (const [x, y] of [[60, 150]]) c.fill(circle(x, y, 4), k.metal)
        return
    }
    const longSleeve = ["shirt", "sweatshirt", "hoodie", "jacket", "denim_jacket"].includes(kind)
    const hem = kind === "jacket" || kind === "denim_jacket" ? 720 : kind === "shirt" ? 730 : kind === "tee" || kind === "polo" ? 720 : 760
    if (kind === "hoodie") {
        const hood = new Path()
        hood.M(96, 70).Q(150, 40, 160, 150).Q(158, 210, 128, 220).L(104, 150)
        c.fill(hood.p, k.shade)
    }
    const body = new Path()
    body.M(70, 96).Q(90, 86, 112, 96).L(128, 120).Q(140, 300, 142, hem).L(40, hem).Q(40, 300, 52, 120).L(70, 96)
    c.fill(body.p, k.base)
    c.atop = true
    c.fill([[[112, 110], [130, 130], [142, hem], [116, hem], [118, 300]]], k.shade, 0.5)
    c.fill([[[52, 130], [64, 130], [58, hem - 10], [44, hem - 10]]], k.light, 0.2)
    c.atop = false
    // collar / neck
    if (kind === "shirt" || kind === "polo" || kind === "denim_jacket" || kind === "jacket") {
        c.fill([[[64, 92], [116, 92], [122, 124], [94, 112], [60, 122]]], k.base)
        c.fill(stroke([[64, 92], [116, 92], [122, 124], [94, 112], [60, 122], [64, 92]], 1.6), k.line, 0.6)
    } else {
        c.fill(stroke(quadPts(70, 96, 90, 106, 112, 96), 5), k.shade, 0.9)
    }
    // sleeve hanging over the body
    const sl = new Path()
    if (longSleeve) sl.M(76, 112).Q(110, 110, 112, 160).L(118, 600).L(76, 606).L(70, 170).Q(66, 130, 76, 112)
    else sl.M(76, 112).Q(112, 110, 114, 160).L(118, 300).L(72, 306).L(68, 170).Q(64, 130, 76, 112)
    c.fill(sl.p, k.base)
    c.fill(stroke(longSleeve ? [[76, 112], [70, 170], [76, 606]] : [[76, 112], [68, 170], [72, 306]], 1.6), k.line, 0.45)
    c.fill(stroke(longSleeve ? [[112, 160], [118, 600]] : [[114, 160], [118, 300]], 1.6), k.line, 0.35)
    if (longSleeve) c.fill([[[76, 606], [118, 600], [119, 570], [76, 576]]], kind === "sweatshirt" || kind === "hoodie" ? k.shade : k.base)
    c.fill(stroke(longSleeve ? [[76, 578], [118, 572]] : [[72, 286], [118, 280]], 1.6, denim ? 6 : 0, denim ? 4 : 0), denim ? k.stitch : k.line, 0.6)
    // hem
    if (kind === "sweatshirt" || kind === "hoodie" || kind === "jacket") c.fill([[[40, hem], [142, hem], [141, hem - 34], [41, hem - 34]]], k.shade, 0.8)
    else c.fill(stroke([[42, hem - 16], [140, hem - 16]], 1.6, denim ? 6 : 0, denim ? 4 : 0), denim ? k.stitch : k.line, 0.6)
    if (kind === "shirt" || kind === "polo" || kind === "denim_jacket" || kind === "jacket")
        for (let y = 160; y < (kind === "polo" ? 260 : hem - 40); y += kind === "jacket" ? 1000 : 90) c.fill(circle(46, y, 3.5), denim ? k.metal : k.button)
}

// ---------- 3D shading ----------
// Turns the flat drawing into a lit, volumetric render: a height field built from the distance to the
// silhouette edge (a stuffed, ghost-mannequin shape), plus hanging folds, lit from the upper left with a
// soft fabric sheen and a fine weave texture.
function hash2(x: number, y: number): number {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function vnoise(x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y)
    const xf = x - xi, yf = y - yi
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
    const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
/** Chamfer distance (px) from every inside pixel to the nearest outside pixel. */
function distanceField(A: Float32Array, w: number, h: number) {
    const INF = 1e9
    const d = new Float32Array(w * h)
    for (let i = 0; i < w * h; i++) d[i] = A[i] > 0.5 ? INF : 0
    const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x])
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const i = y * w + x
            if (!d[i]) continue
            d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414)
        }
    for (let y = h - 1; y >= 0; y--)
        for (let x = w - 1; x >= 0; x--) {
            const i = y * w + x
            if (!d[i]) continue
            d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414)
        }
    return d
}
function blur(src: Float32Array, w: number, h: number, r: number) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h)
    const n = 2 * r + 1
    for (let y = 0; y < h; y++) {
        let acc = 0
        for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))]
        for (let x = 0; x < w; x++) {
            tmp[y * w + x] = acc / n
            acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]
        }
    }
    for (let x = 0; x < w; x++) {
        let acc = 0
        for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]
        for (let y = 0; y < h; y++) {
            out[y * w + x] = acc / n
            acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]
        }
    }
    return out
}
/** Weave texture, as a brightness multiplier around 1. */
function weave(texture: string, x: number, y: number): number {
    const grain = (hash2(x, y) - 0.5) * 0.05
    if (texture === "denim") {
        const tw = Math.sin((x + y * 0.55) * 1.9) * 0.05
        const slub = (vnoise(x * 0.05, y * 0.9) - 0.5) * 0.12
        return 1 + tw + slub + grain
    }
    if (texture === "knit") return 1 + Math.sin(x * 1.3) * Math.abs(Math.sin(y * 0.65)) * 0.018 + grain * 0.6
    if (texture === "nylon") return 1 + grain * 0.4 + (vnoise(x * 0.02, y * 0.02) - 0.5) * 0.03
    return 1 + (Math.sin(x * 2.1) + Math.sin(y * 2.1)) * 0.018 + grain
}
interface ShadeOptions {
    radius?: number
    fold?: number
    texture?: string
    sheen?: number
    flat?: boolean
}
function shade3D(c: Canvas, k: Palette, { radius = 44, fold = 2.4, texture = "woven", sheen = 0.1, flat = false }: ShadeOptions = {}): void {
    const { w, h, px } = c
    const N = w * h
    const A = new Float32Array(N)
    for (let i = 0; i < N; i++) A[i] = px[i * 4 + 3] / 255
    // Seam lines (drawn in the line colour) act as edges, so sleeves, pockets and panels each get their own volume.
    const S = new Float32Array(N)
    const [lr, lg, lb] = k.line
    for (let i = 0; i < N; i++) {
        const o = i * 4
        const near = Math.abs(px[o] - lr) + Math.abs(px[o + 1] - lg) + Math.abs(px[o + 2] - lb) < 30
        S[i] = A[i] > 0.5 && !near ? 1 : 0
    }
    const dist = flat ? null : distanceField(S, w, h)
    let H = new Float32Array(N)
    for (let y = 0; y < h; y++) {
        const hang = 0.35 + 0.65 * (y / h)
        for (let x = 0; x < w; x++) {
            const i = y * w + x
            if (A[i] <= 0) continue
            let v = 0
            if (!flat) {
                const t = Math.min(dist![i], radius) / radius
                v = radius * 0.85 * Math.sqrt(1 - (1 - t) * (1 - t))
            }
            // hanging folds: mostly vertical, wandering, stronger towards the hem
            const wander = vnoise(x * 0.01, y * 0.0035) * 5 + vnoise(x * 0.03, y * 0.01) * 1.5
            const f = Math.sin(x * 0.07 + wander) * 0.7 + Math.sin(x * 0.16 + wander * 1.6) * 0.3
            const edge = flat ? 1 : Math.min(1, dist![i] / 10)
            v += f * fold * hang * hang * edge * 3
            H[i] = v
        }
    }
    H = blur(blur(H, w, h, 3), w, h, 2)
    const L = [-0.42, -0.58, 0.7]
    const ll = Math.hypot(...L)
    const lx = L[0] / ll, ly = L[1] / ll, lz = L[2] / ll
    const hx = lx, hy = ly, hz = lz + 1
    const hl = Math.hypot(hx, hy, hz)
    const dark = (0.2126 * k.base[0] + 0.7152 * k.base[1] + 0.0722 * k.base[2]) / 255 < 0.18
    const flatDiffuse = lz
    for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x
            if (A[i] <= 0) continue
            const nx = -(H[i + 1] - H[i - 1]) * 0.5
            const ny = -(H[i + w] - H[i - w]) * 0.5
            const nl = Math.hypot(nx, ny, 1)
            const dif = Math.max(0, (nx * lx + ny * ly + lz) / nl)
            const nh = Math.max(0, (nx * hx + ny * hy + hz) / (nl * hl))
            // occlusion in creases: concave spots (height below its neighbourhood) get darker
            const cav = Math.max(0, (H[i - 1] + H[i + 1] + H[i - w] + H[i + w]) / 4 - H[i])
            let s = 0.4 + 0.6 * (dif / flatDiffuse) - Math.min(0.14, cav * 0.3)
            s *= weave(texture, x, y)
            const spec = Math.pow(nh, 24) * sheen * (dark ? 1.8 : 1)
            const lift = dark ? 14 * dif : 0
            const o = i * 4
            for (let ch = 0; ch < 3; ch++) px[o + ch] = Math.max(0, Math.min(255, Math.round(px[o + ch] * s + lift + spec * 255)))
        }
}

export const GARMENT_KINDS = ["tee", "polo", "shirt", "sweatshirt", "hoodie", "jacket", "denim_jacket", "jeans", "wide_jeans", "chino", "cargo", "jogger", "shorts", "denim_shorts"]

const TEXTURE_OF: Record<string, string> = {
    jeans: "denim", wide_jeans: "denim", denim_shorts: "denim", denim_jacket: "denim",
    tee: "knit", polo: "knit", sweatshirt: "knit", hoodie: "knit", jogger: "knit",
    jacket: "nylon",
}
const BOTTOMS = ["jeans", "wide_jeans", "chino", "cargo", "jogger", "shorts", "denim_shorts"]

/** Render one garment image, lit in 3D. view: front | back | side | detail. */
export function renderGarment(kind: string, hex: string, view = "front", width = ART_W, height = ART_H): Buffer {
    const denim = ["jeans", "wide_jeans", "denim_shorts", "denim_jacket"].includes(kind)
    const k = palette(hex, denim)
    const texture = TEXTURE_OF[kind] || "woven"
    const sheen = texture === "nylon" ? 0.32 : texture === "denim" ? 0.06 : texture === "knit" ? 0.08 : 0.12
    if (view === "side") {
        const sc = new Canvas(SIDE_W, height)
        drawSide(sc, k, kind)
        shade3D(sc, k, { radius: 30, fold: 1.4, texture, sheen })
        return sc.png()
    }
    const c = new Canvas(width, height)
    if (view === "detail") {
        drawFabric(c, k, denim ? "denim" : texture === "knit" ? "knit" : "woven")
        shade3D(c, k, { flat: true, fold: 3.2, texture: denim ? "denim" : texture, sheen })
        return c.png()
    }
    switch (kind) {
        case "tee": drawTee(c, k, view, {}); break
        case "polo": drawPolo(c, k, view); break
        case "shirt": drawShirt(c, k, view); break
        case "sweatshirt": drawSweat(c, k, view, false); break
        case "hoodie": drawSweat(c, k, view, true); break
        case "jacket": drawJacket(c, k, view, false); break
        case "denim_jacket": drawJacket(c, k, view, true); break
        case "jeans": drawPants(c, k, view, { denim: true }); break
        case "wide_jeans": drawPants(c, k, view, { denim: true, wide: 30 }); break
        case "chino": drawPants(c, k, view, {}); break
        case "cargo": drawPants(c, k, view, { cargo: true, wide: 10 }); break
        case "jogger": drawPants(c, k, view, { jogger: true }); break
        case "shorts": drawPants(c, k, view, { shorts: true }); break
        case "denim_shorts": drawPants(c, k, view, { shorts: true, denim: true }); break
        default: drawTee(c, k, view, {})
    }
    shade3D(c, k, { radius: BOTTOMS.includes(kind) ? 34 : 40, fold: BOTTOMS.includes(kind) ? 1.8 : 1.3, texture, sheen })
    return c.png()
}

/** Small square swatch with a fabric texture, for colour/fabric master records. */
export function renderSwatch(hex: string, texture = "woven", size = 160): Buffer {
    const k = palette(hex, texture === "denim")
    const c = new Canvas(size, size)
    drawFabric(c, k, texture)
    shade3D(c, k, { flat: true, fold: 1.6, texture, sheen: 0.06 })
    return c.png()
}
