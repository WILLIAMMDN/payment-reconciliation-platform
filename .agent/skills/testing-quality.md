# Skill: Testing & Quality

Choose tests by risk:
- pure domain: unit tests
- DB constraints/repositories: integration tests against PostgreSQL
- API: request/response + auth/tenant tests
- Angular: component/store/service tests
- critical user journeys: Playwright later

Always include negative/error paths. Financial code needs boundary, retry and concurrency tests when relevant. Never claim a test passed unless executed.
