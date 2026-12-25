---
title: Talk to FINOS Workspace from an iframe page
sidebar_position: 14
---

# Talk to FINOS Workspace from an iframe page

An iframe widget embeds a page from another server. By default, the widget only shows the page, but a page can also communicate with FINOS Workspace. A page that does so can offer several widgets to the dashboard and the Agent, and show parameter controls in the widget's header. It can also receive the email address of the signed-in user. The page and FINOS Workspace communicate through `window.postMessage`. This page explains the order in which the messages are sent and the rules that decide whether FINOS Workspace accepts a message. The host side is `frontend/src/components/Widgets/Helpers/useIframeProtocol.tsx`, and the messages are defined in `frontend/src/types/iframeProtocol.ts`.

## How a conversation starts

The embedded page starts the conversation. It sends a `workspace-connect` message to its parent window. The message lists the widgets that the page can supply and, optionally, the parameters that it understands. FINOS Workspace stores the window and the origin that the message came from. It uses them as the address of every later message to the page. A page that never sends `workspace-connect` is shown as an ordinary iframe, and none of the features below apply to it.

When the handshake succeeds, up to three things happen:

- The widgets in the manifest become sub-widgets of the iframe widget. The Agent lists each one under an id of the form `<iframe widget uuid>::iframe::<widgetId>`, and it can ask for their data.
- The parameters in `params` appear as controls in a row below the widget's navigation bar, unless the widget's definition declares a parameter with the same name.
- If the deployment sets `AUTHENTICATION_SEND_USER_EMAIL_AS_HEADER` to `true` and the user's email address is known, FINOS Workspace sends the address to the page. It sends the address in a `workspace-auth` message, as the header `X-Workspace-User`.

## Which messages FINOS Workspace accepts

FINOS Workspace accepts a protocol message only when it comes from the iframe that belongs to the widget. A message qualifies in any of these cases:

- Its source is the iframe's window.
- Its source is the window that sent the `workspace-connect` message.
- It comes from a frame nested inside the iframe, up to eight levels deep.

These rules let a page forward messages from an inner frame, for example when the visible content is a second frame.

FINOS Workspace sends `workspace-auth` only when the origin of the window that connected equals the origin of the iframe's address. A page that connects from any other origin does not receive it. FINOS Workspace sends the message once after each `workspace-connect`. The message never carries the credentials of the backend connection, because the browser does not have them. For an iframe widget that declares `requires_auth`, the API serves the page and adds the credentials to the page's requests.

[Iframe widget protocol](../../reference/protocols/iframe-widget.mdx) lists every message with its fields.
