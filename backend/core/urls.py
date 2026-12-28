from django.urls import path

from . import views

app_name = "core"
urlpatterns = [
    path("health", views.HealthView.as_view(), name="health"),
    path("auth/session", views.SessionView.as_view(), name="session"),
    path("auth/login", views.LoginView.as_view(), name="login"),
    path("auth/logout", views.LogoutView.as_view(), name="logout"),
    path("locations", views.LocationsView.as_view(), name="locations"),
]
