# Workbench picker and message selection preview

PC-C. Local review on port 3111, based on the published Workbench changes and the local period label update.

- Performance uses the bank's month and year in its single disclosure heading. The body retains the balance information without a duplicate title.
- The two balance badges use the requested colon separator.
- In message selection, a native button covers the entire message row. A decorative checkbox reflects selection. The underlying bubble is inert during selection, so reply, forwarding and attachment actions cannot activate accidentally. Existing author-only deletion and 100-message rules are preserved.
- Request time fields opt into separate labeled native number inputs for hours and minutes, a 24-hour format, explicit confirmation and cancellation. Bounds and step validation use the existing time validator. Persian and Arabic digits normalize to canonical ASCII values in the main field.
- Request calendars opt into RTL grids and navigation. Dates and allowed ranges keep their existing values. Other consumers retain the default presentation.

Design references were React Aria TimeField, W3C APG Spinbutton and IBM Carbon date picker guidelines.

https://react-aria.adobe.com/TimeField
https://www.w3.org/WAI/ARIA/apg/patterns/spinbutton/
https://www.carbondesignsystem.com/building-blocks/core/components/date-picker/guidelines

Verification covered 183 relevant Web tests, browser mouse and Space selection on message rows, invalid time rejection, canonical 09:18 values, Persian and Arabic digits, Escape cancellation and a 390px viewport. Scoped axe-core scans of the new time dialog and request calendar reported zero violations. Hardware mobile devices and screen-reader output were not verified.

Final targeted time/catalogue tests (8), scoped ESLint and the production Web build pass. No changes were pushed or deployed.
