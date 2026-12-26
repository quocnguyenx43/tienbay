# Builds the signed iPhone Shortcuts that /setup offers. They ask for the app URL and the ingest key when they are added.
# Needs macOS, because only the `shortcuts` command there can sign a file.
from __future__ import annotations

import plistlib
import subprocess
import tempfile
from pathlib import Path
from typing import Any

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "src" / "shortcuts"
URL_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0001"
KEY_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0002"
RESIZED_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0003"
JPEG_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0004"
ANSWER_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0005"
SHORTCUT_INPUT = {"Type": "ExtensionInput"}

Plist = dict[str, Any]


def output(uuid: str, name: str) -> Plist:
    """Returns a reference to the result of an earlier action."""
    return {"Type": "ActionOutput", "OutputUUID": uuid, "OutputName": name}


def attachment(source: Plist) -> Plist:
    """Returns a parameter that holds one variable, such as an image."""
    return {"Value": source, "WFSerializationType": "WFTextTokenAttachment"}


def text(*parts: str | Plist) -> Plist:
    """Returns a text parameter that mixes plain text and variables."""
    string = ""
    attachments: Plist = {}
    for part in parts:
        if isinstance(part, str):
            string += part
        else:
            attachments[f"{{{len(string)}, 1}}"] = part
            string += "\ufffc"
    value = {"string": string, "attachmentsByRange": attachments}
    return {"Value": value, "WFSerializationType": "WFTextTokenString"}


def fields(*items: Plist) -> Plist:
    """Returns a dictionary parameter, such as headers or a request body."""
    return {"Value": {"WFDictionaryFieldValueItems": list(items)}, "WFSerializationType": "WFDictionaryFieldValue"}


def text_field(key: str, value: Plist) -> Plist:
    """Returns one text entry of a dictionary parameter."""
    return {"WFItemType": 0, "WFKey": text(key), "WFValue": value}


def file_field(key: str, source: Plist) -> Plist:
    """Returns one file entry of a form body."""
    value = {"Value": attachment(source), "WFSerializationType": "WFTokenAttachmentParameterState"}
    return {"WFItemType": 5, "WFKey": text(key), "WFValue": value}


def action(name: str, **parameters: Any) -> Plist:
    """Returns one step of a shortcut."""
    return {"WFWorkflowActionIdentifier": f"is.workflow.actions.{name}", "WFWorkflowActionParameters": parameters}


def post(**body: Any) -> Plist:
    """Returns the step that sends the request to /ingest."""
    return action(
        "downloadurl",
        UUID=ANSWER_ID,
        WFURL=text(output(URL_ID, "Text"), "/ingest"),
        WFHTTPMethod="POST",
        ShowHeaders=True,
        WFHTTPHeaders=fields(text_field("Authorization", text("Bearer ", output(KEY_ID, "Text")))),
        **body,
    )


def shortcut(input_class: str, share_sheet: bool, steps: list[Plist]) -> Plist:
    """Returns a whole shortcut whose first two steps hold the app URL and the key."""
    setup = [
        action("gettext", UUID=URL_ID, WFTextActionText=""),
        action("gettext", UUID=KEY_ID, WFTextActionText=""),
    ]
    questions = [
        ("Your app URL, without a slash at the end. Example: https://tienbay.example.workers.dev", 0),
        ("Your INGEST_KEY", 1),
    ]
    return {
        "WFWorkflowClientVersion": "2700.0.4",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4292093695, "WFWorkflowIconGlyphNumber": 59511},
        "WFWorkflowTypes": ["ActionExtension"] if share_sheet else [],
        "WFWorkflowInputContentItemClasses": [input_class],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowImportQuestions": [
            {
                "ActionIndex": index,
                "Category": "Parameter",
                "ParameterKey": "WFTextActionText",
                "Text": question,
                "DefaultValue": "",
            }
            for question, index in questions
        ],
        "WFWorkflowActions": setup + steps,
    }


SCREENSHOT = shortcut(
    "WFImageContentItem",
    share_sheet=True,
    steps=[
        action(
            "image.resize",
            UUID=RESIZED_ID,
            WFImage=attachment(SHORTCUT_INPUT),
            WFImageResizeKey="Longest Edge",
            WFImageResizeLength="1280",
        ),
        action(
            "image.convert",
            UUID=JPEG_ID,
            WFInput=attachment(output(RESIZED_ID, "Resized Image")),
            WFImageFormat="JPEG",
        ),
        post(WFHTTPBodyType="Form", WFFormValues=fields(file_field("image", output(JPEG_ID, "Converted Image")))),
        action("showresult", Text=text(output(ANSWER_ID, "Contents of URL"))),
    ],
)

NOTIFICATION = shortcut(
    "WFStringContentItem",
    share_sheet=False,
    steps=[post(WFHTTPBodyType="JSON", WFJSONValues=fields(text_field("body", text(SHORTCUT_INPUT))))],
)


def main() -> None:
    """Writes and signs both shortcuts."""
    for name, content in (("tienbay-screenshot", SCREENSHOT), ("tienbay-notification", NOTIFICATION)):
        with tempfile.TemporaryDirectory() as folder:
            unsigned = Path(folder) / f"{name}.shortcut"
            unsigned.write_bytes(plistlib.dumps(content, fmt=plistlib.FMT_BINARY))
            # The bundler embeds only .bin files as data; /setup serves them with the name .shortcut.
            target = OUTPUT_DIR / f"{name}.bin"
            signed = Path(folder) / f"{name}-signed.shortcut"
            subprocess.run(
                ["shortcuts", "sign", "--mode", "anyone", "--input", str(unsigned), "--output", str(signed)],
                check=True,
            )
            target.write_bytes(signed.read_bytes())
            print(f"Signed {target.name}")


if __name__ == "__main__":
    main()
