from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, Http404
from django.urls import include, path, re_path
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView


@never_cache
@require_safe
def frontend(request):
    try:
        index = (settings.FRONTEND_DIR / "index.html").open("rb")
    except FileNotFoundError as exc:
        raise Http404 from exc
    return FileResponse(index, content_type="text/html; charset=utf-8")


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("comms.urls")),
    path("api/v1/", include("core.urls")),
    # Only the routes handled by useNav can serve the SPA shell.
    re_path(r"^(?:(?:ask|newRun|runs|notices|quests/(?:pending|active|history))/?|"
            r"(?:quest|run)/[0-9a-fA-F-]{36}/?)?$", frontend, name="frontend"),
]

if settings.DEBUG:
    urlpatterns += [
        path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
        path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    ]
