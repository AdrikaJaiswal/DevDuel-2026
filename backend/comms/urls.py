from django.urls import path

from .views import Messages, Notifications, ReadNotice

app_name = "comms"
urlpatterns = [
    path("quests/<uuid:q>/messages", Messages.as_view(), name="messages"),
    path("notifications", Notifications.as_view(), name="notifications"),
    path("notifications/<uuid:n>/read", ReadNotice.as_view(), name="read"),
]
