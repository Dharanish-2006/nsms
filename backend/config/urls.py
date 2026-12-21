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

# The Django admin is a second login page that nobody needs day to day (the app has its own admin
# portal) and nothing throttles it, so it is off unless DJANGO_ADMIN_ENABLED=1 (or DEBUG).
if settings.ADMIN_ENABLED:
    urlpatterns.append(path("django-admin/", admin.site.urls))
