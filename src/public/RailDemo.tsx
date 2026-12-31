import ProductRail, { type RailItem } from "../components/ProductRail.tsx"

// Same settings the published Framer demo (clothing-rail.framer.website) uses.
const items: RailItem[] = [
    { color: "rgb(239, 235, 226)", description: "240 gsm organic cotton with a tonal DHxWHY embroidery on the chest.", details: [], id: "default-item-0", kind: "tee", name: "Heavyweight tee · Bone", tag: "$48" },
    { color: "rgb(16, 18, 20)", description: "Black tee with the CCgather wordmark printed front and back.", details: [], id: "default-item-1", kind: "tee", name: "Graphic tee · CCgather", tag: "$52" },
    { color: "rgb(163, 211, 235)", description: "Pale sky oxford with a button-down collar and a tiny Maestiq embroidery.", details: [], id: "default-item-2", kind: "shirt", name: "Oxford shirt · Sky", tag: "$74" },
    { color: "rgb(117, 129, 81)", description: "Chunky olive wool cardigan with wooden buttons and ribbed trims.", details: [], id: "default-item-3", kind: "knit", name: "Knit cardigan · Olive", tag: "$96" },
    { color: "rgb(160, 165, 171)", description: "Heather fleece hoodie with the Maestiq wordmark across the chest.", details: [], id: "default-item-4", kind: "hoodie", name: "Hoodie · Maestiq", tag: "$88" },
    { color: "rgb(204, 178, 224)", description: "Muted lilac fleece crewneck with a raised DHxWHY puff print.", details: [], id: "default-item-5", kind: "knit", name: "Crewneck sweatshirt · Lilac", tag: "$78" },
    { color: "rgb(24, 91, 55)", description: "Forest piqué polo with a bone CCgather embroidery on the chest.", details: [], id: "default-item-6", kind: "tee", name: "Piqué polo · Forest", tag: "$62" },
    { color: "rgb(176, 81, 57)", description: "Dusty brick henley with a three-button placket, worn in from day one.", details: [], id: "default-item-7", kind: "knit", name: "Henley · Brick", tag: "$56" },
    { color: "rgb(228, 223, 211)", description: "Classic ink-and-bone Breton stripe with a boat neck.", details: [], id: "default-item-8", kind: "knit", name: "Breton long sleeve", tag: "$58" },
    { color: "rgb(222, 156, 49)", description: "Boxy ochre tee with a small chest mark and a large CCgather back print.", details: [], id: "default-item-9", kind: "tee", name: "Oversized tee · CCgather", tag: "$52" },
]

/** The original Clothing Rail demo, kept unchanged at /demo/rail. */
export default function RailDemo() {
    return (
        <div style={{ width: "100%", height: "100vh", minHeight: 820 }}>
            <ProductRail
                autoplay
                interval={2600}
                theme="light"
                hanger="none"
                eyebrow="New season · Ten pieces on the rail"
                heading="A clothing rail you can handle, right on the page."
                caption="Brush along the rail, slide a hanger, lift a piece to see the back."
                buttonText="Shop the edit"
                items={items}
                labels={{ back: "Back", close: "Close", front: "Front", show: "Show" }}
                style={{ width: "100%", height: "100%" }}
            />
        </div>
    )
}

