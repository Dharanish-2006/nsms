from datetime import datetime, time, timedelta

from django.db.models import Max, Sum
from django.utils import timezone

from apps.common.timeutil import day_start_at

from .models import DailyReport, HourlyReport


def day_bounds(day):
    start = day_start_at(day)
    return start, start + timedelta(days=1)


def consolidate_day(day, machine_ids=None):
    start, end = day_bounds(day)
    rows = HourlyReport.objects.filter(hour__gte=start, hour__lt=end)
    if machine_ids is not None:
        rows = rows.filter(machine_id__in=list(machine_ids))
    totals = rows.values("machine_id").annotate(
        kwh=Sum("kwh"), run_kwh=Sum("run_kwh"), kvarh=Sum("kvarh"), kvah=Sum("kvah"),
        run_seconds=Sum("run_seconds"), samples=Sum("samples"), sum_kw=Sum("sum_kw"),
        max_kw=Max("max_kw"), max_current=Max("max_current"),
        pf_samples=Sum("pf_samples"), sum_pf=Sum("sum_pf"),
        idle_seconds=Sum("idle_seconds"), idle_kwh=Sum("idle_kwh"),
        underload_seconds=Sum("underload_seconds"), optimal_seconds=Sum("optimal_seconds"),
        overload_seconds=Sum("overload_seconds"),
        sum_kva=Sum("sum_kva"), max_kva=Max("max_kva"), max_demand_kva=Max("max_demand_kva"),
    )  # fmt: skip
    written = 0
    for t in totals:
        samples = t["samples"] or 0
        DailyReport.objects.update_or_create(
            machine_id=t["machine_id"],
            date=day,
            defaults={
                "kwh": t["kwh"] or 0,
                "run_kwh": t["run_kwh"] or 0,
                "kvarh": t["kvarh"] or 0,
                "kvah": t["kvah"] or 0,
                "run_seconds": t["run_seconds"] or 0,
                "samples": samples,
                "avg_kw": (t["sum_kw"] or 0) / samples if samples else 0,
                "max_kw": t["max_kw"] or 0,
                "max_current": t["max_current"] or 0,
                "avg_pf": (t["sum_pf"] / t["pf_samples"]) if t["pf_samples"] else None,
                "idle_seconds": t["idle_seconds"] or 0,
                "idle_kwh": t["idle_kwh"] or 0,
                "underload_seconds": t["underload_seconds"] or 0,
                "optimal_seconds": t["optimal_seconds"] or 0,
                "overload_seconds": t["overload_seconds"] or 0,
                "avg_kva": (t["sum_kva"] or 0) / samples if samples else 0,
                "max_kva": t["max_kva"] or 0,
                "max_demand_kva": t["max_demand_kva"] or 0,
            },
        )
        written += 1
    return written
