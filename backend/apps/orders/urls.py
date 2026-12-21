from django.urls import path

from . import views

urlpatterns = [
    path("packages", views.PackagesView.as_view()),
    path("orders", views.OrderCreateView.as_view()),
    path("orders/<uuid:public_id>/verify", views.OrderVerifyView.as_view()),
    path("razorpay/webhook", views.RazorpayWebhookView.as_view()),
    path("admin-portal/orders", views.OrderListView.as_view()),
    path("admin-portal/orders/<int:pk>", views.OrderUpdateView.as_view()),
]
