from django.core.management.base import BaseCommand, CommandError

from apps.orders import razorpay
from apps.orders.packages import PACKAGES


class Command(BaseCommand):
    help = "Create the monthly Razorpay plan for a package and print its id (put it in prod.env)."

    def add_arguments(self, parser):
        parser.add_argument("package", choices=list(PACKAGES))

    def handle(self, *args, package, **options):
        from django.conf import settings

        if not (settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET):
            raise CommandError("Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in prod.env first.")
        try:
            plan = razorpay.create_plan(PACKAGES[package])
        except razorpay.GatewayError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(f"RAZORPAY_PLAN_ID_{package.upper()}={plan}")
