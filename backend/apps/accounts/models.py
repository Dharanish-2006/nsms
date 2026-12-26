import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import AbstractUser, UserManager as DjangoUserManager
from django.db import models
from django.utils import timezone


class UserManager(DjangoUserManager):
    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault("role", User.Role.ADMIN)
        extra_fields.setdefault("status", User.Status.ACTIVE)
        return super().create_superuser(username, email, password, **extra_fields)


class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "admin"
        USER = "user"
        # Read-only overseers: they see every mill in their district / state and change nothing.
        DISTRICT_OWNER = "district_owner"
        STATE_OWNER = "state_owner"

    class Status(models.TextChoices):
        ACTIVE = "active"
        PENDING = "pending"
        REJECTED = "rejected"

    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150, blank=True)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.USER)
    requested_role = models.CharField(max_length=20, choices=Role.choices, default=Role.USER)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    decided_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    rejection_reason = models.CharField(max_length=300, blank=True)
    # What a district / state owner covers (empty for everybody else).
    state = models.CharField(max_length=60, blank=True, default="")
    district = models.CharField(max_length=60, blank=True, default="")
    # A sub-account is an extra login for a mill owner. It is created by an admin, sees and does
    # what the owner does, and is removed with the owner. Owners cannot have a parent.
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.CASCADE, related_name="sub_accounts"
    )
    # How many sub-accounts an admin may create for this owner (what the owner has bought).
    sub_account_limit = models.PositiveSmallIntegerField(default=0)

    objects = UserManager()

    def __str__(self):
        return self.username

    @property
    def is_viewer(self):
        return self.role in (self.Role.DISTRICT_OWNER, self.Role.STATE_OWNER)

    @property
    def is_sub_account(self):
        return self.parent_id is not None

    @property
    def is_admin_role(self):
        return self.role == self.Role.ADMIN


def hash_secret(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


class AuthToken(models.Model):
    key_hash = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="auth_tokens")
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    last_used_at = models.DateTimeField(default=timezone.now)
    device = models.CharField(max_length=80, blank=True, default="")

    @classmethod
    def issue(cls, user, device=""):
        raw = secrets.token_urlsafe(32)
        token = cls.objects.create(
            key_hash=hash_secret(raw),
            user=user,
            expires_at=timezone.now() + timedelta(hours=settings.AUTH_TOKEN_TTL_HOURS),
            device=device[:80],
        )
        return raw, token


class OtpChallenge(models.Model):
    channel = models.CharField(max_length=10)
    target = models.CharField(max_length=254)
    code_hash = models.CharField(max_length=64)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=["channel", "target", "created_at"])]


class OtpProof(models.Model):
    channel = models.CharField(max_length=10)
    target = models.CharField(max_length=254)
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()


class AdminAuditLog(models.Model):
    class Action(models.TextChoices):
        USER_APPROVED = "user_approved"
        USER_REJECTED = "user_rejected"
        GATEWAY_VERIFIED = "gateway_verified"
        GATEWAY_KEY_ROTATED = "gateway_key_rotated"
        GATEWAY_ASSIGNED = "gateway_assigned"
        GATEWAY_CONNECTED = "gateway_connected"
        GATEWAY_DISCONNECTED = "gateway_disconnected"
        MACHINE_CONFIGURED = "machine_configured"
        GATEWAY_PLANT_SET = "gateway_plant_set"
        SUB_ACCOUNT_CREATED = "sub_account_created"
        SUB_ACCOUNT_UPDATED = "sub_account_updated"
        SUB_ACCOUNT_REMOVED = "sub_account_removed"
        SUB_ACCOUNT_LIMIT_SET = "sub_account_limit_set"
        VIEWER_CREATED = "viewer_created"
        VIEWER_UPDATED = "viewer_updated"
        VIEWER_REMOVED = "viewer_removed"
        PLANT_LOCATION_SET = "plant_location_set"

    admin = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="audit_entries"
    )
    admin_username = models.CharField(max_length=150)
    action = models.CharField(max_length=30, choices=Action.choices)
    target_type = models.CharField(max_length=20)
    target_id = models.CharField(max_length=64)
    remarks = models.CharField(max_length=300, blank=True)
    timestamp = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-timestamp", "-pk"]

    @classmethod
    def record(cls, admin, action, target_type, target_id, remarks=""):
        return cls.objects.create(
            admin=admin, admin_username=admin.username, action=action,
            target_type=target_type, target_id=str(target_id), remarks=remarks[:300],
        )  # fmt: skip
