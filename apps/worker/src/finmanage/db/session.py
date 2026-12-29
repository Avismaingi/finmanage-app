"""SQLAlchemy engine/session factory for the worker.

The worker connects with the service role (RLS-exempt) and is the only writer of
financial data.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from finmanage.config import get_settings


def _make_engine() -> Engine:
    url = get_settings().supabase_db_url
    # psycopg 3 driver
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    return create_engine(url, pool_pre_ping=True, future=True)


engine: Engine = _make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, class_=Session)


@contextmanager
def session_scope() -> Iterator[Session]:
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@contextmanager
def raw_connection() -> Iterator[psycopg.Connection]:
    """A plain psycopg connection for the raw-SQL helpers in db/queries.py — commits on
    success, rolls back and re-raises on any exception, always closes."""
    conn = psycopg.connect(get_settings().supabase_db_url)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
