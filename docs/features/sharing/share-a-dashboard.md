---
title: Share a dashboard
sidebar_position: 1
---

# Share a dashboard

This guide gives users in your organization access to one of your dashboards, and removes that access again. You share an app in the same way, and the differences are at the end.

## What you need

Your roles have to give you the sharing level Can share, and each user you share with needs Receive only or Can share. An organization also has a master switch for sharing, which a superuser controls. No user can share or receive while it is off. When your roles do not let you share, the Share item is missing from your menus. [Create a role](../administration/create-a-role.md) shows an admin how to grant the levels.

## Share the dashboard

1. Right-click the dashboard in the sidebar, or select the three dots that appear next to it. Choose Share.
2. If the dashboard has widgets from a connected backend or from files that you uploaded, FINOS Workspace first shows a question. It says "Widgets uploaded may contain sensitive data". Check that the dashboard holds no data that the recipients should not see, and select Continue. The question adds a warning when the address of one of those widgets contains a word such as `secret`, `api`, `key`, `token` or `auth`. The warning says that FINOS Workspace found a high probability of sensitive keys. Check those widgets before you continue.
3. In the dialog Share dashboard with, find the user. The list has the heading Users from your organization. It holds the users of your organization whose roles let them receive shares. To narrow the list, type part of an email address in the Email box.
4. Change the user's menu from No Access to View.
5. Select Save.

A message says "Dashboard shared permissions updated". When the dashboard has widgets from a data backend or a file, the message also says that shared users will not be able to view data connector widgets. The next section says when such a widget does load.

The dialog lists the users who already have access first. A tooltip on a user's menu shows the day on which you shared the dashboard.

## What the recipient sees

The recipient finds the dashboard in the sidebar under Shared with me. Its widgets show the data that they load, and the button that removes a widget is disabled. The menu of the dashboard offers Duplicate, Delete, Export PDF and Refresh data. Duplicate creates a copy that has the name of the original with `(Duplicate)` added. It puts the copy under My Dashboards and opens it. The recipient can change the copy freely.

A widget finds its backend by the backend's id. A recipient can use that backend only when one of their roles grants it, because a connection that you made is yours alone. The credentials of the connection stay on the server. A widget whose backend the recipient cannot use shows "This data connection is not available to you", whether or not the backend needs a credential.

## When a Developer shares

A share by a user whose type is Developer waits for an admin. After Save, the message reads "Sent to an admin for approval". The recipient's row in the dialog has the tag Waiting for approval until an admin decides. [Approve share requests](approve-share-requests.md) describes what the admin does.

## Stop sharing

Open the Share dialog again, change the user's menu to No Access and select Save. FINOS Workspace deletes the share, so the user no longer has access to the dashboard.

## Share an app

You share an app from the Apps page:

1. Select the share icon at the bottom right of the app's card. Only apps that you created have this icon.
2. Confirm the same question about sensitive data.
3. In the dialog titled `Share '<name>' App`, select Click here to add people. The list has a search box and a Select All box, and each user has a box of their own.
4. Tick the users and select Save.

The users with access appear under People with access, with you as the owner. [Save a dashboard as an app](../apps/save-a-dashboard-as-an-app.mdx) explains how to create the app.
