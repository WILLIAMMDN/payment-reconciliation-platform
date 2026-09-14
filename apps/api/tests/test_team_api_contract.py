"""Generated OpenAPI security and route contract coverage for team lifecycle APIs."""

from fastapi import FastAPI


def test_team_routes_have_expected_authentication_boundaries(app: FastAPI) -> None:
    schema = app.openapi()
    paths = schema["paths"]

    assert paths["/api/v1/team/invitations"]["post"]["security"] == [{"HTTPBearer": []}]
    assert paths["/api/v1/team/members"]["get"]["security"] == [{"HTTPBearer": []}]
    assert "security" not in paths["/api/v1/invitations/{token}"]["get"]
    assert paths["/api/v1/invitations/{token}/accept"]["post"]["security"] == [{"HTTPBearer": []}]
