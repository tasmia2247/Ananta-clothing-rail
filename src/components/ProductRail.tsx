// Typed boundary for the vendored Framer "Clothing Rail" component (src/ProductRail.ts is minified and
// deliberately untyped). Import the rail from here so its props are checked.
import type { ComponentType, CSSProperties } from "react"
import ProductRailRaw from "../ProductRail.ts"

/** Hanger shapes the rail can draw when a piece has no image. */
export type RailKind = "tee" | "knit" | "hoodie" | "shirt" | "jacket" | "coat"

/** One piece hanging on the rail. */
export interface RailItem {
    id: string
    name: string
    kind: RailKind
    color: string
    tag?: string
    description?: string
    details?: string[]
    image?: string
    backImage?: string
    sideImage?: string
    link?: string
}

export interface RailLabels {
    front: string
    back: string
    close: string
    show: string
}

export interface RailProps {
    items?: RailItem[]
    eyebrow?: string
    heading?: string
    caption?: string
    buttonText?: string
    buttonLink?: string
    autoplay?: boolean
    interval?: number
    hanger?: "none" | "wood" | "wire"
    theme?: "light" | "dark"
    background?: string
    labels?: RailLabels
    style?: CSSProperties
}

const ProductRail = ProductRailRaw as ComponentType<RailProps>
export default ProductRail
