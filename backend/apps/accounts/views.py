from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from apps.common.errors import ApiError
from apps.common.realtime import notify_user_access_changed
from apps.common.timeutil import to_ms

from . import otp
from .devices import device_label
from .models import AuthToken, User
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    OtpSendSerializer,
    OtpVerifySerializer,
    RegisterSerializer,
    user_json,
)

LOGIN_FAIL_LIMIT = 10  # wrong passwords per account from one address
LOGIN_FAIL_LIMIT_ALL = 60  # wrong passwords per account from all addresses together
LOGIN_FAIL_WINDOW = 15 * 60


class PublicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]


class LoginView(PublicView):
    throttle_scope = "login"

    def post(self, request):
        s = LoginSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        username, password = s.validated_data["username"], s.validated_data["password"]

        # Lockout per account AND address: someone guessing from one place is locked out there,
        # but cannot lock the real owner out from theirs. A much higher cap on the account as a
        # whole still stops guessing spread over many addresses.
        who = username.lower()
        ip_key = f"login-fail:{who}:{BaseThrottle().get_ident(request)}"
        all_key = f"login-fail:{who}"
        if cache.get(ip_key, 0) >= LOGIN_FAIL_LIMIT or cache.get(all_key, 0) >= LOGIN_FAIL_LIMIT_ALL:
            raise ApiError(
                "Too many failed attempts. Please wait 15 minutes.", 429, "too_many_attempts"
            )

        user = authenticate(request, username=username, password=password)
        if user is None:
            for key in (ip_key, all_key):
                try:
                    cache.incr(key)
                except ValueError:
                    cache.set(key, 1, LOGIN_FAIL_WINDOW)
            raise ApiError("Wrong username or password.", 401, "invalid_credentials")
        cache.delete(ip_key)

        if user.status == User.Status.REJECTED:
            reason = f" Reason: {user.rejection_reason}" if user.rejection_reason else ""
            raise ApiError("Your registration request was not approved." + reason, 403, "rejected")
        if user.status != User.Status.ACTIVE:
            raise ApiError(
                "Your account is waiting for administrator approval.", 403, "pending_approval"
            )
        if user.parent_id and (
            user.parent.status != User.Status.ACTIVE or not user.parent.is_active
        ):
            raise ApiError("This account is not active. Contact your administrator.", 403, "inactive")
        device = device_label(request.META.get("HTTP_USER_AGENT", ""))
        dropped = False
        with transaction.atomic():
            # Lock the account so two sign-ins at once cannot both take the last free place.
            User.objects.select_for_update().get(pk=user.pk)
            if user.role != User.Role.ADMIN:
                now = timezone.now()
                AuthToken.objects.filter(user=user, expires_at__lte=now).delete()
                end_id = s.validated_data.get("logoutSessionId")
                if end_id is not None:
                    dropped = bool(AuthToken.objects.filter(user=user, pk=end_id).delete()[0])
                    if dropped:
                        # Accounts that were already past the limit (sign-ins from before it
                        # existed) are trimmed to make room, keeping the most recently used.
                        keep = list(
                            AuthToken.objects.filter(user=user)
                            .order_by("-last_used_at")
                            .values_list("pk", flat=True)[: settings.MAX_SESSIONS_PER_ACCOUNT - 1]
                        )
                        AuthToken.objects.filter(user=user).exclude(pk__in=keep).delete()
                active = list(AuthToken.objects.filter(user=user).order_by("-last_used_at"))
                limit = settings.MAX_SESSIONS_PER_ACCOUNT
                if len(active) >= limit:
                    raise ApiError(
                        (
                            "This login is already signed in on another device. Log out there to continue, "
                            "or ask your administrator for another login."
                            if limit == 1
                            else f"This account is already signed in on {limit} devices. Log out one of them to continue."
                        ),
                        409,
                        "session_limit",
                        details={
                            "limit": limit,
                            "sessions": [
                                {
                                    "id": t.pk,
                                    "device": t.device or "Unknown device",
                                    "createdAt": to_ms(t.created_at),
                                    "lastUsedAt": to_ms(t.last_used_at),
                                }
                                for t in active
                            ],
                        },
                    )
            raw, token = AuthToken.issue(user, device=device)
        if dropped:
            notify_user_access_changed(user.pk)
        return Response({"token": raw, "user": user_json(user)})


class OtpSendView(PublicView):
    throttle_scope = "otp"

    def post(self, request):
        s = OtpSendSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        otp.send_code(s.validated_data["channel"], s.validated_data["target"])
        return Response(status=204)


class OtpVerifyView(PublicView):
    throttle_scope = "otp"

    def post(self, request):
        s = OtpVerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        token = otp.verify_code(d["channel"], d["target"], d["code"])
        return Response({"token": token})


class RegisterView(PublicView):
    throttle_scope = "register"

    def post(self, request):
        s = RegisterSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        email = otp.normalise_target("email", d["email"])

        try:
            with transaction.atomic():
                # Conflicts first, so a taken username does not burn the verification codes.
                if User.objects.filter(username__iexact=d["username"]).exists():
                    raise ApiError("That username is already taken.", 409, "username_taken")
                if User.objects.filter(email__iexact=email).exists():
                    raise ApiError("An account with that email already exists.", 409, "email_taken")

                email_proof = otp.proof_for("email", email, d["emailToken"])
                if email_proof is None:
                    raise ApiError("Verify your email address first.", 400, "otp_required")

                user = User(
                    username=d["username"],
                    email=email,
                    full_name=d["fullName"].strip(),
                    role=User.Role.USER,
                    requested_role=d["role"],
                    status=User.Status.PENDING,
                )
                user.set_password(d["password"])
                user.save()
                email_proof.delete()
        except IntegrityError:
            raise ApiError("That username or email is already taken.", 409, "conflict") from None
        return Response({"ok": True, "status": "pending"}, status=201)


class ProfileSerializer(serializers.Serializer):
    fullName = serializers.CharField(max_length=150)


class MeView(APIView):
    def get(self, request):
        return Response(user_json(request.user))

    def patch(self, request):
        s = ProfileSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        request.user.full_name = s.validated_data["fullName"].strip()
        request.user.save(update_fields=["full_name"])
        return Response(user_json(request.user))

    put = patch


class LogoutView(APIView):
    def post(self, request):
        request.auth.delete()
        notify_user_access_changed(request.user.pk)
        return Response(status=204)


class ChangePasswordView(APIView):
    def post(self, request):
        s = ChangePasswordSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(s.validated_data["currentPassword"]):
            raise ApiError("Current password is incorrect.", 400, "wrong_password")
        try:
            validate_password(s.validated_data["newPassword"], user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"newPassword": list(exc.messages)}) from None
        user.set_password(s.validated_data["newPassword"])
        user.save(update_fields=["password"])
        AuthToken.objects.filter(user=user).exclude(pk=request.auth.pk).delete()
        return Response(status=204)


class DeleteAccountView(APIView):
    """Lets an owner erase their own account. Their settings, alerts, alert history,
    notification devices and sign-ins go with it. The gateway and its readings stay with the
    mill's hardware, only no longer linked to anyone. Admin accounts cannot do this."""

    throttle_scope = "login"

    def post(self, request):
        user = request.user
        if user.role != user.Role.USER:
            raise ApiError("Admin accounts cannot be deleted here.", 403, "forbidden")
        if user.parent_id:
            raise ApiError(
                "This is a sub-account. Ask the mill owner or the administrator to remove it.",
                403,
                "forbidden",
            )
        if not user.check_password(str(request.data.get("password") or "")):
            raise ApiError("Password is incorrect.", 400, "wrong_password")
        user_id = user.pk
        user.delete()
        notify_user_access_changed(user_id)
        return Response(status=204)
