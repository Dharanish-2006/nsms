from dataclasses import dataclass
from datetime import timedelta

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from apps.plants.access import connected_owner
from apps.plants.models import Machine

from .defaults import ensure_default_thresholds
from .models import Alert, AlertEvent as AlertEventRecord, Threshold

KW_PER_HP = 0.7457  # same constant as apps.telemetry.metrics and src/lib/motor.js

# Alerts that fire when the reading rises ABOVE the limit; every other type fires when it falls BELOW.
ABOVE = {"overVoltage", "overCurrent", "motorOverload"}


@dataclass
class AlertEvent:
    kind: str
    alert: Alert
    notify: bool = False


def motor_load_pct(kw, rated_kw):
    """Motor load %: output HP (kW x efficiency / KW_PER_HP) over rated HP. Mirrors src/lib/motor.js."""
    if not rated_kw or kw is None or kw < 0:
        return None
    rated_hp = rated_kw / KW_PER_HP
    if rated_hp < 1 or rated_hp > 50:
        return None
    eff = 0.8 if rated_hp <= 5 else 0.85 if rated_hp <= 15 else 0.9
    return (kw * eff / KW_PER_HP) / rated_hp * 100


def _reading(param, machine, state):
    if machine.type == Machine.Type.SORTEX or state is None:
        return None
    if param == "powerFactor":
        return state.pf if state.on and state.pf else None
    if param in ("overVoltage", "underVoltage"):
        return state.voltage if state.voltage else None
    if not state.on:
        return None
    if param == "overCurrent":
        return state.current if state.current is not None else None
    if param in ("motorOverload", "noPaddyRunning"):
        return motor_load_pct(state.kw, machine.rated_kw)
    return None


def _breached(param, value, limit):
    return value > limit if param in ABOVE else value < limit


def _applicable_thresholds(machine):
    chosen = {}
    owner_id = connected_owner(machine.gateway_id)
    if owner_id is None:
        return chosen
    ensure_default_thresholds(owner_id)
    rows = Threshold.objects.filter(Q(machine=machine) | Q(machine__isnull=True), owner_id=owner_id)
    for th in sorted(rows, key=lambda t: t.machine_id is None):
        chosen.setdefault(th.param, th)
    return chosen


def evaluate_machine(machine, state, now=None):
    if not machine.configured:
        return []
    now = now or timezone.now()
    cooldown = timedelta(minutes=settings.ALERT_SMS_COOLDOWN_MIN)
    existing = {a.threshold_id: a for a in Alert.objects.filter(machine=machine)}
    events = []
    live_thresholds = set()

    for param, th in _applicable_thresholds(machine).items():
        live_thresholds.add(th.pk)
        value = _reading(param, machine, state)
        breached = value is not None and _breached(param, value, th.limit)
        alert = existing.get(th.pk)

        if not breached:
            if alert and alert.status == Alert.Status.ACTIVE:
                alert.status = Alert.Status.RECOVERED
                alert.recovered_at = now
                alert.save(update_fields=["status", "recovered_at"])
                events.append(AlertEvent("recovered", alert))
            continue

        if alert is None:
            alert = Alert.objects.create(
                threshold=th, machine=machine, param=param, reading=value, limit_value=th.limit,
                since=now, notified_at=now,
            )
            events.append(AlertEvent("raised", alert, notify=True))
        elif alert.status == Alert.Status.RECOVERED:
            # Re-raised: text again unless one went out inside the cool-down, so a value
            # hovering at the limit does not flood phones.
            quiet = bool(alert.notified_at and now - alert.notified_at < cooldown)
            alert.status = Alert.Status.ACTIVE
            alert.reading, alert.limit_value = value, th.limit
            alert.since, alert.recovered_at = now, None
            if not quiet:
                alert.notified_at = now
            alert.save()
            events.append(AlertEvent("raised", alert, notify=not quiet))
        elif abs(alert.reading - value) >= 0.01 or alert.limit_value != th.limit:
            alert.reading, alert.limit_value = value, th.limit
            alert.save(update_fields=["reading", "limit_value"])

    # Alerts of thresholds that no longer apply to this machine (overridden) recover.
    for threshold_id, alert in existing.items():
        if threshold_id not in live_thresholds and alert.status == Alert.Status.ACTIVE:
            alert.status = Alert.Status.RECOVERED
            alert.recovered_at = now
            alert.save(update_fields=["status", "recovered_at"])
            events.append(AlertEvent("recovered", alert))

    if events:
        records = [
            AlertEventRecord(
                owner_id=ev.alert.threshold.owner_id,
                threshold_id=ev.alert.threshold_id,
                machine_id=ev.alert.machine_id,
                param=ev.alert.param,
                kind=ev.kind,
                reading=ev.alert.reading,
                limit_value=ev.alert.limit_value,
                occurred_at=now,
            )
            for ev in events
            if ev.alert.threshold_id and ev.alert.threshold.owner_id
        ]
        if records:
            AlertEventRecord.objects.bulk_create(records)
    return events


def _reevaluate(states):
    events = []
    for state in states.select_related("machine__gateway__plant"):
        events.extend(evaluate_machine(state.machine, state))
    return events


def reevaluate_gateway(gateway_id):
    from apps.telemetry.models import MachineState

    return _reevaluate(MachineState.objects.filter(machine__gateway_id=gateway_id))


def reevaluate_owner(user):
    from apps.telemetry.models import MachineState

    return _reevaluate(
        MachineState.objects.filter(
            machine__gateway__assignments__user=user,
            machine__gateway__assignments__status="connected",
        )
    )
