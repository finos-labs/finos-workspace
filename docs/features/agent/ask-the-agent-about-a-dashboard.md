---
title: Ask the Agent about a dashboard
sidebar_position: 1
---

# Ask the Agent about a dashboard

Ask the Agent a question about the data on a dashboard. You choose which widget it uses, read the steps it took, check the source of its answer and ask a follow-up question.

## What you need

You need the dashboard from [Connect a backend and build a dashboard](../../tutorials/build-a-backend/connect-a-backend-and-build-a-dashboard.mdx), or any dashboard that has a widget with data. You also need an AI model for the agent to use. If you did not set one in the first lesson, open `agent/.env` in your clone. Set `DEFAULT_MODEL` to a model in the form `<provider>:<model>`, and set the key of that provider in the same file. Then recreate the agent's containers, so that they read the file again:

```bash
docker compose up -d
```

Your account also has to be allowed to use the model. A new organization has a role named Agent User that grants every model of the agent. Every new user receives this role, so an account that you created with the first lesson can already use the model. [Choose the models and tools of a role](../administration/choose-the-models-and-tools-of-a-role.md) explains how to limit it.

## Open the Agent

The Agent is the panel on the right side of the web app. When the panel is closed, a blue tab on the right edge of the window opens it. The panel shows the name of the agent, which is Agent, and lists three hints:

- Click the speech bubble on a widget to add it as context.
- Use the `@` button, or type `@` and a widget's name, to pick widgets.
- Type `/` to browse the skills and MCP servers that you can use.

First ask a question that needs no data, to see that the Agent answers. Select the box that says "Ask a question...", type `What can you do?` and press Enter. The answer appears under the heading Agent. Below it, the panel offers one or more follow-up questions, which you can select instead of typing.

## Choose what the Agent looks at

On a page that is not a dashboard, the panel says that widget context is available on dashboards only. Open your dashboard from the sidebar. The panel now says "Using all widgets available", which means that the Agent may use every widget that you can see. The Agent also knows about the widgets of your connections that are not on the dashboard. It finds the widget that it needs by name and description.

To point the Agent at one widget, select the speech bubble in the widget's header. The bubble is highlighted, and the widget's name appears as a chip next to the `@` button in the panel. The Agent treats a widget that you added this way as the one that your question is about. Select the cross on the chip to remove it again. You can also select the `@` button, or type `@` in the question box, and pick a widget by name.

## Ask about the data

With the Revenue by region widget added as context, type `Which region has the highest revenue?` and press Enter. While the Agent works, its steps appear in the panel. The Agent asked for the widget's data, and your browser fetched it from the backend with the widget's current parameters. The answer therefore reflects the year that is set in the widget's header. When the Agent has finished, it writes the answer and shows the widget as its source.

Your answer's wording depends on the model that you configured, so it will not match any text in this lesson. The structure stays the same: the steps that the Agent took, then the answer, then the sources, then the follow-up questions.

## Read the steps

Above the answer, the line Step-by-step reasoning hides the steps of the Agent. Select it to see each step in order. You see a line for each action of the Agent, such as loading the widget's data. You can open a step to see its details, which include the tool that ran and the widget with the parameters that it used. A model that reasons in words between its steps shows those sentences here as well. The steps are the progress messages that the agent sends to your browser, as the [agent query protocol](../../reference/protocols/agent-query.mdx) describes.

When the model stops before it writes an answer, the Agent asks it once more for the answer. When that request fails too, the answer says which tools ran and why the model stopped, for example that it reached its output limit. An answer that the model's output limit cut short ends with a note in italics that says so. When a reply arrives empty, the chat says "The agent ended its reply without an answer. Ask again to retry." In each case, ask the question again, or raise **Max output tokens** in the model's settings.

## Check the source

Under the answer, a chip carries the name of the widget that the answer came from. Select it. A small panel lists the parameter values that were in effect when the Agent loaded the data, for example `year 2024`. The button Scroll to widget shows you the widget on the dashboard and highlights it. Because the values are recorded, you can tell which version of the data an answer describes even after you change the widget.

## Ask a follow-up question

Select a follow-up question under the answer, or type your own. The Agent continues the same chat. It does not read all earlier messages again on every question. It reads the question that you ask and what has happened since. It reads earlier messages, and the results of the tools that it ran for them, only when your question refers to them. A long chat therefore does not make each answer slower.

## Change the Agent's settings

Select the gear at the left of the panel's toolbar. The popover lists the settings that the agent offers. Follow-up Suggestions switches the follow-up questions on and off. Model chooses the model that answers your questions, among the models that your roles allow. Under them, **Model settings** lists the parameters of that model, such as Temperature or Reasoning effort. A field set to Model default keeps the model's own value, and Reset sets them all back. Your values apply to every chat that uses the model in this browser, and the Agent also names the chat with them. [Set a model's parameters](choose-the-agent-model.mdx#set-a-models-parameters) lists the parameters of each provider.

The control with the number next to the gear opens the MCP Tools list. There you switch whole MCP servers, or single tools of a server, on and off for your questions. The number is the count of the tools that are on. A new deployment lists two servers. Workspace Tools is first. Its tools let the Agent read and change your dashboards, and the list shows only the tools that your roles allow. Agent Tools gives the Agent web search and the ability to read web pages. When the deployment names an embedding model, Agent Tools also lets the Agent search the documents that you attach. The list keeps your choices for your account, also in a different browser. If your roles allow none of the tools of Workspace Tools, or you switch off all of them, the Agent cannot change your dashboards.

## Where to go next

You asked the Agent a question, chose its data, and checked the source of its answer. To change which models and tools the users of your organization may use, read [Choose the models and tools of a role](../administration/choose-the-models-and-tools-of-a-role.md). To see what the browser and the agent send each other, read the [Agent query protocol](../../reference/protocols/agent-query.mdx).
