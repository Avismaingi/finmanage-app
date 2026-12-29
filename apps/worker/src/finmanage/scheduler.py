"""APScheduler wiring. All cron times are IST (Asia/Kolkata).

Only jobs whose module actually exists are registered — the rest land as their
phases do. Each entry is (cron kwargs, "module:function"); a job that fails to
import is skipped with a warning rather than crashing startup, so a half-built
schedule never takes the worker down. See IMPLEMENTATION_PLAN.md §5.1.
"""

from __future__ import annotations

import importlib

import structlog
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from finmanage.config import get_settings

log = structlog.get_logger()

# Only implemented jobs are listed. Phase 2+ appends here as modules land.
SCHEDULE: list[tuple[dict[str, str], str]] = [
    # Market hours, Mon-Fri: keep holdings fresh while the token is valid.
    (
        {"day_of_week": "mon-fri", "hour": "9-15", "minute": "*/30"},
        "finmanage.jobs.sync_holdings:run",
    ),
    # Spend: pull card/bank alerts + any new statement PDFs. Thrice daily is plenty
    # — alerts are sparse and statements monthly; the manual "Sync now" covers gaps.
    (
        {"hour": "8,14,21", "minute": "15"},
        "finmanage.jobs.sync_spend:run",
    ),
    # News: hourly through the Indian market day plus an evening catch-up. The
    # feeds carry ~130 items at a time and dedup on raw_hash, so a frequent poll
    # costs almost nothing and keeps the feed from arriving in one daily lump.
    (
        {"hour": "7-22", "minute": "5"},
        "finmanage.jobs.ingest_news:run",
    ),
]


def build_scheduler() -> BackgroundScheduler:
    settings = get_settings()
    scheduler = BackgroundScheduler(timezone=settings.tz)

    for cron_kwargs, target in SCHEDULE:
        module_path, func_name = target.split(":")
        try:
            module = importlib.import_module(module_path)
            func = getattr(module, func_name)
        except (ImportError, AttributeError) as exc:
            log.warning("scheduler.job_unavailable", target=target, error=str(exc))
            continue
        scheduler.add_job(
            func,
            CronTrigger(timezone=settings.tz, **cron_kwargs),
            id=target,
            replace_existing=True,
            max_instances=1,
            coalesce=True,  # a missed run (worker asleep) fires once on wake, not N times
        )
        log.info("scheduler.job_registered", target=target, cron=cron_kwargs)

    return scheduler
