# iPhone Setup: One Scan for Notifications

Status: paused on 2026-12-26. Next: Part 1, step 1, on the iPhone.

## Goal

A user scans one QR code, adds one shortcut, and bank notifications arrive by themselves.

```mermaid
flowchart LR
  A[Install tienbay] --> B[Open app URL + /setup]
  B --> C[Scan the QR code]
  C --> D[Add Shortcut, paste app URL and key]
  D --> E[Choose bank apps, turn the automation on]
  E --> F[Transactions arrive]
```

iOS always needs the taps in the last two steps. A shared automation is off until the user turns it on.

## What Works Now

| Part | State |
| --- | --- |
| `/setup` page with one QR code per shortcut | Live (`src/setup.ts`) |
| `tienbay-screenshot` | Works on a real iPhone: a picture arrived on 2026-12-26 11:31 UTC+7 (04:31 UTC). No real bank screenshot tested yet |
| `tienbay-notification` | Sends the text it receives. It has no automation inside, so the user must build one by hand |

Shared links: [screenshot](https://www.icloud.com/shortcuts/42794b7fcbce4e428c8d63124299be81), [notification](https://www.icloud.com/shortcuts/2d0eb6739aaf4eccb0bb1529c5aaec8d).

## Part 1: On the iPhone (Quoc, once, iOS 27)

1. [ ] Edit `tienbay-notification`, tap Automation, then Notification, and choose the bank apps. Leave the filters empty.
2. [ ] In "Get contents of", open the arrow and set the JSON field `body` to the Notification variable.
3. [ ] Turn the automation on. Make a 1,000 VND transfer and check that it arrives.
4. [ ] Duplicate the shortcut. In the copy, replace the app URL with `https://example.com` and the key with `test`.
5. [ ] Share the copy with Copy iCloud Link.

## Part 2: In the Repo (Claude)

1. [ ] Read the shared shortcut at `https://www.icloud.com/shortcuts/api/records/<id>`. Check that it has no key and no app URL, that both setup questions are there, and that the automation is inside.
2. [ ] Replace `NOTIFICATION_LINK` in `src/setup.ts`, and rewrite step 4 of the page: choose the bank apps, then turn the automation on.
3. [ ] Add the automation to `scripts/build_shortcuts.py`, now that its format is known.
4. [ ] Update `shortcuts/README.md` and `appflare/README.md`.
5. [ ] In `appflare/appflare.jsonc`, make the first `postInstall` step point to `{{appUrl}}/setup`.
6. [ ] Release `v0.2.0` and set `source` in the manifest to its commit. `v0.1.0` has no `/setup` page.

Appflare does not host the shortcut. It sends the user to `/setup`, which every install has.

## Facts About the iOS 27 Notification Automation

| Fact | Source |
| --- | --- |
| Automations are inside shortcuts, also in shared ones | [Apple](https://support.apple.com/en-us/149045) |
| One automation can cover several apps | [NotiKeep](https://notikeep.app/en/ios-27-notification-automation/) |
| The Notification variable used as text gives the title and the body | [NotiKeep](https://notikeep.app/en/ios-27-notification-automation/) |
| The app name is empty for other companies' apps; the Bundle Identifier works | [NotiKeep](https://notikeep.app/en/ios-27-notification-automation/) |
| Apps locked with the iOS "Require Face ID" setting do not pass on notifications | [NotiKeep](https://notikeep.app/en/ios-27-notification-automation/) |
| On iOS 27.0.1 some notifications were missed: 7 of 10 in one report, 0 of more than 20 bank transfers in another | [Apple Developer Forums](https://developer.apple.com/forums/thread/852334) |

## Open Questions

- Does the automation catch bank notifications on the current iOS version?
- Do the chosen bank apps stay in the shared shortcut when the user does not have them?
- Without an app name, is the bank clear from the text? If not, send the Bundle Identifier in the `app` field.
