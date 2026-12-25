---
title: Give a role access to data
sidebar_position: 6
---

# Give a role access to data

The other users of your organization can use a backend only through a role. This guide grants a role access to a backend and its widgets. It also shows what the members of the role see with that access and without it. You need an account of type Admin, a role and a backend. Use a backend that you connected from the Connections page, or one that you added for the whole organization with the command line. [Add a data backend for your organization](add-a-data-backend-for-your-organization.md) describes the second way.

## Grant access

1. Open the admin area at `/admin` and select Roles and Access.
2. Select Edit permissions above the table. The dialog Setup Permissions opens.
3. Choose the role in the selector at the top left. The dialog loads what the role grants now.
4. Open the tab Connections. The group Backend Widgets lists the backends that you connected and the backends of your organization. Each backend has a menu with the values Access and No Access.
5. Set the backend to Access. Setting it to No Access instead resets all of its widgets to No Access and disables their menus. Select the arrow in front of the backend to open its widgets. Set each widget that the role may use to Access. This is necessary because the backend's own setting does not grant any widget by itself.
6. Select Save changes.

Before it saves, FINOS Workspace shows Confirm Permission Changes. The dialog warns that you are about to make critical changes to the permissions of the role. It also counts what you changed: how many widgets and prompts you added and how many you removed. Select Yes, Continue. A message says that the role permissions were updated.

The dialog lists a backend's widgets only when one of your own roles grants the backend, because the web app reads the widgets as you. A backend of the organization that no role grants yet appears without widgets. Set it to Access for a role that you belong to and save, then open the dialog again and set its widgets.

The search box at the top filters the lists by name. The tab Apps lists the apps that the backends offer, with the prompts that belong to them. The tab Prompt Library lists the prompts that users saved. Each tab has the same menus. A tab says "No items found" when its backends offer none.

## What people see

The web app loads the data of the widgets that at least one of a person's roles grants, and of no others. The library of a person in the role lists every widget of the backend, marked as shared. On a dashboard, a widget that a role grants shows its data. A widget that no role grants shows "You don't have access to this widget" and a button, Remove Widget.

The API enforces the same grants, so a person cannot reach the data of a widget by sending its address to the API. For a backend that a person has only through a role, the API limits the requests. It passes a request on to the backend only when the route belongs to a widget that one of the person's roles grants. It answers 403 to every other request. The backend's own catalog files and the images of its apps are the exceptions, which [Requests that a widget sends](../../tutorials/build-a-backend/requests-from-a-widget.md#which-routes-the-api-sends) lists. A person who connected the backend on the Connections page is not limited by roles. The API adds the person's email as `X-Workspace-User` and the signed header `X-Workspace-Identity` to every request that it passes on. If a backend has to withhold some data of a widget from some users, it decides that itself, from those headers. [Requests that a widget sends](../../tutorials/build-a-backend/requests-from-a-widget.md#the-widgets-request) describes the headers.

A shared dashboard includes its widgets, but not the right to see the data. A person who opens a shared dashboard can lack access to the backend of a widget on it. This is the case when the backend is not theirs and no role gives it to them. The widget then shows "This data connection is not available to you" with the same button Remove Widget. When a role grants the backend and the widget, the widget shows its data as it does for the owner. The share gives the recipient the dashboard and not the data. For this reason, a message appears when someone shares a dashboard: "Please note that shared users will not be able to view Data connectors widgets."

The apps of a backend follow the same rule on the tab Apps. A person whose roles grant no app sees an empty Apps page.

## Check the result

To see what the role grants, open Setup Permissions again and choose the role. You can also sign in as a person who has the role and open a dashboard that uses the widgets. The table of users and the person's User Profile list the roles that a person holds. The table of roles shows a role's members as avatars.

## Remove access

Set the backend and its widgets to No Access and save. Dashboards that already use the widgets keep them, and the widgets stop showing data for users who no longer have access.

The grants of several roles add up: a person may use a widget when any one of their roles allows it.
