from typing import Annotated

from fastmcp import FastMCP
from pydantic import Field

from workspace_mcp.models import (
    AssignTasksToAgentsCommand,
    GetSkillContentCommand,
    TaskRequest,
)
from workspace_mcp.server._guidance import describe_tool
from workspace_mcp.server._helpers import CommandRunner, ToolResponse
from workspace_mcp.server.access import tool_options


def register(server: FastMCP, run: CommandRunner) -> None:
    @server.tool(
        description=describe_tool(
            "Assign tasks to configured external FINOS Workspace agents.",
            (
                "Get assigned_holder_url and assigned_agent_id from "
                "get_workspace_snapshot; do not invent them."
            ),
        ),
        **tool_options("assign_tasks_to_agents"),
    )
    async def assign_tasks_to_agents(
        task_requests: Annotated[
            list[TaskRequest],
            Field(
                description=(
                    "Array of objects shaped like {id, description, "
                    "assigned_holder_url, assigned_agent_id}."
                )
            ),
        ],
    ) -> ToolResponse:
        return await run(
            AssignTasksToAgentsCommand(
                command="assign_tasks_to_agents",
                task_requests=[task.model_dump() for task in task_requests],
            )
        )

    @server.tool(
        description=describe_tool(
            "Load one skill body from the FINOS Workspace skill library.",
            "Works for user, plugin and agent skills. Get the slug from list_skills or snapshot.skills.",
        ),
        **tool_options("get_skill_content"),
    )
    async def get_skill_content(
        slug: Annotated[
            str,
            Field(
                description=(
                    "Exact skill slug from list_skills or the latest workspace "
                    "snapshot (snapshot.skills)."
                )
            ),
        ],
        reason: str | None = None,
    ) -> ToolResponse:
        return await run(
            GetSkillContentCommand(
                command="get_skill_content",
                slug=slug,
                reason=reason,
            )
        )
