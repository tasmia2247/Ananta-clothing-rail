// CSS custom properties (style={{ "--gap": 12 }}) are allowed on every element.
import "react"

declare module "react" {
    interface CSSProperties {
        [key: `--${string}`]: string | number | undefined
    }
}
