# Action notifications in the ERP web app

The Sales customer search is the visual reference. The shared viewport sits below the header beside the navigation and stays mounted when a form closes. It presents up to three recent results, newest first. A repeated key replaces its previous result and restarts the timer.

| Outcome | Presentation | Default time |
| --- | --- | --- |
| Confirmed completion | Green check | 5 seconds |
| Information or queued work | Blue information icon or contextual search icon | 5 seconds |
| Incomplete result or invalid fields | Orange-red warning triangle | 8 seconds |
| Failure or unconfirmed write | Red cross | 8 seconds |

The Workbench request tracking code and the Sales no-match message stay visible for 10 seconds. Mouse hover, keyboard focus and a hidden tab pause both countdown indicators. Users can dismiss a card with its close button. The urgent error text is an alert. Other outcomes use a polite live region. These messages are transient. The bell, incoming chat links and call assignments retain their existing behavior.

## Adding an action

1. For a single confirmed API write, add a scoped method and path in `apps/web/src/components/layout/action-feedback.ts`. Check the endpoint for background use, previews and multi-step submissions first. Include success, failure and silent cases in `action-feedback.spec.ts`. The existing observer reads the status and route only.
2. For a form with several writes, call `showToast` from `@/components/ui/toast` once the user-visible result is known. Exclude its intermediate requests from automatic messages. Use one stable key for an attempt and its retry. Keep field errors in the form. Preserve the original rejection and any recovery path. Use a warning when a record was saved but a file or another step still needs attention.
3. For file actions, use `@/components/ui/file-feedback`. Only announce a download after the browser receives the file. A queued export gets an information message. A workbook import gets one summary with row-level details in the existing table.
4. Keep titles action-specific and descriptions short. Add new strings to the English catalogue. Keep personal details, raw exception text, URLs, credentials and request bodies out of transient notifications.

## Verification

- Search for an unknown customer on the new contract page. The blue search card appears beside the navigation and closes independently.
- Exercise the Workbench request form with simulated responses. A rejected request leaves the form open with the entered values and a warning. A successful response closes it and displays the tracking code above the workspace. Cancelling leaves the workspace quiet.
- Test the keyboard close button, a narrow viewport, both directions, both themes, a partial upload, and a background refresh. Run the Web checks and refresh the assistant source inventories when their tracked source fingerprints change.
