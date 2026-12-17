import json
import os
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from uuid import UUID, uuid5

import pytest
from sqlalchemy import select

from api.models import ChatMessages
from tests.test_migration_dialects import (
    _BACKEND_DIR,
    _base_env,
    _wait_for_mysql,
    _wait_for_postgres,
    needs_docker,
)

NAMESPACE = UUID("6f1d2c1e-3b7a-4f53-9a51-1c8e1e0b2d40")
OTHER_USER = "00000000-0000-0000-0000-0000000000a2"
SEARCHER = "00000000-0000-0000-0000-0000000000a1"
START = 1_767_225_600_000
HOUR = 3_600_000
MINUTE = 60_000
NAMES: dict[str, str] = {}


def uid(name: str) -> str:
    return str(uuid5(NAMESPACE, name))


def asked(text: str, **extra) -> tuple[str, str, dict]:
    return "human", text, extra


def answered(text: str) -> tuple[str, str, dict]:
    return "ai", text, {}


def conversation(name: str, label: str, hour: int, *turns) -> tuple[str, dict]:
    NAMES[uid(name)] = name
    created = START + hour * HOUR
    messages = {}
    for n, (role, text, extra) in enumerate(turns):
        message_uuid = uid(f"{name}/{n}")
        messages[message_uuid] = {
            "uuid": message_uuid,
            "role": role,
            "content": text,
            "timestamp": created + n * MINUTE,
            "copilotId": "default-copilot",
            **extra,
        }
    return uid(name), {
        "createdAt": created,
        "label": label,
        "lastInteraction": created + len(turns) * MINUTE,
        "messages": messages,
    }


TOPICS = ["rents", "wages", "bonds", "gold", "credit", "savings", "pensions", "tariffs", "freight", "housing"]


def corpus() -> dict[str, dict]:
    chats = [
        conversation(
            f"inflation-{i}",
            f"Macro note {i}",
            i,
            *[
                turn
                for topic in (TOPICS[(i + k) % len(TOPICS)] for k in range(4))
                for turn in (asked(f"How does inflation move {topic}?"), answered(f"Inflation lifts {topic} over time."))
            ],
        )
        for i in range(30)
    ]
    chats += [
        conversation(
            "earnings-title", "Quarterly earnings review", 30, asked("Summarize the call"), answered("Revenue rose 4%.")
        ),
        *[
            conversation(
                f"earnings-mention-{k}",
                f"Notes {k}",
                40 + k,
                asked("Draft the quarterly earnings review for Acme"),
                answered("Here is the draft."),
            )
            for k in (1, 2, 3)
        ],
        conversation(
            "sql-phrase",
            "Loan book query",
            50,
            asked("Count loans and group by sector"),
            answered("select sector, count(*) from loans group by sector"),
        ),
        conversation(
            "group-scattered", "Team offsite", 60, asked("Book a group dinner"), answered("We can get there by train.")
        ),
        conversation("rule-word", "Fed path", 70, asked("Is a plain Taylor rule useful?"), answered("It is a guide.")),
        conversation("rule-inside", "Schedule", 80, asked("Overrule the schedule?"), answered("Yes, move it.")),
        conversation(
            "taylor-split", "Taylor notes", 90, asked("The rule of thumb for the two-year yield"), answered("Noted.")
        ),
        conversation(
            "taylor-only", "Tour revenue", 100, asked("Taylor Swift tour revenue per city"), answered("Here it is.")
        ),
        conversation("trip", "Weekend trip", 110, asked("Plan an itinerary for Lisbon"), answered("Day one: Alfama.")),
        conversation("budget", "Household", 120, asked("Set a monthly budget"), answered("Start with rent.")),
        conversation("cpp-asked", "Languages", 130, asked("Should I learn C++ or Rust?"), answered("Both are fine.")),
        conversation(
            "cpp-answered",
            "Templates",
            140,
            asked("How do templates work?"),
            answered("In C++ templates are compiled per type."),
        ),
        conversation(
            "central",
            "Rates",
            150,
            asked("What did they decide?"),
            answered("Central banks cut rates 25 basis points."),
        ),
        conversation("pe-asked", "Bank multiples", 160, asked("What P/E does JPM trade at?"), answered("About 15.")),
        conversation(
            "pe-answered",
            "Index valuation",
            170,
            asked("How expensive is the Nifty?"),
            answered("The Nifty trades at 21x forward P/E."),
        ),
        conversation(
            "pe-inside", "Survey", 180, asked("What did the survey find?"), answered("People expected percentage gains.")
        ),
        conversation("cut-50", "Policy", 190, asked("Will they cut 50% this year?"), answered("Unlikely.")),
        conversation("bps-500", "Spreads", 200, asked("Spreads widened 500 basis points"), answered("Noted.")),
        conversation("snake", "Naming", 210, asked("Rename the column to net_income"), answered("Done.")),
        conversation("netxincome", "Typos", 215, asked("netxincome is a typo"), answered("Fixed.")),
        conversation(
            "nestle", "Consumer staples", 220, asked("Who raised prices?"), answered("Nestlé raised prices 4%.")
        ),
        conversation(
            "decimal-50", "Corridor", 205, asked("Where is the range?"), answered("The range is 3.50% to 3.75%.")
        ),
        conversation("cpp17", "Standards", 145, asked("Which standard?"), answered("Use C++17 features.")),
        conversation("legacy-pe", "Old valuation", 175, asked("How rich is it?"), answered("Trades at 18x forward P/E.")),
        conversation("plan-c", "Options", 176, asked("Which plan?"), answered("Plan C, then plan D.")),
        conversation("nifty-50", "Index", 177, asked("How did India do?"), answered("Nifty 50 rose.")),
        conversation("zinsen", "Council", 178, asked("What did the council say?"), answered("Über die Zinsen.")),
        conversation("yield-hyphen", "Bond-yield notes", 86, asked("Summarize"), answered("Done.")),
        conversation("yield-paren", "Notes", 95, asked("(yield) is low"), answered("Agreed.")),
        conversation("yield-inside", "Typo log", 99, asked("check the payyield table"), answered("Checked.")),
        conversation(
            "rate-hike",
            "Plans",
            98,
            *[asked(f"corporate hike plan {k}") for k in range(3)],
            asked("the rate went up"),
        ),
        conversation(
            "long",
            "Commodities",
            230,
            *[
                turn
                for k in range(6)
                for turn in (asked(f"Copper outlook part {k}"), answered(f"Copper demand rises in part {k}."))
            ],
        ),
        conversation(
            "spread",
            "Metals",
            240,
            *[asked(f"alpha notes {k}") for k in range(5)],
            asked("omega notes"),
        ),
        conversation(
            "hidden",
            "Secret plan",
            250,
            asked("zanzibar route", isHidden=True),
            ("tool", "zanzibar coordinates", {}),
            asked("hello"),
        ),
        conversation("empty", "Zanzibar ideas", 260),
    ]
    return dict(chats)


BEFORE_REBUILD = "c4d81f6a2e95"
SAVED_STRIPPED = ["legacy-pe/1", "cpp-answered/1", "cpp17/1", "decimal-50/1", "plan-c/1", "nifty-50/1"]


def corpus_messages() -> dict[str, str]:
    return {key: message["content"] for chat in corpus().values() for key, message in chat["messages"].items()}


def stripped_rows() -> dict[str, str]:
    texts = corpus_messages()
    return {
        uid(name): "".join(e.lower() for e in texts[uid(name)] if e.isalnum() or e.isspace()) for name in SAVED_STRIPPED
    }


def rebuilt_rows() -> dict[str, str]:
    texts = corpus_messages()
    return {uid(name): texts[uid(name)] for name in SAVED_STRIPPED}


def others() -> dict[str, dict]:
    return dict(
        [
            conversation("other-inflation", "Inflation", 300, asked("Is inflation sticky?"), answered("Inflation is.")),
        ]
    )


NEWEST_FIRST = [f"inflation-{i}" for i in reversed(range(30))]

CASES = [
    ("inflation", NEWEST_FIRST),
    ("INFLATION", NEWEST_FIRST),
    (
        "Quarterly earnings review",
        ["earnings-title", "earnings-mention-3", "earnings-mention-2", "earnings-mention-1"],
    ),
    ("group by", ["sql-phrase", "group-scattered"]),
    ("rule", ["taylor-split", "rule-word", "rule-inside"]),
    ("Taylor rule", ["rule-word", "taylor-split"]),
    ("itinerary|budget", ["budget", "trip"]),
    ("C++", ["cpp17", "cpp-answered", "cpp-asked"]),
    ("P/E", ["legacy-pe", "pe-answered", "pe-asked"]),
    ("forward", ["legacy-pe", "pe-answered"]),
    ("50%", ["decimal-50", "cut-50"]),
    ("net_income", ["snake"]),
    ("yield", ["yield-hyphen", "yield-paren", "taylor-split", "yield-inside"]),
    ("rate hike", ["rate-hike"]),
    ("zanzibar", ["empty"]),
    ("über", ["zinsen"]),
    ("'itinerary", ["trip"]),
    ("=budget$", ["budget"]),
    ("!Swift Taylor rule", ["rule-word", "taylor-split"]),
    ("alpha omega notes q3 r4 s5 t6 u7|budget", ["budget"]),
    ("x" * 200, []),
    ("copper", ["long"]),
    ("alpha omega", ["spread"]),
    ("||", []),
    ("''", []),
    ('""', []),
    ("%_", []),
    ("\\\\", []),
    ("+-*~<>()@", []),
]


def found_names(results: list[dict]) -> list[str]:
    return [NAMES.get(chat["uuid"], chat["uuid"]) for chat in results]


def texts(chat: dict) -> list[str]:
    return [message["content"] for message in chat["messages"]]


def check_messages(results: dict[str, list[dict]]) -> None:
    for chat in results["inflation"]:
        assert 1 <= len(chat["messages"]) <= 3
        assert all("inflation" in text.lower() for text in texts(chat))

    (long,) = results["copper"]
    assert len(long["messages"]) == 3
    assert all("copper" in text.lower() for text in texts(long))

    (spread,) = results["alpha omega"]
    assert "omega notes" in texts(spread)
    assert any(text.startswith("alpha notes") for text in texts(spread))

    (hike,) = results["rate hike"]
    assert "the rate went up" in texts(hike)

    (empty,) = results["zanzibar"]
    assert empty["messages"] == []


async def seed(auth_client, chats: dict[str, dict]) -> None:
    cleared = await auth_client.delete("/app/copilot-chats")
    assert cleared.status_code == 200, cleared.text
    saved = await auth_client.post("/app/copilot-chats", json={"chats": chats})
    assert saved.status_code == 200, saved.text


async def search(auth_client, query: str, **params) -> list[dict]:
    response = await auth_client.get("/app/copilot-chats/search", params={"query": query, **params})
    assert response.status_code == 200, response.text
    return response.json()


class TestChatSearch:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(("query", "expected"), CASES, ids=[query for query, _ in CASES])
    async def test_finds_the_chats_that_hold_every_word_best_first(self, auth_client, query, expected):
        await seed(auth_client, corpus())

        assert found_names(await search(auth_client, query)) == expected

    @pytest.mark.asyncio
    async def test_returns_the_messages_that_match(self, auth_client):
        await seed(auth_client, corpus())

        check_messages(
            {
                query: await search(auth_client, query)
                for query in ("inflation", "copper", "alpha omega", "rate hike", "zanzibar")
            }
        )

    @pytest.mark.asyncio
    async def test_folds_case_and_accents_as_the_database_compares_text(self, auth_client):
        await seed(auth_client, corpus())

        assert found_names(await search(auth_client, "Nestle")) == ["nestle"]
        assert found_names(await search(auth_client, "NESTLÉ")) == ["nestle"]

    @pytest.mark.asyncio
    async def test_returns_at_most_fifty_chats_newest_first(self, auth_client):
        ledgers = dict(
            conversation(f"ledger-{i}", f"Book {i}", i, asked(f"Reconcile ledger {i}"), answered("Balanced."))
            for i in range(55)
        )
        await seed(auth_client, ledgers)

        results = await search(auth_client, "ledger")

        assert [chat["uuid"] for chat in results] == [uid(f"ledger-{i}") for i in reversed(range(5, 55))]

    @pytest.mark.asyncio
    async def test_limits_the_search_to_chats_created_in_the_dates_given(self, auth_client):
        await seed(auth_client, corpus())
        since = datetime.fromtimestamp((START + 20 * HOUR) / 1000, UTC).isoformat()
        until = datetime.fromtimestamp((START + 22 * HOUR + 30 * MINUTE) / 1000, UTC).isoformat()

        assert found_names(await search(auth_client, "inflation", start_date=since)) == NEWEST_FIRST[:10]
        assert found_names(await search(auth_client, "inflation", start_date=since, end_date=until)) == [
            "inflation-22",
            "inflation-21",
            "inflation-20",
        ]
        assert found_names(await search(auth_client, "inflation", start_date=since, end_date="2026-01-01")) == [
            "inflation-23",
            "inflation-22",
            "inflation-21",
            "inflation-20",
        ]
        assert found_names(await search(auth_client, "inflation", start_date="2026-01-02")) == NEWEST_FIRST[:6]
        assert (
            found_names(await search(auth_client, "inflation", start_date="2026-01-01T15:00:00-05:00"))
            == (NEWEST_FIRST[:10])
        )

    @pytest.mark.asyncio
    async def test_never_finds_another_users_chats(self, auth_client, second_user_client):
        await seed(second_user_client, others())
        await seed(auth_client, corpus())

        mine = await search(auth_client, "inflation")
        theirs = await search(second_user_client, "inflation")

        assert found_names(mine) == NEWEST_FIRST
        assert found_names(theirs) == ["other-inflation"]

    @pytest.mark.asyncio
    async def test_saves_messages_that_hold_half_an_emoji(self, auth_client, db_session):
        key, chat = conversation("half-emoji", "Emoji", 300, asked("Lone \ud83d half"), answered("Reply \ud83d cut"))
        cleared = await auth_client.delete("/app/copilot-chats")
        assert cleared.status_code == 200, cleared.text

        saved = await auth_client.post(
            "/app/copilot-chats",
            content=json.dumps({"chats": {key: chat}}),
            headers={"Content-Type": "application/json"},
        )

        assert saved.status_code == 200, saved.text
        query = (
            select(ChatMessages.searchable_content)
            .where(ChatMessages.chat_uuid == UUID(key))
            .order_by(ChatMessages.created_date)
        )
        assert (await db_session.execute(query)).scalars().all() == ["Lone  half", "Reply  cut"]

    @pytest.mark.asyncio
    async def test_refuses_a_query_shorter_than_two_characters(self, auth_client):
        response = await auth_client.get("/app/copilot-chats/search", params={"query": "a"})

        assert response.status_code == 422


def run(env: dict[str, str], *command: str, spec: dict | None = None) -> str:
    result = subprocess.run(  # noqa: S603
        [sys.executable, "-m", *command],
        cwd=_BACKEND_DIR,
        env={**os.environ, **env},
        input=json.dumps(spec) if spec is not None else None,
        capture_output=True,
        text=True,
        timeout=180,
        check=False,
    )
    assert result.returncode == 0, "\n".join(line[:300] for line in result.stderr.splitlines()[-30:])
    return result.stdout


def check_dialect(env: dict[str, str], forget_migrations=lambda: None) -> None:
    run(env, "alembic", "upgrade", BEFORE_REBUILD)
    run(
        env,
        "tests.chat_search_probe",
        spec={"step": "seed", "owners": {SEARCHER: corpus(), OTHER_USER: others()}, "stripped": stripped_rows()},
    )
    forget_migrations()
    run(env, "alembic", "upgrade", "head")
    results = json.loads(
        run(
            env,
            "tests.chat_search_probe",
            spec={
                "step": "search",
                "searcher": SEARCHER,
                "queries": [query for query, _ in CASES],
                "stored": list(stripped_rows()),
            },
        )
    )

    assert results["stored"] == rebuilt_rows()
    assert {query: found_names(results["found"][query]) for query, _ in CASES} == dict(CASES)
    check_messages(results["found"])


def reachable(container, port: int) -> tuple[str, int]:
    host = container.get_container_host_ip()
    return ("127.0.0.1" if host == "localhost" else host), int(container.get_exposed_port(port))


def server_env(database_type: str, database: tuple[str, int], redis: tuple[str, int]) -> dict[str, str]:
    return {
        **_base_env(),
        "DATABASE_TYPE": database_type,
        "DB_HOST": database[0],
        "DB_PORT": str(database[1]),
        "DB_NAME": "test_db",
        "READ_DB_USER": "root",
        "READ_DB_PASSWORD": "test_password",
        "WRITE_DB_USER": "root",
        "WRITE_DB_PASSWORD": "test_password",
        "REDIS_HOST": redis[0],
        "REDIS_PORT": str(redis[1]),
        "REDIS_PASS": "",
    }


class TestChatSearchOnEveryDatabase:
    def test_sqlite(self):
        with tempfile.TemporaryDirectory() as folder:
            check_dialect(
                {
                    **_base_env(),
                    "DATABASE_TYPE": "sqlite",
                    "DB_PATH": os.path.join(folder, "search.db"),
                    "REDIS_HOST": "127.0.0.1",
                    "REDIS_PORT": "6379",
                    "REDIS_PASS": "",
                }
            )

    @needs_docker
    def test_postgresql(self):
        from testcontainers.community.postgres import PostgresContainer
        from testcontainers.community.redis import RedisContainer

        with (
            PostgresContainer(image="postgres:16", username="root", password="test_password", dbname="test_db") as pg,
            RedisContainer("valkey/valkey:9.1.2-alpine") as redis,
        ):
            database = reachable(pg, 5432)
            _wait_for_postgres(*database)
            check_dialect(
                server_env("postgresql", database, reachable(redis, 6379)),
                redis.get_client().flushall,
            )

    @needs_docker
    def test_mysql(self):
        from testcontainers.community.mysql import MySqlContainer
        from testcontainers.community.redis import RedisContainer

        with (
            MySqlContainer(
                image="mysql:8.4",
                username="root",
                root_password="test_password",
                password="test_password",
                dbname="test_db",
            ).with_env("MYSQL_ROOT_HOST", "%") as mysql,
            RedisContainer("valkey/valkey:9.1.2-alpine") as redis,
        ):
            database = reachable(mysql, 3306)
            _wait_for_mysql(*database)
            check_dialect(
                server_env("mysql", database, reachable(redis, 6379)),
                redis.get_client().flushall,
            )
