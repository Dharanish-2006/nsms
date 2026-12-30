from django.urls import path

from . import views

urlpatterns = [
    path("admin-portal/dashboard", views.DashboardView.as_view()),
    path("admin-portal/users", views.UserListView.as_view()),
    path("admin-portal/users/<int:pk>/approve", views.UserApproveView.as_view()),
    path("admin-portal/users/<int:pk>/reject", views.UserRejectView.as_view()),
    path("admin-portal/users/<int:pk>/sub-accounts", views.OwnerSubAccountsView.as_view()),
    path("admin-portal/users/<int:pk>/sub-account-limit", views.OwnerSubAccountLimitView.as_view()),
    path("admin-portal/sub-accounts/<int:pk>", views.SubAccountView.as_view()),
    path("admin-portal/viewers", views.ViewerListView.as_view()),
    path("admin-portal/viewers/<int:pk>", views.ViewerView.as_view()),
    path("admin-portal/plants", views.PlantListAdminView.as_view()),
    path("admin-portal/plants/<int:pk>/location", views.PlantLocationView.as_view()),
    path("admin-portal/gateways", views.GatewayListView.as_view()),
    path("admin-portal/gateways/<uuid:pk>/rotate-key", views.GatewayRotateKeyView.as_view()),
    path("admin-portal/gateways/<uuid:pk>/plant", views.GatewayPlantView.as_view()),
    path("admin-portal/gateways/<uuid:pk>/machines", views.GatewayMachinesView.as_view()),
    path("admin-portal/gateways/<uuid:pk>/raw", views.GatewayRawView.as_view()),
    path("admin-portal/machines/<slug:pk>", views.MachineEditView.as_view()),
    path("admin-portal/assignments", views.AssignmentListView.as_view()),
    path("admin-portal/assignments/<int:pk>/connect", views.AssignmentConnectView.as_view()),
    path("admin-portal/assignments/<int:pk>/disconnect", views.AssignmentDisconnectView.as_view()),
    path("admin-portal/audit-log", views.AuditLogView.as_view()),
]
