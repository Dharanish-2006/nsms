import csv
import io
import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from django.conf import settings
from django.core.mail import EmailMessage
from django.utils import timezone

from apps.accounts.models import User
from apps.common.timeutil import day_start_at
from apps.plants.access import accessible_machines
from apps.telemetry import metrics
from apps.telemetry.reports import owner_report_rows

from .models import NotificationSettings

logger = logging.getLogger(__name__)

HEADER = [
    "Machine", "Plant", "Motor (HP)", "Energy (kWh)", "Running energy (kWh)", "Reactive (kVArh)",
    "Apparent (kVAh)", "Run time (h)", "Average kW", "Peak kW", "Average power factor", "Peak current (A)",
]  # fmt: skip


@dataclass(frozen=True)
class Period:
    key: str
    label: str
    start: datetime
    end: datetime


def _midnight(day):
    """Start of the production day (06:00), so e-mailed figures match the dashboard and the PDF."""
    return day_start_at(day)


def _period_for(freq, first_day, last_day):
    start, end = _midnight(first_day), _midnight(last_day + timedelta(days=1))
    if freq == "day":
        return Period(first_day.isoformat(), first_day.strftime("%d %b %Y"), start, end)
    if freq == "week":
        year, week, _ = first_day.isocalendar()
        label = f"{first_day.strftime('%d %b')} to {last_day.strftime('%d %b %Y')}"
        return Period(f"{year}-W{week:02d}", label, start, end)
    return Period(first_day.strftime("%Y-%m"), first_day.strftime("%B %Y"), start, end)


def last_finished_period(freq, today=None):
    today = today or timezone.localdate()
    if freq == "day":
        d = today - timedelta(days=1)
        return _period_for(freq, d, d)
    if freq == "week":
        monday = today - timedelta(days=today.weekday())
        return _period_for(freq, monday - timedelta(days=7), monday - timedelta(days=1))
    first_this = today.replace(day=1)
    last_prev = first_this - timedelta(days=1)
    return _period_for(freq, last_prev.replace(day=1), last_prev)


def current_period(freq, today=None):
    today = today or timezone.localdate()
    if freq == "day":
        return _period_for(freq, today, today)
    if freq == "week":
        monday = today - timedelta(days=today.weekday())
        return _period_for(freq, monday, monday + timedelta(days=6))
    first = today.replace(day=1)
    nxt = (first + timedelta(days=32)).replace(day=1)
    return _period_for(freq, first, nxt - timedelta(days=1))


def build_csv(rows):
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(HEADER)
    for r in rows:
        w.writerow(
            [
                r["machineName"], r["plant"], "" if r["motorHp"] is None else r["motorHp"], r["kwh"],
                r["runKwh"], r["kvarh"], r["kvah"], round(r["runSeconds"] / 3600, 2), r["avgKw"], r["maxKw"],
                "" if r["avgPf"] is None else r["avgPf"], r["maxCurrent"],
            ]
        )  # fmt: skip
    return out.getvalue()


def _hm(seconds):
    d, rest = divmod(int(seconds), 86400)
    h, m = divmod(rest // 60, 60)
    return (f"{d} {'day' if d == 1 else 'days'} " if d else "") + f"{h} {'hr' if h == 1 else 'hrs'} {m} {'min' if m == 1 else 'mins'}"


def report_lines(machine, row):
    """The Metric / Reading rows for one machine (same figures as the Reports page PDF)."""
    hours = row["runSeconds"] / 3600
    lines = [("Running time", _hm(row["runSeconds"]))]
    if machine.type == "sortex":
        return lines
    lines.append(("Total energy used", f"{row['runKwh']:.1f} kWh"))
    if machine.rated_kw and hours > 0:
        low, high = metrics.expected_energy_range(row["runKwh"], hours, machine.rated_kw)
        verdict = "Below range" if row["runKwh"] < low else "Above range" if row["runKwh"] > high else "Within range"
        lines.append(("Industrial standard", f"{low:.1f} - {high:.1f} kWh ({verdict})"))
    elif machine.rated_kw:
        lines.append(("Industrial standard", "No run"))
    lines.append(("Average power factor", "N/A" if row["avgPf"] is None else f"{row['avgPf']:.2f}"))
    load = None
    if hours > 0:
        from .engine import motor_load_pct

        load = motor_load_pct(row["runKwh"] / hours, machine.rated_kw)
    lines.append(("Motor load", "N/A" if load is None else f"{load:.0f} %"))
    return lines


def build_pdf(machines, rows, period):
    """One PDF: mill name centred, date top right, a Metric / Reading table per machine."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm)
    green = colors.HexColor("#166534")
    title = ParagraphStyle("t", fontName="Helvetica-Bold", fontSize=22, leading=28, alignment=1, textColor=green, spaceBefore=6, spaceAfter=4)
    sub = ParagraphStyle("s", fontName="Helvetica", fontSize=12, leading=16, alignment=1, spaceAfter=10)
    date_st = ParagraphStyle("d", fontName="Helvetica-Bold", fontSize=10, alignment=2)
    name_st = ParagraphStyle("n", fontName="Helvetica-Bold", fontSize=13, spaceBefore=12, spaceAfter=5)
    mill = ", ".join(sorted({m.gateway.plant.name for m in machines})) or "Rice mill"
    story = [
        Paragraph(timezone.localdate().strftime("%d %b %Y"), date_st),
        Paragraph(mill.upper(), title),
        Paragraph(f"Monthly report - {period.label}", sub),
    ]
    for machine, row in zip(machines, rows):
        data = [["Metric", "Reading"], *report_lines(machine, row)]
        table = Table(data, colWidths=[62 * mm, 112 * mm])
        table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dcf0d6")),
                    ("FONTSIZE", (0, 0), (-1, -1), 10.5),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#dee2e6")),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        story += [Paragraph(machine.name, name_st), table]
    story.append(Spacer(1, 6 * mm))
    doc.build(story)
    return out.getvalue()


def send_report(owner, period):
    machines = list(accessible_machines(owner))
    rows = owner_report_rows(owner, period.start, period.end, machines)
    total = round(sum(r["kwh"] for r in rows), 2)
    body = (
        f"Hello {owner.full_name or owner.username},\n\n"
        f"Your Rice Mill Monitor report for {period.label} is attached.\n"
        f"Total energy used: {total} kWh across {len(rows)} machine(s).\n"
    )
    message = EmailMessage(f"Rice Mill report: {period.label}", body, None, [owner.email])
    message.attach(f"rice-mill-report-{period.key}.pdf", build_pdf(machines, rows, period), "application/pdf")
    message.attach(f"rice-mill-report-{period.key}.csv", build_csv(rows), "text/csv")
    message.send()
    return total


def send_due_reports(now=None, ignore_hour=False, only_user=None):
    """Every mill owner gets last month's report by e-mail from the 1st of the month. There is
    no opt-in. A run that finds the report already sent (or missed on the 1st) is safe to repeat."""
    now = timezone.localtime(now or timezone.now())
    if not ignore_hour and now.hour < settings.AUTO_REPORT_HOUR:
        return 0
    period = last_finished_period("month", now.date())
    sent = 0
    owners = User.objects.filter(is_active=True, status="active", role="user").exclude(email="")
    if only_user is not None:
        owners = owners.filter(pk=only_user.pk)
    for owner in owners:
        prefs, _ = NotificationSettings.objects.get_or_create(owner=owner)
        if prefs.last_report_key == period.key:
            continue
        machines = list(accessible_machines(owner))
        rows = owner_report_rows(owner, period.start, period.end, machines) if machines else []
        if not any(r["samples"] for r in rows):  # nothing connected, or no data that month
            NotificationSettings.objects.filter(pk=prefs.pk).update(last_report_key=period.key)
            continue
        try:
            send_report(owner, period)
        except Exception:  # noqa: BLE001
            logger.exception("Could not send the monthly report to user %s", owner.pk)
            continue
        NotificationSettings.objects.filter(pk=prefs.pk).update(last_report_key=period.key)
        sent += 1
    return sent
