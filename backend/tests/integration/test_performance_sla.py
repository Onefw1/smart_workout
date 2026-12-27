import math
import time

from fastapi.testclient import TestClient


def _percentile_95_ms(samples_ms: list[float]) -> float:
    ordered = sorted(samples_ms)
    idx = max(0, math.ceil(0.95 * len(ordered)) - 1)
    return ordered[idx]


def test_5_read_endpoints_p95_under_200ms(api_client: TestClient) -> None:
    """AC-NFR-02: All 5 core read endpoints maintain P95 latency <= 200 ms with 0% errors."""
    list_resp = api_client.get("/api/v1/sessions", params={"persona_key": "overtrained_alert"})
    assert list_resp.status_code == 200
    session_id = list_resp.json()["items"][0]["session_id"]

    endpoints = [
        ("/api/v1/dashboard/overview", {"persona_key": "overtrained_alert"}),
        ("/api/v1/dashboard/fatigue-heatmap", {"persona_key": "overtrained_alert"}),
        (f"/api/v1/sessions/{session_id}", {"persona_key": "overtrained_alert"}),
        ("/api/v1/analytics/trends", {"persona_key": "overtrained_alert"}),
        ("/api/v1/analytics/audit-logs", {"persona_key": "overtrained_alert"}),
    ]

    # Single warm-up call per endpoint before measuring steady-state 20-request windows
    for path, params in endpoints:
        warm = api_client.get(path, params=params)
        assert warm.status_code == 200

    for path, params in endpoints:
        latencies_ms: list[float] = []
        for _ in range(20):
            start = time.perf_counter()
            resp = api_client.get(path, params=params)
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            assert resp.status_code == 200, f"Endpoint {path} failed with {resp.status_code}"
            latencies_ms.append(elapsed_ms)

        p95 = _percentile_95_ms(latencies_ms)
        assert p95 <= 200.0, f"P95 latency for {path} was {p95:.2f} ms (> 200 ms)"
