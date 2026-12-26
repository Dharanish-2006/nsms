from django.urls import path

from . import views

urlpatterns = [
    path("plants", views.PlantListView.as_view()),
    path("mills", views.MillListView.as_view()),
    path("plants/rename", views.PlantRenameView.as_view()),
    path("gateways/provision", views.GatewayProvisionView.as_view()),
]
