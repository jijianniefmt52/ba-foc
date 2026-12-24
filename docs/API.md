# Flow API

The browser sends POST `<flow URL>` with `Content-Type: text/plain` and a JSON body
`{ "action": "...", "token": "...", ...fields }`. Every reply is JSON with `ok: true|false`.
A reply with `auth: true` means the session is invalid; the app then shows the login screen.

| action | fields | reply |
|---|---|---|
| `ping` | none | `{ok}` |
| `login` | `mobile`, `pin` | `{ok, token, me, products}` |
| `me` | `includeProducts?` | `{ok, me, products?}` |
| `validate` | `lines: [{sku, qty}]` | `{ok, validation}`: status, canSubmit, message, lines, totals |
| `submit` | `lines`, `remarks`, `idempotencyKey`, `expectedTotal` | `{ok, request}`, or `{ok:false, validation, priceChanged?, error}` |
| `history` | none | `{ok, requests}` |
| `request` | `requestId` | `{ok, request}` (the BA's own requests only) |

The server ignores prices, BA identity and status sent by the browser. Replies never contain
the internal limit or the internal verification label.
