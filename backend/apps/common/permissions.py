from rest_framework.permissions import SAFE_METHODS, BasePermission


class IsAdminRole(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and user.role == "admin"
            and user.status == "active"
        )


class IsPlantOwner(BasePermission):
    """Mill owners can read and change. District and state owners can only read."""

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.status == "active"):
            return False
        if user.role == "user":
            return True
        if user.role in ("district_owner", "state_owner"):
            return request.method in SAFE_METHODS
        return False
