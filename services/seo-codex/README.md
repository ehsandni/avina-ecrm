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

## Writing in Codex

For a Codex-authored article, call seo_site_context on the intended brand and follow nextOffset as needed. Research and write in Codex, then pass the final Markdown and citation details to seo_save_draft. Source excerpts are supplied by the editor and available for human review. The API preserves the article fields and does not send this job to a model. An identical submission resolves to the same job for this user and site. Poll seo_job_status with the returned job ID until review. Its result.item.resourceId and version identify the saved draft. Approval and publication take place in the brand panel. Deploy the Rubi API and SEO executor together before enabling the updated gateway.
