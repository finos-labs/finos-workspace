import asyncio
import json
import sys
from uuid import UUID, uuid4

from sqlalchemy import select, update

from api import crud, schemas
from api.models import ChatMessages, User
from api.models.entity_models import Entity, PermissionsEntityMap
from utilities.config import settings


async def _add_user(db, user_uuid: UUID) -> None:
    entity = Entity(uuid=uuid4(), name=f"entity {user_uuid}")
    db.add(entity)
    await db.commit()
    permissions = PermissionsEntityMap(uuid=uuid4(), entity_uuid=entity.uuid, name=f"permissions {user_uuid}")
    db.add(permissions)
    await db.commit()
    db.add(
        User(
            uuid=user_uuid,
            email=f"{user_uuid}@example.org",
            clean_email=f"{user_uuid}@example.org",
            password="unused",  # noqa: S106
            confirmed=True,
            permissions_uuid=permissions.uuid,
        )
    )
    await db.commit()


async def seed(db, spec: dict) -> dict:
    for owner, chats in spec["owners"].items():
        await _add_user(db, UUID(owner))
        await crud.bulk_copilot_chats_insert_update(db, UUID(owner), schemas.CopilotChatsCreate(chats=chats))

    for message_uuid, text in spec["stripped"].items():
        await db.execute(
            update(ChatMessages).where(ChatMessages.uuid == UUID(message_uuid)).values(searchable_content=text)
        )
    await db.commit()
    return {}


async def search(db, spec: dict) -> dict:
    searcher = UUID(spec["searcher"])
    found = {}
    for query in spec["queries"]:
        chats = await crud.search_copilot_chats(db, searcher, query)
        found[query] = [chat.model_dump(mode="json", by_alias=True) for chat in chats]
    stored = {}
    for message_uuid in spec["stored"]:
        query = select(ChatMessages.searchable_content).where(ChatMessages.uuid == UUID(message_uuid))
        stored[message_uuid] = (await db.execute(query)).scalar_one()
    return {"found": found, "stored": stored}


async def main(spec: dict) -> dict:
    sessions = settings.get_write_session()
    async with sessions.session() as db:
        result = await (seed if spec["step"] == "seed" else search)(db, spec)
    await sessions.close()
    return result


if __name__ == "__main__":
    sys.stdout.write(json.dumps(asyncio.run(main(json.load(sys.stdin)))))
