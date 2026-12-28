from django.contrib import admin
from django.contrib.auth.models import Group, User

from .models import Assignment, Location, Profile, Quest, Run

admin.site.site_header = "Pingo operations"
admin.site.site_title = "Pingo"
# Account provisioning stays on the private management command path.
admin.site.unregister([User, Group])


class InspectionAdmin(admin.ModelAdmin):
    actions = None
    list_per_page = 30

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Profile)
class ProfileAdmin(InspectionAdmin):
    fields = list_display = ("alias", "id", "is_demo", "created_at")
    search_fields = ("alias", "id")
    list_filter = ("is_demo",)


@admin.register(Location)
class LocationAdmin(InspectionAdmin):
    fields = list_display = ("name", "enabled", "id", "created_at")
    search_fields = ("name",)
    list_filter = ("enabled",)


@admin.register(Run)
class RunAdmin(InspectionAdmin):
    list_display = ("id", "runner_alias", "location", "status", "capacity", "expires_at")
    fields = (*list_display, "created_at", "ended_at")
    list_filter = ("status", "location")
    list_select_related = ("runner__profile", "location")
    search_fields = ("id", "runner__profile__alias", "location__name")

    @admin.display(description="Runner")
    def runner_alias(self, obj):
        return obj.runner.profile.alias


@admin.register(Quest)
class QuestAdmin(InspectionAdmin):
    list_display = ("id", "requester_alias", "location", "status", "on_hold", "updated_at")
    fields = (*list_display, "size", "prepaid", "authorized", "run", "created_at",
              "expires_at", "hold_until")
    list_filter = ("status", "on_hold", "location")
    list_select_related = ("requester__profile", "location")
    search_fields = ("id", "requester__profile__alias", "location__name")

    @admin.display(description="Requester")
    def requester_alias(self, obj):
        return obj.requester.profile.alias


@admin.register(Assignment)
class AssignmentAdmin(InspectionAdmin):
    fields = list_display = ("id", "quest", "run", "accepted_at", "collected_at",
                             "completed_at", "released_at")
    list_filter = ("accepted_at", "completed_at", "released_at")
    list_select_related = ("quest", "run")
    search_fields = ("id", "quest__id", "run__id")
