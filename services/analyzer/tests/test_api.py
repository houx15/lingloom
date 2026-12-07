from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from services.analyzer.app.main import create_app


class StubAnalyzer:
    def analyze(self, lang: str, sentences: list[str]) -> dict:
        return {
            "version": "test",
            "sentences": [
                {
                    "text": sentence,
                    "tokens": [],
                    "grammar": [],
                    "ambiguous": [],
                }
                for sentence in sentences
            ],
        }

    def catalog(self, lang: str) -> dict:
        return {
            "version": "test",
            "points": [{
                "id": f"{lang}-01-test",
                "theme": 1,
                "name": {"zh": "测试", "en": "Test"},
                "pattern": "test pattern",
                "gate": True,
                "approx": False,
                "includes": ["ja-02-example"],
            }],
        }


def client() -> TestClient:
    return TestClient(create_app(StubAnalyzer))


def test_health_is_public() -> None:
    with client() as test_client:
        response = test_client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"ok": True, "version": "0.1.0"}


def test_catalog_returns_catalog_point_fields() -> None:
    with client() as test_client:
        response = test_client.get("/catalog?lang=ja")

    assert response.status_code == 200
    assert response.json() == {
        "version": "test",
        "points": [{
            "id": "ja-01-test",
            "theme": 1,
            "name": {"zh": "测试", "en": "Test"},
            "pattern": "test pattern",
            "gate": True,
            "approx": False,
            "includes": ["ja-02-example"],
        }],
    }


def test_catalog_rejects_invalid_language() -> None:
    with client() as test_client:
        response = test_client.get("/catalog?lang=de")

    assert response.status_code == 422


def test_catalog_uses_the_same_bearer_authentication(monkeypatch) -> None:
    monkeypatch.setenv("ANALYZER_TOKEN", "sensitive-token")
    with client() as test_client:
        unauthorized = test_client.get("/catalog?lang=ja")
        authorized = test_client.get(
            "/catalog?lang=ja",
            headers={"Authorization": "Bearer sensitive-token"},
        )

    assert unauthorized.status_code == 401
    assert authorized.status_code == 200


def test_analyze_accepts_one_to_twenty_sentences() -> None:
    with client() as test_client:
        response = test_client.post(
            "/analyze",
            json={"lang": "ja", "sentences": ["こんにちは"]},
        )

    assert response.status_code == 200
    assert response.json()["sentences"][0]["text"] == "こんにちは"


def test_analyze_rejects_invalid_languages_and_sentence_bounds() -> None:
    invalid_payloads = [
        {"lang": "de", "sentences": ["Hallo"]},
        {"lang": "ja", "sentences": []},
        {"lang": "ja", "sentences": [" " ]},
        {"lang": "ja", "sentences": ["x" * 201]},
        {"lang": "ja", "sentences": ["x"] * 21},
    ]
    with client() as test_client:
        responses = [
            test_client.post("/analyze", json=payload)
            for payload in invalid_payloads
        ]

    assert [response.status_code for response in responses] == [422] * 5


def test_optional_bearer_auth_uses_token_comparison(monkeypatch) -> None:
    monkeypatch.setenv("ANALYZER_TOKEN", "sensitive-token")
    with client() as test_client:
        unauthorized = test_client.post(
            "/analyze",
            json={"lang": "fr", "sentences": ["Bonjour."]},
        )
        wrong = test_client.post(
            "/analyze",
            headers={"Authorization": "Bearer not-the-token"},
            json={"lang": "fr", "sentences": ["Bonjour."]},
        )
        wrong_scheme = test_client.post(
            "/analyze",
            headers={"Authorization": "Basic sensitive-token"},
            json={"lang": "fr", "sentences": ["Bonjour."]},
        )
        authorized = test_client.post(
            "/analyze",
            headers={"Authorization": "Bearer sensitive-token"},
            json={"lang": "fr", "sentences": ["Bonjour."]},
        )

    assert unauthorized.status_code == 401
    assert wrong.status_code == 401
    assert wrong_scheme.status_code == 401
    assert authorized.status_code == 200


@pytest.mark.parametrize("token", ["", " \t\n"])
def test_blank_analyzer_token_fails_startup(monkeypatch, token: str) -> None:
    monkeypatch.setenv("ANALYZER_TOKEN", token)

    with pytest.raises(RuntimeError, match="ANALYZER_TOKEN must be non-blank"):
        with client():
            pass


def test_auth_is_disabled_when_token_is_unset(monkeypatch) -> None:
    monkeypatch.delenv("ANALYZER_TOKEN", raising=False)
    with client() as test_client:
        response = test_client.post(
            "/analyze",
            json={"lang": "es", "sentences": ["Hola."]},
        )

    assert response.status_code == 200


def test_concurrent_japanese_analysis_requests_are_serialized(
    analyzer,
    monkeypatch,
) -> None:
    monkeypatch.delenv("ANALYZER_TOKEN", raising=False)
    app = create_app(lambda: analyzer)
    payload = {"lang": "ja", "sentences": ["明日は友達と映画を見に行きます。"]}

    with TestClient(app) as test_client:
        with ThreadPoolExecutor(max_workers=16) as executor:
            statuses = list(
                executor.map(
                    lambda _: test_client.post("/analyze", json=payload).status_code,
                    range(16),
                )
            )

    assert statuses == [200] * 16
