---
title: Approve share requests
sidebar_position: 7
---

# Approve share requests

When a Developer shares a dashboard or an app, the share does not take effect at once. It becomes a request that waits for an admin. This guide approves or declines the requests of your organization. You need an account of type Admin.

## Review the requests

Open the admin area at `/admin`, select Roles and Access and open the tab Share requests. Each request is a row. The row shows who asked, the item, the recipient and the date of the request. The item is a dashboard or an app with its name. A share with the whole organization reads "Everyone in the organization" under Shared with.

When there are no requests, the page says "No share requests". It also explains that when a developer shares a dashboard or an app, the share waits there until an admin approves it.

## Approve or decline

Select Approve to let the share take effect. The recipients then see the dashboard or app in their sidebar under Shared with me. Select Decline to remove the request without sharing. FINOS Workspace sends no messages, so it does not tell the requester. Tell the requester yourself when you decline.

## Who needs approval

Only Developers' shares wait for approval. An Admin or a User whose roles give the sharing level Can share shares directly. A user whose roles give Receive only or None cannot share, and the Share option does not appear in their menus.

## What happens when roles change

Requests depend on the requester's right to share and on the recipient's right to receive. When a change of roles removes either right, FINOS Workspace removes the requests that depended on it. The list therefore never shows a request that an admin could not approve.
