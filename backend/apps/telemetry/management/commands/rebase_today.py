from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.common.timeutil import local_day_start, shift_date
from apps.telemetry import metrics
from apps.telemetry.models import HourlyReport, MachineState


class Command(BaseCommand):
    help = (
        "Recount today's running time and energy from the hourly reports, starting at the "
        "production day start (DAY_START_HOUR). Run once after changing the day start, so a "
        "counter that began at midnight stops including the hours before the new start."
    )

    def add_arguments(self, parser):
        parser.add_argument("--yes", action="store_true", help="Apply. Without it only a preview is shown.")

    def handle(self, *args, **opts):
        now = timezone.now()
        start = local_day_start(now)
        day = shift_date(now)
        changed = []
        for state in MachineState.objects.select_related("machine"):
            rows = HourlyReport.objects.filter(machine=state.machine, hour__gte=start)
            run_sec = rows.aggregate(s=Sum("run_seconds"))["s"] or 0
            # energy while running: the hourly total for each hour the motor ran in
            energy = rows.filter(run_seconds__gt=0).aggregate(s=Sum("kwh"))["s"] or 0
            c = metrics.get_calc(state)
            before = (round(c["runtime"]["today"]), round(c["energy"]["today"], 2))
            self.stdout.write(f"{state.machine_id}: today {before[0]} s / {before[1]} kWh -> {int(run_sec)} s / {energy:.2f} kWh")
            c["runtime"]["today"] = float(run_sec)
            c["energy"]["today"] = float(energy)
            c["keys"]["today"] = day.isoformat()
            state.calc = c
            state.today_sec = float(run_sec)
            state.today_date = day
            changed.append(state)
        if not opts["yes"]:
            self.stdout.write("Preview only. Run again with --yes to apply.")
            return
        with transaction.atomic():
            for state in changed:
                state.save(update_fields=["calc", "today_sec", "today_date"])
        self.stdout.write(self.style.SUCCESS(f"Rebased {len(changed)} machines to the day starting {start:%Y-%m-%d %H:%M}."))
