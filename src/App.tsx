import { Suspense, lazy, type ReactElement } from "react"
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom"
import { AuthProvider, RequireAuth } from "./lib/auth.tsx"
import { ConfirmProvider, Loading, ToastProvider, Empty } from "./components/ui.tsx"
import PublicLayout from "./layouts/PublicLayout.tsx"
import BuyerLayout from "./layouts/BuyerLayout.tsx"
import AdminLayout from "./layouts/AdminLayout.tsx"
import { APP, hrefFor, isLocal, ownerOf } from "./lib/apps.tsx"
import type { AppKind } from "./types.ts"

const L: typeof lazy = (f) => lazy(f)
// Public site & auth
const Home = L(() => import("./public/Home.tsx"))
const CollectionsOverview = L(() => import("./public/CollectionsOverview.tsx"))
const ContentPage = L(() => import("./public/ContentPage.tsx"))
const Contact = L(() => import("./public/Contact.tsx"))
const SharedCollection = L(() => import("./public/SharedCollection.tsx"))
const RailDemo = L(() => import("./public/RailDemo.tsx"))
const Login = L(() => import("./public/auth/Login.tsx"))
const Register = L(() => import("./public/auth/Register.tsx"))
const ForgotPassword = L(() => import("./public/auth/ForgotPassword.tsx"))
const ResetPassword = L(() => import("./public/auth/ResetPassword.tsx"))
const VerifyEmail = L(() => import("./public/auth/VerifyEmail.tsx"))
// Buyer portal
const BDashboard = L(() => import("./buyer/Dashboard.tsx"))
const BCatalog = L(() => import("./buyer/Catalog.tsx"))
const BProduct = L(() => import("./buyer/ProductDetail.tsx"))
const BCart = L(() => import("./buyer/Cart.tsx"))
const BOrders = L(() => import("./buyer/Orders.tsx"))
const BOrder = L(() => import("./buyer/OrderDetail.tsx"))
const BWishlist = L(() => import("./buyer/Wishlist.tsx"))
const BCollections = L(() => import("./buyer/Collections.tsx"))
const BCollection = L(() => import("./buyer/CollectionDetail.tsx"))
const BAccount = L(() => import("./buyer/Account.tsx"))
// Admin: catalog & configuration
const ADashboard = L(() => import("./admin/catalog/Dashboard.tsx"))
const AProducts = L(() => import("./admin/catalog/Products.tsx"))
const AProductEdit = L(() => import("./admin/catalog/ProductEdit.tsx"))
const ACategories = L(() => import("./admin/catalog/Categories.tsx"))
const AFabrics = L(() => import("./admin/catalog/Fabrics.tsx"))
const AColours = L(() => import("./admin/catalog/Colours.tsx"))
const AFabricAssign = L(() => import("./admin/catalog/FabricAssignment.tsx"))
const AColourAssign = L(() => import("./admin/catalog/ColourAssignment.tsx"))
const ASizeSets = L(() => import("./admin/catalog/SizeSets.tsx"))
// Admin: operations
const AOrders = L(() => import("./admin/ops/Orders.tsx"))
const AOrder = L(() => import("./admin/ops/OrderDetail.tsx"))
const ABuyers = L(() => import("./admin/ops/Buyers.tsx"))
const ABuyer = L(() => import("./admin/ops/BuyerDetail.tsx"))
const AWishlists = L(() => import("./admin/ops/Wishlists.tsx"))
const ABuyerCollections = L(() => import("./admin/ops/BuyerCollections.tsx"))
const ASharedLinks = L(() => import("./admin/ops/SharedLinks.tsx"))
const ATemplates = L(() => import("./admin/ops/Templates.tsx"))
const APdfHistory = L(() => import("./admin/ops/PdfHistory.tsx"))
const AContent = L(() => import("./admin/ops/Content.tsx"))
const AUsers = L(() => import("./admin/ops/Users.tsx"))
const ARoles = L(() => import("./admin/ops/Roles.tsx"))
const AActivity = L(() => import("./admin/ops/Activity.tsx"))
const ASettings = L(() => import("./admin/ops/Settings.tsx"))
const AAccount = L(() => import("./admin/ops/Account.tsx"))

const S = (perm: string | string[], el: ReactElement) => <RequireAuth kind="staff" perm={perm}>{el}</RequireAuth>
const has = (app: AppKind) => APP === "all" || APP === app

/** A page another app serves (website, portal or admin on its own port): go there; otherwise 404. */
function ElsewhereOrNotFound() {
    const loc = useLocation()
    const path = loc.pathname + loc.search + loc.hash
    if (!isLocal(loc.pathname)) {
        window.location.replace(hrefFor(path, ownerOf(loc.pathname)))
        return <Loading />
    }
    return <Empty title="Page not found">The page you are looking for does not exist.</Empty>
}

export default function App() {
    return (
        <BrowserRouter>
            <ToastProvider>
                <ConfirmProvider>
                    <AuthProvider>
                        <Suspense fallback={<Loading />}>
                            <Routes>
                                {has("site") && <Route path="/demo/rail" element={<RailDemo />} />}
                                <Route element={<PublicLayout />}>
                                    {has("site") && (
                                        <>
                                            <Route index element={<Home />} />
                                            <Route path="collections" element={<CollectionsOverview />} />
                                            <Route path="about" element={<ContentPage section="about" title="About Ananta" />} />
                                            <Route path="sustainability" element={<ContentPage section="sustainability" title="Sustainability" />} />
                                            <Route path="contact" element={<Contact />} />
                                            <Route path="shared/:token" element={<SharedCollection />} />
                                        </>
                                    )}
                                    {/* Sign-in pages: buyers on the portal, staff on the admin panel. */}
                                    {(has("portal") || has("admin")) && (
                                        <>
                                            <Route path="login" element={<Login />} />
                                            <Route path="forgot-password" element={<ForgotPassword />} />
                                            <Route path="reset-password" element={<ResetPassword />} />
                                        </>
                                    )}
                                    {has("portal") && (
                                        <>
                                            <Route path="register" element={<Register />} />
                                            <Route path="verify-email" element={<VerifyEmail />} />
                                        </>
                                    )}
                                </Route>
                                {APP === "portal" && <Route index element={<Navigate to="/portal" replace />} />}
                                {APP === "admin" && <Route index element={<Navigate to="/admin" replace />} />}
                                {has("portal") && (
                                    <Route path="/portal" element={<RequireAuth kind="buyer"><BuyerLayout /></RequireAuth>}>
                                        <Route index element={<BDashboard />} />
                                        <Route path="catalog" element={<BCatalog />} />
                                        <Route path="catalog/:slug" element={<BCatalog />} />
                                        <Route path="styles/:style" element={<BProduct />} />
                                        <Route path="cart" element={<BCart />} />
                                        <Route path="orders" element={<BOrders />} />
                                        <Route path="orders/:id" element={<BOrder />} />
                                        <Route path="wishlist" element={<BWishlist />} />
                                        <Route path="collections" element={<BCollections />} />
                                        <Route path="collections/:id" element={<BCollection />} />
                                        <Route path="account" element={<BAccount />} />
                                    </Route>
                                )}
                                {has("admin") && (
                                    <Route path="/admin" element={<RequireAuth kind="staff"><AdminLayout /></RequireAuth>}>
                                        <Route index element={S("dashboard.view", <ADashboard />)} />
                                        <Route path="products" element={S("products.manage", <AProducts />)} />
                                        <Route path="products/new" element={S("products.manage", <AProductEdit />)} />
                                        <Route path="products/:id" element={S("products.manage", <AProductEdit />)} />
                                        <Route path="categories" element={S("categories.manage", <ACategories />)} />
                                        <Route path="fabrics" element={S("fabrics.manage", <AFabrics />)} />
                                        <Route path="colours" element={S("colours.manage", <AColours />)} />
                                        <Route path="fabric-assignment" element={S(["fabrics.manage", "products.manage"], <AFabricAssign />)} />
                                        <Route path="colour-assignment" element={S(["colours.manage", "products.manage"], <AColourAssign />)} />
                                        <Route path="size-sets" element={S("sizes.manage", <ASizeSets />)} />
                                        <Route path="orders" element={S(["orders.view", "orders.manage"], <AOrders />)} />
                                        <Route path="orders/:id" element={S(["orders.view", "orders.manage"], <AOrder />)} />
                                        <Route path="buyers" element={S(["buyers.view", "buyers.manage"], <ABuyers />)} />
                                        <Route path="buyers/:id" element={S(["buyers.view", "buyers.manage"], <ABuyer />)} />
                                        <Route path="engagement/wishlists" element={S("engagement.view", <AWishlists />)} />
                                        <Route path="engagement/collections" element={S("engagement.view", <ABuyerCollections />)} />
                                        <Route path="engagement/shared-links" element={S("engagement.view", <ASharedLinks />)} />
                                        <Route path="documents/templates" element={S("documents.manage", <ATemplates />)} />
                                        <Route path="documents/history" element={S(["documents.history", "documents.manage"], <APdfHistory />)} />
                                        <Route path="content" element={S("content.manage", <AContent />)} />
                                        <Route path="users" element={S("users.manage", <AUsers />)} />
                                        <Route path="roles" element={S("roles.manage", <ARoles />)} />
                                        <Route path="activity" element={S("activity.view", <AActivity />)} />
                                        <Route path="settings" element={S("settings.manage", <ASettings />)} />
                                        <Route path="account" element={<AAccount />} />
                                    </Route>
                                )}
                                <Route path="*" element={<PublicLayout />}>
                                    <Route path="*" element={<ElsewhereOrNotFound />} />
                                </Route>
                            </Routes>
                        </Suspense>
                    </AuthProvider>
                </ConfirmProvider>
            </ToastProvider>
        </BrowserRouter>
    )
}
