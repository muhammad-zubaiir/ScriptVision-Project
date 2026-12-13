function notFound(req, res) {
    res.status(404).json({ message: "The requested endpoint was not found." });
}

function requestFailureDiagnostic(error, req) {
    // No raw message, stack, URL, query, headers, user IDs or database details.
    const message = typeof error.message === 'string' ? error.message : '';
    const category = /Transaction numbers are only allowed|replica set.*transaction|transactions.*replica set/i.test(message)
        ? 'database_transactions_unavailable'
        : ['MongoServerSelectionError', 'MongooseServerSelectionError', 'MongoNetworkError'].includes(error.name)
            ? 'database_connectivity' : /buffering timed out/i.test(message) ? 'database_not_ready'
                : /JWT_SECRET is not configured/.test(message) ? 'authentication_configuration' : 'unexpected_server_error';
    const diagnostic = { category };
    if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(req.method)) diagnostic.method = req.method;
    // req.route.path is the server-defined template, never req.originalUrl.
    if (typeof req.route?.path === 'string' && /^[a-zA-Z0-9_/:.\-]{1,150}$/.test(req.route.path)) diagnostic.route = req.route.path;
    return diagnostic;
}

function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);
    if (error.code === 'ANALYSIS_UNCONFIGURED') return res.status(503).json({ message: 'Script analysis is not configured. Ask the administrator to configure the server-side Groq worker.' });
    if (error.code === 'IMAGE_UNCONFIGURED') return res.status(503).json({ message: 'Image generation is not configured. Ask the administrator to configure Agnes, Cloudinary and the internal worker token on the server.' });
    if (error.status && error.status >= 400 && error.status < 500) return res.status(error.status).json({ message: error.message });
    if (error.code === 11000) {
        return res.status(409).json({ message: "An account with that email already exists." });
    }
    if (error.name === "ValidationError" || error.name === "CastError") {
        return res.status(400).json({ message: "Please check the submitted information." });
    }
    console.error("Request failed:", JSON.stringify(requestFailureDiagnostic(error, req)));
    res.status(500).json({ message: "Something went wrong. Please try again." });
}

module.exports = { notFound, errorHandler, requestFailureDiagnostic };
