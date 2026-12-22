## Version 0.1.0 - December 22nd, 2026

### New Features

- #### MCP Apps as widgets

  Register an MCP App as a widget type. It uses the standard widget controls and the Workspace theme, updates in place when its parameters change or it refreshes, and can share its current rows with the agent.

---

- #### Two chats at once

  Two agent chats can run at the same time in one browser tab. Each chat keeps its draft and its model, gets its own answers, and can be stopped while the other one goes on.

---

- #### Search in files, images and charts

  The agent searches uploaded PDFs, scanned pages included, images, Word and Excel files, and widget images, and cites the page it used. Set `AGENT_IMAGE_EMBED_MODEL`, `AGENT_VISION_MODEL` and `AGENT_RERANK_MODEL` to read charts and images and to rank the results.

---

- #### Model settings

  The chat's settings show the parameters of the chat's model, such as temperature, reasoning effort and thinking, and every option of an Ollama model. `AGENT_MODEL_PARAMETERS` narrows them per model.

---

- #### Web search providers

  Web search uses the search service set in `WEB_SEARCH_PROVIDER`: TinyFish, Brave, Tavily, Exa, Serper or SearXNG. `WEB_FETCH_PROVIDER` has TinyFish, Tavily, Exa or Firecrawl fetch pages for the agent. The Web Search switch is back in the chat's settings.

---

- #### Plugin components in the chat and on the dashboard

  The agent finds the components of approved plugins, such as Plotly charts, without being told to load them, and can place one on the dashboard.

---

- #### MCP Companion library tools

  An AI tool connected to the MCP Companion can list the user's MCP servers, skills and prompts, and call the tools of those servers. Admins and developers can also save and remove them. Every Companion tool follows the account type and the role grants.

---

- #### Quick start with the released images

  The quick start has a Compose file for the released images on Docker Hub, with every setting described, and exact steps to run the FINOS Workspace from a clone.

### Bug Fixes and Improvements

- #### Chat search

  Finds every chat that holds the query, ranks the best matches first, and finds text with punctuation such as `C++` and `P/E`, also in older agent replies.

---

- #### Agent answers

  Every turn ends in an answer, or in a message that says why there is none, instead of a blank reply.

---

- #### Plugin widget context

  The agent reads what a plugin widget shows now, such as its current filter, together with the widget's data.

---

- #### Tool arguments

  Tool arguments defined with `$ref`, or that accept `null`, are checked and shown to the model as declared. Plugin component schemas are sent only when the agent uses the component.

---

- #### Web pages

  The agent fetches HTTPS pages again.

---

- #### Admin panel, roles and plugin review

  Admins edit only users and developers. Edit role has one members panel, and Setup Permissions holds every permission of a role. The plugin review shows the full text of each skill, and plugin skills stay current without a reload. The Widgets Library no longer spins when no backend answers.

---

- #### Agent orchestration removed

  The Orchestration switch and task assignment to other agents are gone. The task never reached the other agent's chat.

---

- #### Dependency updates

  Resolved the open npm audit findings and Dependabot advisories, and built the images on OpenSSL 4 and Node 26.15.1.

## Version 0.1.0-alpha.2 - November 26th, 2026

### New Features

- #### Email signup

  Opt-in signup by email, off by default. Turn it on with `SIGNUP_ENABLED` and `AUTHENTICATION_ALLOW_SIGNUP`, and configure a mailer.

---

- #### Disable and remove organizations and apps

  A superuser can disable, remove and restore organizations. Administrators can disable, enable and remove apps.

---

- #### Plugin widget data

  Plugin widgets can query their endpoint with their own request body, accept file responses, and give the agent the rows they parsed.

### Bug Fixes and Improvements

- #### Widget export

  PDF, HTML and Markdown widgets export the original file. Widgets without their own export no longer offer a PNG screenshot.

---

- #### Plugin Settings dialog

  Uses the app's own controls, with searchable presets.

---

- #### Dependency updates

  Updated hono, @hono/node-server, poetry, dnspython, opentelemetry-api and tornado to resolve 19 Dependabot alerts, and SQLAlchemy to 2.1.

## Version 0.1.0-alpha.1 - November 9th, 2026

### New Features

- #### Images on Docker Hub

  A pre-release to test publishing the images to Docker Hub.

## Version 1.0.0 - October 7th, 2026

### New Features

- #### FINOS Workspace as an open source project

  The first release of the FINOS Workspace as an open source project, under the Apache License 2.0. Run all of it with `docker compose up`; the README says how.

---

- #### Dashboards and widgets

  Build dashboards from Markdown, HTML, iFrame, news feed and PDF viewer widgets, and from every widget that your own backends provide. Save a dashboard as an app and share it with others.

---

- #### Your own backends

  Connect any backend that serves `widgets.json` and `apps.json`.

---

- #### Agent and MCP

  Chat with the agent, add custom agents and MCP servers, and keep prompts and skills. Administrators set the daily queries and tokens of each user, and choose the models, MCP servers and tools that a role may use.

---

- #### Users, roles and entities

  Sign in with a password and an authenticator app, or with Google, Microsoft Entra ID or Okta. Administrators manage the users and roles of their organization, and a superuser manages entities with their seats, expiry and entitlements in the Admin area.
