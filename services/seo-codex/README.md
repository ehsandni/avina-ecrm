# Codex SEO connection

Run the gateway behind the Avina HTTPS reverse proxy. The public issuer is
`https://avinaofficial.ir/seo-connect`. Route `/seo-connect/` and the two
RFC 8414/9728 well-known paths with suffix `/seo-connect` to this service.
Disable access logs on these routes to avoid logging authorization codes.
Only the reverse proxy should be publicly reachable. When running multiple
instances, keep an OAuth flow and its grants on the same instance.

The public client ID is `avina-codex`. In Codex configure a Streamable HTTP
server with URL `https://avinaofficial.ir/seo-connect/mcp/jahan-bastan`,
OAuth client ID `avina-codex`, and scopes `seo.read` and `seo.draft`.
Use `nss` or `ghestiroo` for a separate brand-specific connection.
Run `codex mcp login <name>` and approve in the browser. Account and site
permissions are checked at consent and for every tool request. A grant expires
after 30 minutes or when the Avina session stops being valid. Restarting the
gateway clears its grants. Public publication is handled in the Avina panel.

Run the protocol and authorization checks with `node --test server.test.mjs`.
