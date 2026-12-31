// Express 4's internal router layer has no published types; only handle_request is patched.
declare module "express/lib/router/layer.js" {
    import type { Request, Response, NextFunction } from "express"
    class Layer {
        handle: (...args: unknown[]) => unknown
        handle_request(req: Request, res: Response, next: NextFunction): void
    }
    export default Layer
}
