// Express 4 only catches errors thrown synchronously. Route handlers are async (database calls are
// awaited), so forward a rejected promise to next() and the normal error handler answers the request.
import Layer from "express/lib/router/layer.js"

const handle = Layer.prototype.handle_request
Layer.prototype.handle_request = function (req, res, next) {
    const fn = this.handle
    if (fn.length > 3) return handle.call(this, req, res, next) // error middleware
    try {
        const result = fn(req, res, next) as Promise<unknown> | undefined
        if (result && typeof result.catch === "function") result.catch(next)
    } catch (err) {
        next(err)
    }
}
