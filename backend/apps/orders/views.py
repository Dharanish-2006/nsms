import json
import logging
import re

from django.conf import settings
from django.core.mail import send_mail
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.common.errors import ApiError
from apps.common.permissions import IsAdminRole
from apps.common.timeutil import to_ms
from apps.enquiries.views import clean_mobile

from . import razorpay
from .models import Order
from .packages import PACKAGES

logger = logging.getLogger(__name__)


def notify_team(order, subject):
    to = [e.strip() for e in settings.ENQUIRY_NOTIFY_EMAIL.split(",") if e.strip()]
    if not to:
        return False
    body = (
        f"{subject}\n\nPackage: {PACKAGES[order.package]['name']}\n"
        f"Setup: Rs {order.setup_inr}   Monthly: Rs {order.monthly_inr}\n"
        f"Status: {order.get_status_display()}\n\n"
        f"Name: {order.name}\nMobile: {order.mobile}\nEmail: {order.email}\n"
        f"Address: {order.address} - {order.pincode}\nGSTIN: {order.gstin or '-'}\n"
        f"Notes: {order.notes or '-'}\n"
    )
    try:
        send_mail(subject, body, None, to)
        return True
    except Exception:  # noqa: BLE001
        logger.exception("Could not email order %s", order.pk)
        return False


class PackagesView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(
            {
                "packages": list(PACKAGES.values()),
                "payOnline": all(razorpay.configured(c) for c in PACKAGES),
            }
        )


class OrderSerializer(serializers.Serializer):
    package = serializers.ChoiceField(choices=list(PACKAGES))
    name = serializers.CharField(max_length=100)
    mobile = serializers.CharField(max_length=20)
    email = serializers.EmailField(max_length=254)
    address = serializers.CharField(max_length=500)
    pincode = serializers.CharField(max_length=10)
    gstin = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    notes = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    website = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_name(self, v):
        v = " ".join(v.split())
        if not v:
            raise serializers.ValidationError("Enter your name.")
        return v

    def validate_mobile(self, v):
        return clean_mobile(v)

    def validate_address(self, v):
        v = v.strip()
        if len(v) < 8:
            raise serializers.ValidationError("Enter the full delivery address.")
        return v

    def validate_pincode(self, v):
        v = re.sub(r"\s", "", v)
        if not re.fullmatch(r"[1-9]\d{5}", v):
            raise serializers.ValidationError("Enter a valid 6-digit pincode.")
        return v

    def validate_gstin(self, v):
        v = v.strip().upper()
        if v and not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]", v):
            raise serializers.ValidationError("Enter a valid 15-character GSTIN, or leave it blank.")
        return v


class OrderCreateView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "order"

    def post(self, request):
        s = OrderSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        if d["website"]:  # a hidden field that only bots fill in
            return Response({"orderId": "", "payOnline": False}, status=201)
        pkg = PACKAGES[d["package"]]
        order = Order.objects.create(
            package=d["package"],
            name=d["name"],
            mobile=d["mobile"],
            email=d["email"],
            address=d["address"],
            pincode=d["pincode"],
            gstin=d["gstin"],
            notes=d["notes"],
            setup_inr=pkg["setupInr"],
            monthly_inr=pkg["monthlyInr"],
        )
        if razorpay.configured(order.package):
            try:
                order.subscription_id = razorpay.create_subscription(order, pkg)
                order.status = Order.Status.AWAITING
                order.save(update_fields=["subscription_id", "status"])
                return Response(
                    {
                        "orderId": str(order.public_id),
                        "payOnline": True,
                        "subscriptionId": order.subscription_id,
                        "keyId": settings.RAZORPAY_KEY_ID,
                        "setupInr": order.setup_inr,
                        "monthlyInr": order.monthly_inr,
                    },
                    status=201,
                )
            except razorpay.GatewayError:
                pass  # fall through: keep the order and let the team arrange payment
        if notify_team(order, f"New order request: {pkg['name']}"):
            Order.objects.filter(pk=order.pk).update(emailed=True)
        return Response({"orderId": str(order.public_id), "payOnline": False}, status=201)


class VerifySerializer(serializers.Serializer):
    paymentId = serializers.CharField(max_length=64)
    subscriptionId = serializers.CharField(max_length=64)
    signature = serializers.CharField(max_length=256)


def mark_paid(order, payment_id=""):
    if order.status in (Order.Status.PAID, Order.Status.FULFILLED):
        return False
    order.status = Order.Status.PAID
    order.paid_at = timezone.now()
    if payment_id:
        order.payment_id = payment_id
    order.save(update_fields=["status", "paid_at", "payment_id"])
    if notify_team(order, f"Order PAID: {PACKAGES[order.package]['name']}"):
        Order.objects.filter(pk=order.pk).update(emailed=True)
    return True


class OrderVerifyView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "orderpay"

    def post(self, request, public_id):
        s = VerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        order = get_object_or_404(Order, public_id=public_id)
        if (
            not order.subscription_id
            or order.subscription_id != d["subscriptionId"]
            or not razorpay.checkout_signature_ok(d["paymentId"], d["subscriptionId"], d["signature"])
        ):
            raise ApiError("We could not confirm this payment.", 400, "payment_invalid")
        mark_paid(order, d["paymentId"])
        return Response({"ok": True, "status": order.status})


PAID_EVENTS = {"subscription.authenticated", "subscription.activated", "subscription.charged"}
ENDED_EVENTS = {"subscription.cancelled", "subscription.completed"}


class RazorpayWebhookView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        raw = request.body
        if not razorpay.webhook_signature_ok(raw, request.headers.get("X-Razorpay-Signature", "")):
            return Response({"detail": "bad signature"}, status=400)
        try:
            payload = json.loads(raw)
            event = payload["event"]
            sub_id = payload["payload"]["subscription"]["entity"]["id"]
        except (ValueError, KeyError, TypeError):
            return Response({"ok": True})  # not an event we use
        order = Order.objects.filter(subscription_id=sub_id).first()
        if order is None:
            return Response({"ok": True})
        if event in PAID_EVENTS:
            mark_paid(order)
        elif event in ENDED_EVENTS and order.status in (Order.Status.AWAITING, Order.Status.PAID):
            Order.objects.filter(pk=order.pk, status=Order.Status.AWAITING).update(status=Order.Status.CANCELLED)
        return Response({"ok": True})


def order_row(o):
    return {
        "id": o.pk,
        "package": PACKAGES[o.package]["name"] if o.package in PACKAGES else o.package,
        "name": o.name,
        "mobile": o.mobile,
        "email": o.email,
        "address": f"{o.address} - {o.pincode}",
        "gstin": o.gstin,
        "notes": o.notes,
        "setupInr": o.setup_inr,
        "monthlyInr": o.monthly_inr,
        "status": o.status,
        "paymentId": o.payment_id,
        "createdAt": to_ms(o.created_at),
        "paidAt": to_ms(o.paid_at),
    }


class OrderListView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        rows = Order.objects.all()
        status = request.query_params.get("status")
        if status:
            if status not in Order.Status.values:
                raise ApiError("Unknown status.", 422, "validation")
            rows = rows.filter(status=status)
        return Response([order_row(o) for o in rows[:200]])


class OrderStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[Order.Status.FULFILLED, Order.Status.CANCELLED, Order.Status.REQUESTED])


class OrderUpdateView(APIView):
    permission_classes = [IsAdminRole]

    def put(self, request, pk):
        s = OrderStatusSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        order = get_object_or_404(Order, pk=pk)
        order.status = s.validated_data["status"]
        order.save(update_fields=["status"])
        return Response(order_row(order))
