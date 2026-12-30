# Workbench local review preview

Owner requested the latest develop UI with synthetic data for redesign review. Base 308d3f4b1ceb6395eee4b3ffc9cd2ba9f601e991. Branch codex/pc-c-workbench-demo-1230, COMPUTER_ID PC-C.

Web http://localhost:3121/workbench?tab=today. Local sign-in http://localhost:4213/__preview/start redirects into the sample account. The sign-in handler is part of the private loopback runtime, not application source. API4213, PostgreSQL58435 and Redis58436 are independent of previous previews. Runtime files are outside this checkout in ../workbench-demo-runtime-1230. Credentials stay in its ignored local configuration.

The original application components render all samples. The isolated database contains requests with NEW, IN_PROGRESS, APPROVED, REJECTED, NEEDS_REVISION, CANCELLED and CLOSED states, incoming/outgoing records, long titles, revision explanations and archived records. Calendar entries, four notes and profile/photo are present. Three direct/group conversations include own/received messages, replies, reaction and forward. Performance fixtures preserve the real HR balances and produce structured HR/Sales responses. Published-package fixtures use the current shared Excel output producer and four sample releases; they are scoped to this local sample user. No sale, salary, notification or request is written to production.

Verification uses the real local API and browser. All seven tabs load and show native components without browser errors. Request details, monthly period and bank display are checked. Published package outputs, downloads and message details are checked separately. No production UI or business rule is changed. No dependencies or migration source files are edited. Existing migrations were applied only to the new local database. API runtime was emitted without repeating whole-repository type checking; this task changes no API source.

The same preview now includes the owner-requested [request action follow-up](WORKBENCH-REQUEST-ACTIONS-1230.md) on its dedicated branch, pending local review.
