# iPhone Shortcuts

The quick way: open `<app URL>/setup`, scan the QR code with your iPhone, and add the two ready-made shortcuts.

This page shows how to build them by hand. You build two Shortcuts. Both send data to `POST <app URL>/ingest` with the header `Authorization: Bearer <INGEST_KEY>`.

In the steps below, replace `https://tienbay.example.workers.dev` with your app URL and `<INGEST_KEY>` with your key. Menu names can differ between iOS versions and languages.

## 1. Notification Text

This needs iOS 27 or later. Make one automation for each bank app or wallet app.

1. Open the Shortcuts app and create a new personal automation.
2. Choose the trigger "When I receive a notification from" and select one bank app.
3. Select "Run Immediately" and turn off "Notify When Run".
4. Add the action "Get Contents of URL" and set the URL to `https://tienbay.example.workers.dev/ingest`.
5. Set Method to `POST`.
6. Add the header `Authorization` with the value `Bearer <INGEST_KEY>`.
7. Set Request Body to `JSON` and add three text fields:

| Key | Value |
| --- | --- |
| `app` | The bank name, typed by hand, for example `VCB` |
| `title` | The title of the notification (pick it from the automation input) |
| `body` | The body of the notification (pick it from the automation input) |

8. Save, then repeat for the next bank app.

`title` or `body` must have text. The app answers `400` when both are empty.

Test with `curl`:

```sh
curl -X POST https://tienbay.example.workers.dev/ingest \
  -H "Authorization: Bearer <INGEST_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"app":"VCB","title":"Bien dong so du","body":"TK 0001xxxx9 -50,000VND luc 08:15 24/12. SD 1,200,000VND. ND: TRAN VAN B ca phe"}'
```

Expected answer: `{"ok":true,"id":"msg_...","status":"pending"}`. The same text sent again within 10 minutes answers `"status":"duplicate"`.

## 2. Screenshot from the Share Sheet

1. Create a new shortcut named "Send to tienbay".
2. In its details, turn on "Show in Share Sheet" and accept only images.
3. Add "Resize Image" on the Shortcut Input. Set the longest edge to 1280 px. If your iOS version has only width and height, set the height to 1280 for a portrait screenshot and leave the width automatic.
4. Add "Convert Image" and choose `JPEG`.
5. Add "Get Contents of URL" with URL `https://tienbay.example.workers.dev/ingest`, Method `POST`, and the header `Authorization` with the value `Bearer <INGEST_KEY>`.
6. Set Request Body to `Form`. Add a field named `image` of type File, with the converted image as the value.
7. Optional: add a text field named `text` for a note. Use "Ask for Input" if you want to type it each time.
8. To use it, take a screenshot, tap Share, then tap "Send to tienbay".

The image can be at most 4 MB.

Test with `curl`, using any JPEG file:

```sh
curl -X POST https://tienbay.example.workers.dev/ingest \
  -H "Authorization: Bearer <INGEST_KEY>" \
  -F "image=@screenshot.jpg;type=image/jpeg" \
  -F "text=an trua"
```

A screenshot that matches a transaction from a notification (same direction, same amount, time within 10 minutes) adds its image to that row. It does not make a second row.
