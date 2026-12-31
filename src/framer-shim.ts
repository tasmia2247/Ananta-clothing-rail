// Minimal stand-in for the "framer" package outside the Framer editor.
// Property controls only matter inside Framer, so they are recorded and ignored.
export const ControlType: Record<string, string> = new Proxy({}, { get: (_, key) => String(key) })
export function addPropertyControls(component: { propertyControls?: unknown }, controls: unknown) {
  component.propertyControls = controls
}
