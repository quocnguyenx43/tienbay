# Builds the signed iPhone Shortcut that sends bank notifications and screenshots. It asks for the app URL and the ingest key when it is added.
# Needs macOS, because only the `shortcuts` command there can sign a file.
from __future__ import annotations

import plistlib
import subprocess
import tempfile
from pathlib import Path
from typing import Any

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "shortcuts"
URL_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0001"
KEY_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0002"
RESIZED_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0003"
JPEG_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0004"
ANSWER_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0005"
NOTIFICATION_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0006"
LENGTH_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0007"
SHARED_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0008"
INPUT_TEXT_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D0009"
INPUT_LENGTH_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D000D"
INPUT_SENT_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D000E"
SENT_ID = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D000C"
IF_TEXT_GROUP = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D000A"
IF_SHARED_GROUP = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D000B"
IF_INPUT_GROUP = "7B0E5B52-6E0B-4C0A-9C55-0E1B5C1D000F"
IS_GREATER_THAN = 2
HAS_ANY_VALUE = 100
SHORTCUT_INPUT = {"Type": "ExtensionInput"}
# Empty when no notification started the shortcut. Signing on macOS 26 drops the automation itself, so it is added on the iPhone.
NOTIFICATION = {"Type": "TriggerOutput", "TriggerIdentifier": "WFNotificationTrigger"}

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


def post(uuid: str, **body: Any) -> Plist:
    """Returns the step that sends the request to /ingest."""
    return action(
        "downloadurl",
        UUID=uuid,
        WFURL=text(output(URL_ID, "Text"), "/ingest"),
        WFHTTPMethod="POST",
        ShowHeaders=True,
        WFHTTPHeaders=fields(text_field("Authorization", text("Bearer ", output(KEY_ID, "Text")))),
        **body,
    )


def if_else(group: str, source: Plist, test: Plist, then: list[Plist], otherwise: list[Plist]) -> list[Plist]:
    """Returns the steps of an If block."""
    condition = {"Type": "Variable", "Variable": attachment(source)}
    return [
        action("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFInput=condition, **test),
        *then,
        action("conditional", GroupingIdentifier=group, WFControlFlowMode=1),
        *otherwise,
        action("conditional", GroupingIdentifier=group, WFControlFlowMode=2),
    ]


def if_has_text(group: str, count_id: str, text_id: str, sent_id: str, otherwise: list[Plist]) -> list[Plist]:
    """Returns the steps that send a text, or run the other steps when it is empty."""
    return [
        action("count", UUID=count_id, WFCountType="Characters", Input=attachment(output(text_id, "Text"))),
        *if_else(
            group,
            output(count_id, "Count"),
            {"WFCondition": IS_GREATER_THAN, "WFNumberValue": "0"},
            then=[
                post(
                    sent_id,
                    WFHTTPBodyType="JSON",
                    WFJSONValues=fields(text_field("body", text(output(text_id, "Text")))),
                ),
                # A notification, because a result window would interrupt the user on every transaction.
                action(
                    "notification",
                    WFNotificationActionTitle="tienbay",
                    WFNotificationActionBody=text(output(sent_id, "Contents of URL")),
                    WFNotificationActionSound=False,
                ),
            ],
            otherwise=otherwise,
        ),
    ]


def shortcut(steps: list[Plist]) -> Plist:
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
        "WFWorkflowTypes": ["ActionExtension"],
        "WFWorkflowInputContentItemClasses": ["WFImageContentItem", "WFStringContentItem"],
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


SEND_PICTURE = [
    action(
        "image.resize",
        UUID=RESIZED_ID,
        WFImage=attachment(output(SHARED_ID, "Images")),
        WFImageResizeKey="Longest Edge",
        WFImageResizeLength="1280",
    ),
    action(
        "image.convert",
        UUID=JPEG_ID,
        WFInput=attachment(output(RESIZED_ID, "Resized Image")),
        WFImageFormat="JPEG",
    ),
    post(
        ANSWER_ID,
        WFHTTPBodyType="Form",
        WFFormValues=fields(file_field("image", output(JPEG_ID, "Converted Image"))),
    ),
    action("showresult", Text=text(output(ANSWER_ID, "Contents of URL"))),
]

# Another shortcut can hold the automation and pass the notification on as input.
SEND_INPUT_TEXT = [
    action("gettext", UUID=INPUT_TEXT_ID, WFTextActionText=text(SHORTCUT_INPUT)),
    *if_has_text(
        IF_INPUT_GROUP,
        INPUT_LENGTH_ID,
        INPUT_TEXT_ID,
        INPUT_SENT_ID,
        otherwise=[action("showresult", Text=text("Nothing to send. Share a bank screenshot to tienbay."))],
    ),
]

TIENBAY = shortcut(
    [
        action("gettext", UUID=NOTIFICATION_ID, WFTextActionText=text(NOTIFICATION)),
        *if_has_text(
            IF_TEXT_GROUP,
            LENGTH_ID,
            NOTIFICATION_ID,
            SENT_ID,
            otherwise=[
                action("detect.images", UUID=SHARED_ID, WFInput=attachment(SHORTCUT_INPUT)),
                *if_else(
                    IF_SHARED_GROUP,
                    output(SHARED_ID, "Images"),
                    {"WFCondition": HAS_ANY_VALUE},
                    then=SEND_PICTURE,
                    otherwise=SEND_INPUT_TEXT,
                ),
            ],
        ),
    ]
)


def main() -> None:
    """Writes and signs the shortcut."""
    with tempfile.TemporaryDirectory() as folder:
        unsigned = Path(folder) / "tienbay.shortcut"
        unsigned.write_bytes(plistlib.dumps(TIENBAY, fmt=plistlib.FMT_BINARY))
        signed = OUTPUT_DIR / "tienbay.shortcut"
        subprocess.run(
            ["shortcuts", "sign", "--mode", "anyone", "--input", str(unsigned), "--output", str(signed)],
            check=True,
        )
        print(f"Signed {signed.relative_to(OUTPUT_DIR.parent)}")


if __name__ == "__main__":
    main()
