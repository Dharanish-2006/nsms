import csv
import io
from datetime import date, datetime, timedelta

import pytest
from django.core import mail
from django.test import override_settings
from django.utils import timezone

from apps.alerts.autoreport import current_period, last_finished_period, send_due_reports
from apps.alerts.models import NotificationSettings
from apps.plants.models import ConnectionPeriod
from apps.telemetry.models import HourlyReport

from .conftest import connect

pytestmark = pytest.mark.django_db


def at(y, m, d, hour):
    return timezone.make_aware(datetime(y, m, d, hour, 0))


def test_periods():
    today = date(2026, 11, 8)
    assert last_finished_period("day", today).key == "2026-11-07"
    w = last_finished_period("week", today)
    assert (w.key, w.start.date(), (w.end - timedelta(seconds=1)).date()) == ("2026-W44", date(2026, 10, 26), date(2026, 11, 1))
    m = last_finished_period("month", today)
    assert (m.key, m.start.date(), m.end.date()) == ("2026-10", date(2026, 10, 1), date(2026, 11, 1))
    assert last_finished_period("month", date(2026, 1, 15)).key == "2025-12"
    assert current_period("week", today).key == "2026-W45" and current_period("month", today).key == "2026-11"


def hours(machine, day, kwh):
    HourlyReport.objects.create(
        machine=machine, hour=at(day.year, day.month, day.day, 10), kwh=kwh, run_kwh=kwh, run_seconds=3600,
        samples=10, sum_kw=100, max_kw=12, max_current=20, pf_samples=10, sum_pf=9,
    )  # fmt: skip


@pytest.fixture
def owner(operator, gateway, machines):
    connect(operator, gateway)
    ConnectionPeriod.objects.update(start=at(2026, 9, 1, 0))
    return operator


def now_at(day, hour):
    return at(day.year, day.month, day.day, hour)


def test_every_owner_gets_last_months_report_on_the_1st_without_opting_in(owner, machines):
    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    assert not NotificationSettings.objects.filter(owner=owner).exists()  # nothing was switched on
    assert send_due_reports(now_at(date(2026, 11, 1), 7)) == 1
    msg = mail.outbox[0]
    assert msg.to == [owner.email] and "October 2026" in msg.subject and "40.0 kWh" in msg.body
    names = [a[0] for a in msg.attachments]
    assert names == ["rice-mill-report-2026-10.pdf", "rice-mill-report-2026-10.csv"]
    pdf = msg.attachments[0][1]
    assert pdf[:4] == b"%PDF"
    rows = {r["Machine"]: r for r in csv.DictReader(io.StringIO(msg.attachments[1][1]))}
    assert rows["Sheller"]["Plant"] == "Plant 1" and float(rows["Sheller"]["Energy (kWh)"]) == 40


def test_sent_once_per_month_and_next_month_again(owner, machines):
    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    hours(machines["sheller-1"], date(2026, 11, 12), 30)
    assert send_due_reports(now_at(date(2026, 11, 1), 7)) == 1
    assert send_due_reports(now_at(date(2026, 11, 1), 9)) == 0
    assert send_due_reports(now_at(date(2026, 11, 20), 9)) == 0
    assert send_due_reports(now_at(date(2026, 12, 1), 7)) == 1
    assert "2026-11" in mail.outbox[1].attachments[0][0]


def test_a_missed_first_is_caught_up_on_a_later_day(owner, machines):
    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    assert send_due_reports(now_at(date(2026, 11, 3), 8)) == 1


@override_settings(AUTO_REPORT_HOUR=6)
def test_waits_for_the_configured_hour(owner, machines):
    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    assert send_due_reports(now_at(date(2026, 11, 1), 5)) == 0
    assert send_due_reports(now_at(date(2026, 11, 1), 5), ignore_hour=True) == 1


@override_settings(DAY_START_HOUR=6)
def test_month_boundary_is_the_6am_production_day(owner, machines):
    # 05:00 on 1 Nov still belongs to October's last production day; 06:30 on 1 Nov to November.
    for day, hour, kwh in ((date(2026, 11, 1), 5, 10), (date(2026, 11, 1), 6, 99)):
        HourlyReport.objects.create(
            machine=machines["sheller-1"], hour=at(day.year, day.month, day.day, hour), kwh=kwh, run_kwh=kwh,
            run_seconds=3600, samples=10, sum_kw=10, max_kw=12, max_current=20, pf_samples=10, sum_pf=9,
        )  # fmt: skip
    send_due_reports(now_at(date(2026, 12, 1), 8))  # November
    send_due_reports(now_at(date(2026, 11, 1), 8))  # October
    by_key = {m.attachments[1][0]: m.attachments[1][1] for m in mail.outbox}
    oct_rows = {r["Machine"]: r for r in csv.DictReader(io.StringIO(by_key["rice-mill-report-2026-10.csv"]))}
    assert float(oct_rows["Sheller"]["Energy (kWh)"]) == 10


def test_pdf_has_the_report_rows(owner, machines):
    from apps.alerts.autoreport import report_lines
    from apps.telemetry.reports import owner_report_rows

    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    rows = owner_report_rows(owner, at(2026, 10, 1, 6), at(2026, 11, 1, 6), [machines["sheller-1"]])
    labels = [m for m, _ in report_lines(machines["sheller-1"], rows[0])]
    assert labels == ["Running time", "Total energy used", "Industrial standard", "Average power factor", "Motor load"]


def test_only_the_owners_connected_hours_are_reported(owner, machines):
    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    ConnectionPeriod.objects.update(start=at(2026, 10, 20, 12))
    assert send_due_reports(now_at(date(2026, 11, 1), 8)) == 0  # nothing of theirs that month
    assert mail.outbox == []


def test_failed_send_is_retried_next_run(owner, machines, monkeypatch):
    from django.core.mail import EmailMessage

    hours(machines["sheller-1"], date(2026, 10, 12), 40)

    def boom(self, *a, **k):
        raise OSError("smtp down")

    monkeypatch.setattr(EmailMessage, "send", boom)
    assert send_due_reports(now_at(date(2026, 11, 1), 8)) == 0
    assert NotificationSettings.objects.get(owner=owner).last_report_key == ""
    monkeypatch.undo()
    assert send_due_reports(now_at(date(2026, 11, 1), 9)) == 1


def test_owner_with_nothing_connected_gets_no_empty_report(operator):
    assert send_due_reports(now_at(date(2026, 11, 1), 8)) == 0 and mail.outbox == []


def test_pending_or_admin_accounts_get_nothing(owner, admin, machines):
    from apps.accounts.models import User

    hours(machines["sheller-1"], date(2026, 10, 12), 40)
    User.objects.filter(pk=owner.pk).update(status="pending")
    assert send_due_reports(now_at(date(2026, 11, 1), 8)) == 0
