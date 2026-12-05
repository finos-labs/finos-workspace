import gzip
import json
import logging
import re

import sqlalchemy as sa
import sqlalchemy_utils

from alembic import op  # type: ignore

revision = "823ccb50781a"
down_revision = "c4d81f6a2e95"
branch_labels = None
depends_on = None

log = logging.getLogger("alembic.runtime.migration")

BATCH_ROWS = 500
TEXT_MAX_BYTES = 65_535
LINK = re.compile(r"(?:<a\s+(?:[^>]*?\s+)?href=(['\"])(.*?)\1.*?>)(.*?)(?:<\/a>)")
TAG = re.compile(r"(?:<.*?>)(.*?)(?:<\/.*?>)")

messages = sa.table(
    "copilot_messages",
    sa.column("uuid", sqlalchemy_utils.types.uuid.UUIDType()),
    sa.column("role", sa.Enum("ai", "human", "summary", "system", "tool", name="message_role")),
    sa.column("content", sa.LargeBinary()),
    sa.column("searchable_content", sa.Text()),
)


def searchable_text(content: bytes | None) -> str | None:
    if content is None:
        return None
    try:
        message = json.loads(gzip.decompress(content).decode("utf-8"))
    except (OSError, EOFError, UnicodeDecodeError, ValueError):
        return None
    text = message.get("content") if isinstance(message, dict) else None
    if not isinstance(text, str) or not text:
        return None
    text = TAG.sub(r"\1", LINK.sub(r"\2", text))
    return text.encode(errors="ignore")[:TEXT_MAX_BYTES].decode(errors="ignore")


def upgrade():
    bind = op.get_bind()
    rebuild = (
        messages.update()
        .where(messages.c.uuid == sa.bindparam("message"))
        .values(searchable_content=sa.bindparam("text"))
    )
    last = None
    read = rebuilt = 0
    while True:
        page = (
            sa.select(messages.c.uuid, messages.c.content, messages.c.searchable_content)
            .where(messages.c.role == "ai", messages.c.searchable_content.is_not(None))
            .order_by(messages.c.uuid)
            .limit(BATCH_ROWS)
        )
        if last is not None:
            page = page.where(messages.c.uuid > last)
        rows = bind.execute(page).all()
        if not rows:
            break
        last = rows[-1].uuid
        read += len(rows)
        changes = [
            {"message": row.uuid, "text": text}
            for row in rows
            if (text := searchable_text(row.content)) is not None and text != row.searchable_content
        ]
        if changes:
            bind.execute(rebuild, changes)
            rebuilt += len(changes)
    log.info("Rebuilt the search text of %d of %d agent messages", rebuilt, read)


def downgrade():
    pass
