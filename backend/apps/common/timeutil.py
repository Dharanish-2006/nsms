from django.conf import settings
from datetime import datetime, timedelta, timezone as dt_timezone

from django.utils import timezone
from django.utils.dateparse import parse_datetime

# Anything below this is read as epoch *seconds* (1e11 s is year 5138; 1e11 ms is 1973).
_SECONDS_LIMIT = 1e11


def to_ms(value):
    if value is None:
        return None
    return int(value.timestamp() * 1000)


def from_ms(ms):
    return datetime.fromtimestamp(ms / 1000, tz=dt_timezone.utc)


def parse_timestamp(value):
    if isinstance(value, bool):
        raise ValueError("timestamp must be a number or ISO string")
    if isinstance(value, (int, float)):
        if value != value or value in (float("inf"), float("-inf")):
            raise ValueError("timestamp is not finite")
        seconds = value if abs(value) < _SECONDS_LIMIT else value / 1000
        return datetime.fromtimestamp(seconds, tz=dt_timezone.utc)
    if isinstance(value, str):
        text = value.strip()
        if text.replace(".", "", 1).isdigit():
            return parse_timestamp(float(text))
        parsed = parse_datetime(text)
        if parsed is None:
            raise ValueError("timestamp is not a valid ISO 8601 date")
        if timezone.is_naive(parsed):
            parsed = parsed.replace(tzinfo=dt_timezone.utc)
        return parsed.astimezone(dt_timezone.utc)
    raise ValueError("timestamp must be a number or ISO string")


def local_hour_start(dt):
    return timezone.localtime(dt).replace(minute=0, second=0, microsecond=0)


def shift_date(dt):
    """The production day a moment belongs to. With DAY_START_HOUR = 6, 05:59 still belongs
    to the previous day and 06:00 starts the new one."""
    return (timezone.localtime(dt) - timedelta(hours=settings.DAY_START_HOUR)).date()


def day_start_at(day):
    """Start (aware, local) of the production day `day`."""
    start = datetime.combine(day, datetime.min.time()) + timedelta(hours=settings.DAY_START_HOUR)
    return timezone.make_aware(start)


def local_day_start(dt, days_back=0):
    return day_start_at(shift_date(dt) - timedelta(days=days_back))
