# Workbench request routing correction

New request notices use the approver role rather than their name. The API supplies an optional review stage, and older responses use the destination unit. The selected substitute is described by their role in the automatic routing notice.

An active employee whose direct HR manager is the verified senior director account goes directly to HR. The same relation is checked when previewing leave, submitting the request and reviewing it. A substitute is not required in this exception. Unit manager routing, HR manager routing to the senior director, branch restrictions and self-review checks remain in effect. The rule uses the HR manager relation and active linked account, never the displayed name.

The advance description is optional in the form and submission validation. A short automatic request label supplies the existing ticket representation when the description is empty or shorter than three characters. Longer descriptions keep their existing content. The amount, approval routing and financial handling are unchanged. Mission and correction descriptions remain required.

Validation covers mobile interaction, blank advance submission, role labels, current manager reassignment, a missing or unrelated executive identity, peer eligibility and PostgreSQL HTTP approval. The database scenario includes a direct report with another available same-unit employee, HR-only approval, rejection of an unrelated manager decision and the mission route. All test data is synthetic and local.

Local validation passed 83 API regression tests, 15 PostgreSQL HTTP tests and 437 Web tests (535 total), plus the mobile browser scenario. Type checks, scoped ESLint, translations and generated inventories passed.
