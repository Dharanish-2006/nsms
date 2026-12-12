import hmac

from django.conf import settings
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.common.errors import ApiError
from apps.common.permissions import IsPlantOwner

from .access import accessible_gateways, accessible_plants
from .models import Plant
from .services import register_unverified


class PlantListView(APIView):
    permission_classes = [IsPlantOwner]

    def get(self, request):
        return Response([p.name for p in accessible_plants(request.user)])


class PlantRenameSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    newName = serializers.CharField(max_length=100)

    def validate_newName(self, value):
        value = " ".join(value.split())
        if not value:
            raise serializers.ValidationError("Enter a plant name.")
        return value


class PlantRenameView(APIView):
    """A plant owner can rename a plant they are connected to."""

    permission_classes = [IsPlantOwner]

    def post(self, request):
        s = PlantRenameSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        plant = accessible_plants(request.user).filter(name=s.validated_data["name"]).first()
        if plant is None:
            raise ApiError("Plant not found.", 404, "not_found")
        new = s.validated_data["newName"]
        if new != plant.name:
            if Plant.objects.filter(name__iexact=new).exclude(pk=plant.pk).exists():
                raise ApiError("A plant with this name already exists.", 409, "plant_name_taken")
            mine = accessible_gateways(request.user).filter(plant=plant)
            if plant.gateways.exclude(pk__in=mine.values("pk")).exists():
                # The plant is shared with someone else's gateway: give this owner a plant of
                # their own instead of renaming it for everybody.
                plant = Plant.objects.create(name=new)
                mine.update(plant=plant)
            else:
                plant.name = new
                plant.save(update_fields=["name"])
        return Response({"name": plant.name})


class ProvisionSerializer(serializers.Serializer):
    serial = serializers.RegexField(r"^[A-Za-z0-9._-]{4,64}$", error_messages={"invalid": "Serial number looks wrong."})
    name = serializers.CharField(max_length=100, required=False, allow_blank=True)


class GatewayProvisionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "provision"

    def post(self, request):
        expected = settings.GATEWAY_PROVISION_KEY
        if not expected:
            raise ApiError("Gateway self-registration is turned off.", 404, "not_found")
        given = request.headers.get("X-Provision-Key", "")
        if not hmac.compare_digest(given.encode(), expected.encode()):
            raise ApiError("Invalid provisioning key.", 401, "invalid_provision_key")

        s = ProvisionSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        serial = s.validated_data["serial"]
        gateway, created = register_unverified(serial, s.validated_data.get("name", ""))
        if not created:
            raise ApiError(
                "This gateway is already registered. Ask the administrator for a new key.", 409, "already_registered"
            )
        return Response(
            {"gatewayId": str(gateway.pk), "apiKey": gateway._first_key, "status": "verified" if gateway.verified else "awaiting_verification"},
            status=201,
        )
