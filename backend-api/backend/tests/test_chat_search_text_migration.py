import gzip
import json
import os
import subprocess
import sys
from uuid import uuid4

import pytest
import sqlalchemy as sa
import sqlalchemy_utils

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BEFORE = "c4d81f6a2e95"
REVISION = "823ccb50781a"
PAGES_OF_ROWS = 1_201

UUID = sqlalchemy_utils.types.uuid.UUIDType()
OWNER = uuid4()
CHAT = uuid4()

messages = sa.table(
    "copilot_messages",
    sa.column("uuid", UUID),
    sa.column("user_uuid", UUID),
    sa.column("chat_uuid", UUID),
    sa.column("role", sa.String),
    sa.column("content", sa.LargeBinary),
    sa.column("searchable_content", sa.Text),
)


def _alembic(db_path: str, *args: str) -> None:
    env = {
        **os.environ,
        "MODE": "test",
        "DATABASE_TYPE": "sqlite",
        "DB_PATH": db_path,
        "REDIS_HOST": "127.0.0.1",
        "STORAGE_PROVIDER": "aws",
    }
    result = subprocess.run(  # noqa: S603
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert result.returncode == 0, f"alembic {args} failed:\n{result.stderr}"


@pytest.fixture
def database(tmp_path):
    db_path = str(tmp_path / "chat_search_text.db")
    _alembic(db_path, "upgrade", BEFORE)
    engine = sa.create_engine(f"sqlite:///{db_path}")
    yield db_path, engine
    engine.dispose()


def _stored(message: dict) -> bytes:
    return gzip.compress(json.dumps(message).encode("utf-8"))


def _stripped(text: str) -> str:
    return "".join(e.lower() for e in text if e.isalnum() or e.isspace())


def _row(name: str, role: str, content: bytes | None, searchable: str | None) -> dict:
    return {
        "uuid": uuid4(),
        "user_uuid": OWNER,
        "chat_uuid": CHAT,
        "role": role,
        "content": content,
        "searchable_content": searchable,
        "name": name,
    }


AGENT = "Trades at 18x forward P/E; the C++ engine prices 3.50% caps. See <a href='https://example.org/q3'>Q3</a>."
LONG = "é" * 40_000
HALF_EMOJI = "Reply \ud83d cut at 5%"


def _seed(engine: sa.Engine) -> dict[str, dict]:
    rows = [
        _row("agent", "ai", _stored({"role": "ai", "content": AGENT}), _stripped(AGENT)),
        _row("asked", "human", _stored({"role": "human", "content": "What P/E?"}), "What P/E?"),
        _row("hidden", "ai", _stored({"role": "ai", "content": "Hidden 5%", "isHidden": True}), None),
        _row("unreadable", "ai", b"not gzip", "kept text"),
        _row("empty", "ai", _stored({"role": "ai", "content": ""}), "kept too"),
        _row("long", "ai", _stored({"role": "ai", "content": LONG}), _stripped(LONG)[:100]),
        _row("tool", "tool", _stored({"role": "tool", "content": "C++ 5%"}), "c 5"),
        _row("half-emoji", "ai", _stored({"role": "ai", "content": HALF_EMOJI}), _stripped(HALF_EMOJI)),
        *[
            _row(f"page-{i}", "ai", _stored({"role": "ai", "content": f"Row {i} costs 5.5%."}), f"row {i} costs 55")
            for i in range(PAGES_OF_ROWS)
        ],
    ]
    with engine.begin() as conn:
        conn.execute(messages.insert(), [{k: v for k, v in row.items() if k != "name"} for row in rows])
    return {row["name"]: row for row in rows}


def _texts(engine: sa.Engine, rows: dict[str, dict]) -> dict[str, str | None]:
    names = {row["uuid"]: name for name, row in rows.items()}
    with engine.connect() as conn:
        found = conn.execute(sa.select(messages.c.uuid, messages.c.searchable_content)).all()
    return {names[uuid]: text for uuid, text in found}


def _expected() -> dict[str, str | None]:
    return {
        "agent": "Trades at 18x forward P/E; the C++ engine prices 3.50% caps. See https://example.org/q3.",
        "asked": "What P/E?",
        "hidden": None,
        "unreadable": "kept text",
        "empty": "kept too",
        "long": "é" * 32_767,
        "tool": "c 5",
        "half-emoji": "Reply  cut at 5%",
        **{f"page-{i}": f"Row {i} costs 5.5%." for i in range(PAGES_OF_ROWS)},
    }


def test_the_agent_messages_get_their_text_back_as_written(database):
    db_path, engine = database
    rows = _seed(engine)

    _alembic(db_path, "upgrade", REVISION)

    assert _texts(engine, rows) == _expected()


def test_running_it_again_changes_nothing(database):
    db_path, engine = database
    rows = _seed(engine)
    _alembic(db_path, "upgrade", REVISION)

    _alembic(db_path, "downgrade", BEFORE)
    _alembic(db_path, "upgrade", REVISION)

    assert _texts(engine, rows) == _expected()
