"""Only the website server may call the API: every request must carry the shared secret."""

import hmac

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

HEADER = b"x-internal-key"
# The payment provider posts its callback straight to the API and signs it itself.
OPEN_PATHS = frozenset({"/health", "/payments/wayforpay/callback"})


class InternalKeyMiddleware:
    def __init__(self, app: ASGIApp, key: str) -> None:
        self.app = app
        self.key = key.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in OPEN_PATHS:
            await self.app(scope, receive, send)
            return
        given = dict(scope["headers"]).get(HEADER, b"")
        if hmac.compare_digest(given, self.key):
            await self.app(scope, receive, send)
            return
        await JSONResponse({"detail": "Not authenticated"}, status_code=401)(scope, receive, send)
