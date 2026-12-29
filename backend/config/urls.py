from django.contrib import admin
from django.urls import include, path

from django.conf import settings

urlpatterns = [
    path(
        "api/",
        include(
            [
                path("", include("apps.accounts.urls")),
                path("", include("apps.plants.urls")),
                path("", include("apps.telemetry.urls")),
                path("", include("apps.alerts.urls")),
                path("", include("apps.enquiries.urls")),
                path("", include("apps.orders.urls")),
                path("", include("apps.adminportal.urls")),
            ]
        ),
    ),
]

# Django admin is off unless DJANGO_ADMIN_ENABLED=1 (or DEBUG): nothing throttles it.
if settings.ADMIN_ENABLED:
    urlpatterns.append(path("django-admin/", admin.site.urls))

handler404 = "apps.common.errors.json_not_found"
handler500 = "apps.common.errors.json_server_error"
