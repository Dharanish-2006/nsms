import uuid

from django.db import models


class Order(models.Model):
    class Status(models.TextChoices):
        REQUESTED = "requested", "Requested"  # saved, payment to be arranged by the team
        AWAITING = "awaiting_payment", "Awaiting payment"
        PAID = "paid", "Paid"
        FULFILLED = "fulfilled", "Fulfilled"
        CANCELLED = "cancelled", "Cancelled"

    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    package = models.CharField(max_length=20)
    name = models.CharField(max_length=100)
    mobile = models.CharField(max_length=10)
    email = models.EmailField()
    address = models.TextField(max_length=500)
    pincode = models.CharField(max_length=6)
    gstin = models.CharField(max_length=15, blank=True)
    notes = models.TextField(max_length=1000, blank=True)
    setup_inr = models.PositiveIntegerField()
    monthly_inr = models.PositiveIntegerField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.REQUESTED, db_index=True)
    subscription_id = models.CharField(max_length=64, blank=True, db_index=True)
    payment_id = models.CharField(max_length=64, blank=True)
    emailed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-pk"]

    def __str__(self):
        return f"{self.package} for {self.name} ({self.status})"
