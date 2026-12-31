// Admin API root. Every route requires a signed-in staff user; each module checks its own permissions.
import { Router } from "express"
import { requireStaff } from "../../lib/auth.ts"
import dashboard from "./dashboard.ts"
import categories from "./categories.ts"
import library from "./library.ts"
import products from "./products.ts"
import buyers from "./buyers.ts"
import orders from "./orders.ts"
import content from "./content.ts"
import users from "./users.ts"
import engagement from "./engagement.ts"
import documents from "./documents.ts"
import system from "./system.ts"

const r = Router()
r.use(requireStaff)
r.use(dashboard)
r.use("/categories", categories)
r.use(library)
r.use("/products", products)
r.use("/buyers", buyers)
r.use("/orders", orders)
r.use(content)
r.use(users)
r.use(engagement)
r.use(documents)
r.use(system)
export default r
