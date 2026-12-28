"""POST /api/v1/cost-model/bulk: the same results as the single route, the risk
labels, row errors, and the route's own limits."""

import asyncio
import json
import random
import threading
import time
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from finance.fullcosts.bulk import include_bulk_check, routes
from finance.fullcosts.bulk.schemas import MAX_ROWS
from finance.calc.costmodel import vocab
from finance.safety.limits import BULK_RULES, GROUPS, MINUTE, STUDIO_RULES, Limiter, Rule
from main import app

URL = "/api/v1/cost-model/bulk"
SINGLE = "/api/v1/cost-model/evaluate"
METHODS = ("IN_US_DAP", "IN_US_DDP", "GB_GB_SELLER_VAT", "GB_GB_MARKETPLACE_VAT")

DAP = {"price": "100", "productCost": "1680", "freight": "672", "marketplaceFeePercent": "12", "paymentFeePercent": "0",
       "returnRatePercent": "0", "exchangeRate": "84", "fxFeePercent": "2"}
DDP = {**DAP, "customsValue": "80", "dutyRatePercent": "10"}
UK = {"price": "120", "vatRatePercent": "20", "productCost": "40", "fulfilment": "8", "marketplaceFeePercent": "10",
      "paymentFeePercent": "0", "returnRatePercent": "0"}
USUAL = {"IN_US_DAP": (DAP, "58.24"), "IN_US_DDP": (DDP, "50.24"),
         "GB_GB_SELLER_VAT": (UK, "40.00"), "GB_GB_MARKETPLACE_VAT": (UK, "40.00")}


@pytest.fixture()
def client(monkeypatch):
    # Hundreds of single calls: lift the Studio limit, which is tested elsewhere.
    monkeypatch.setitem(STUDIO_RULES, "shared", ())
    monkeypatch.setitem(STUDIO_RULES, "direct", ())
    with TestClient(app) as test_client:
        yield test_client


def send(client, method, products, first=1):
    body = {"sellingMethod": method, "rows": [{"row": first + n, "values": v} for n, v in enumerate(products)]}
    return client.post(URL, json=body)


def rows_of(client, method, products):
    response = send(client, method, products)
    assert response.status_code == 200, response.text
    return response.json()["rows"]


def generated(method, rng):
    """A product with the main fields and, now and then, any of the optional ones."""
    def money(low, high, places=2):
        return f"{rng.uniform(low, high):.{places}f}"

    india = method.startswith("IN_US")
    values = {
        "price": money(5, 400), "marketplaceFeePercent": money(0, 25, 1), "paymentFeePercent": money(0, 5, 1),
        "returnRatePercent": money(0, 30, 1),
    }
    if india:
        values |= {"productCost": money(50, 9000), "exchangeRate": money(60, 100, rng.choice((0, 2, 6))),
                   "fxFeePercent": money(0, 4, 1), "freight": money(10, 4000, rng.choice((0, 2, 6)))}
        if rng.random() < 0.3:
            values |= {"freightCurrency": "USD", "freight": money(1, 60)}
        if method == "IN_US_DDP" or rng.random() < 0.3:
            values |= {"customsValue": money(1, 300), "dutyRatePercent": money(0, 40, 1)}
        if rng.random() < 0.2:
            values |= {"brokeragePerShipment": money(10, 300), "unitsPerShipment": rng.randint(1, 500)}
        if rng.random() < 0.2:
            values |= {"rateEnteredOn": "2026-01-15"}
    else:
        values |= {"productCost": money(1, 150), "fulfilment": money(0, 30), "vatRatePercent": rng.choice(("20", "5", "0"))}
        if rng.random() < 0.3:
            values["feeBase"] = "price_without_tax"
    if rng.random() < 0.3:
        values |= {"advertisingPerUnit": money(0, 12), "packaging": money(0, 5), "otherCosts": money(0, 9)}
    if rng.random() < 0.2:
        values |= {"marketplaceFeePerOrder": money(0, 2), "unitsPerOrder": rng.randint(1, 5)}
    if rng.random() < 0.2:
        values |= {"refundPercent": money(50, 100, 0), "returnShipping": money(0, 12)}
    return values


def plain(value: Decimal) -> str:
    text = format(value, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def test_usual_figures(client):
    for method, (values, profit) in USUAL.items():
        row, = rows_of(client, method, [values])
        assert row["result"]["profit"] == profit


@pytest.mark.parametrize("method", METHODS)
def test_bulk_equals_single_for_generated_products(client, method):
    """150 products each, 600 in all: result and risk test against separate single calls."""
    rng = random.Random(f"bulk {method}")
    products = [generated(method, rng) for _ in range(150)]
    rows = [row for n in range(0, len(products), MAX_ROWS) for row in rows_of(client, method, products[n : n + MAX_ROWS])]
    seen = set()
    for values, row in zip(products, rows, strict=True):
        def single(changed):
            answer = client.post(SINGLE, json={"sellingMethod": method, **changed})
            assert answer.status_code == 200, answer.text
            return answer.json()["result"]

        now = single(values)
        assert row["errors"] == []
        assert row["result"] == {
            "profit": now["profit"], "status": now["status"], "statusNote": now["statusNote"],
            "marginPercent": now["marginPercent"], "breakEvenPrice": now["breakEvenPrice"]["price"],
        }

        # The risk test by hand, through the single route. It takes 6 decimals,
        # so a freight with 6 decimals is tested through the exact status only.
        key = "freight" if method.startswith("IN_US") else "fulfilment"
        dearer = Decimal(values[key]) * Decimal("1.5")
        changed = {**values, key: plain(dearer)}
        assert row["riskTest"]["freight"] == plain(dearer)
        if key == "freight":
            weaker = Decimal(values["exchangeRate"]) * Decimal("0.95")
            changed["exchangeRate"] = plain(weaker)
            assert row["riskTest"]["exchangeRate"] == plain(weaker)
        else:
            assert row["riskTest"]["exchangeRate"] is None  # nothing is converted: skipped
        if -Decimal(changed[key]).as_tuple().exponent <= 6:
            tested = single(changed)
            assert (row["riskTest"]["profit"], row["riskTest"]["status"]) == (tested["profit"], tested["status"])

        if row["result"]["status"] == "LOSS":
            expected = "loses_money"
        elif row["result"]["status"] == row["riskTest"]["status"] == "PROFITABLE":
            expected = "healthy"
        else:
            expected = "at_risk"
        assert row["risk"] == expected
        seen.add(row["risk"])
    assert seen == {"loses_money", "at_risk", "healthy"}


def test_risk_labels_at_the_edges(client):
    free = {**UK, "vatRatePercent": "0", "marketplaceFeePercent": "0", "productCost": "100"}
    loss, even_now, even_later, healthy, even_both, tiny_loss = rows_of(client, "GB_GB_SELLER_VAT", [
        {**free, "price": "107.99"},
        {**free, "price": "108"},  # exactly 0 now, a loss in the test
        {**free, "price": "112"},  # profit now, exactly 0 in the test (8 -> 12)
        {**free, "price": "112.01"},
        {**free, "price": "100", "fulfilment": "0"},  # exactly 0 in both
        {**free, "price": "107.999"},  # shown as 0.00, but a loss
    ])
    assert [r["risk"] for r in (loss, even_now, even_later, healthy, even_both, tiny_loss)] == [
        "loses_money", "at_risk", "at_risk", "healthy", "at_risk", "loses_money"]
    assert tiny_loss["result"]["profit"] == "0.00" and tiny_loss["result"]["statusNote"]


@pytest.mark.parametrize("price,cost,freight,fee,profit", [
    ("15", "200", "9.6", "4", "2.40"), ("15", "200", "9", "10", "2.10"),
])
def test_dollar_terms_that_cancel_out_in_the_test_are_at_risk(client, price, cost, freight, fee, profit):
    """Revenue, fees and USD freight cancel exactly in the risk test. What is
    left is the product cost: a loss, and never an error."""
    values = {"price": price, "productCost": cost, "freight": freight, "freightCurrency": "USD", "marketplaceFeePercent": fee,
              "paymentFeePercent": "0", "returnRatePercent": "0", "exchangeRate": "83.5", "fxFeePercent": "0"}
    row, = rows_of(client, "IN_US_DAP", [values])
    assert row["errors"] == []
    assert (row["risk"], row["result"]["profit"]) == ("at_risk", profit)
    # Minus the product cost at the weaker rate: 200 / (83.5 x 0.95) = 2.52.
    assert (row["riskTest"]["profit"], row["riskTest"]["status"], row["riskTest"]["statusNote"]) == ("-2.52", "LOSS", None)


def test_dollar_terms_that_cancel_out_today_lose_money(client):
    """The same in today's figures: Full costs and Bulk check both show the loss."""
    values = {"price": "15", "productCost": "200", "freight": "14.40", "freightCurrency": "USD", "marketplaceFeePercent": "4",
              "paymentFeePercent": "0", "returnRatePercent": "0", "exchangeRate": "84", "fxFeePercent": "0"}
    row, = rows_of(client, "IN_US_DAP", [values])
    assert (row["errors"], row["risk"], row["result"]["profit"]) == ([], "loses_money", "-2.38")  # 200 / 84


def test_the_opposite_quote_weakens_the_same_currency(client):
    per_usd, per_inr = rows_of(client, "IN_US_DAP", [
        {**DAP, "exchangeRate": "80"}, {**DAP, "exchangeRate": "0.0125", "exchangeRateQuote": "target_per_source"}])
    assert per_usd["riskTest"]["exchangeRate"] == "76"
    assert per_inr["riskTest"]["exchangeRate"].startswith("0.01315789")
    assert per_usd["riskTest"]["profit"] == per_inr["riskTest"]["profit"]


def test_risk_test_keeps_long_numbers_within_the_limits(client):
    row, = rows_of(client, "IN_US_DAP", [{**DAP, "freight": "672.123457", "exchangeRate": "84.1234567890123456"}])
    assert row["errors"] == [] and row["riskTest"]["freight"] == "1008.1851855"


def test_a_bad_row_never_stops_the_others(client):
    without_price = {k: v for k, v in DAP.items() if k != "price"}
    rows = rows_of(client, "IN_US_DAP", [
        DAP, {**DAP, "price": "abc"}, without_price, {**DAP, "marketplaceFeePercent": "120"}, {**DAP, "price": "0"},
        {**DAP, "fulfilment": "1", "vatRatePercent": "20"}, {**DAP, "colour": "red"}, {**DAP, "productCost": "-5"},
        {**DAP, "freight": "999999999999"}, {}, DAP,
    ])
    good = rows[0]
    assert rows[-1] == {**good, "row": 11}
    for row in rows[1:-1]:
        assert row["errors"] and row["result"] is None and row["risk"] is None and row["riskTest"] is None
    assert rows[1]["errors"][0]["field"] == "price"
    assert rows[2]["errors"] == [{"field": "price", "message": "Required"}]
    assert rows[3]["errors"] == [{"field": "marketplaceFeePercent", "message": "Must be at most 100%"}]
    assert rows[4]["errors"] == [{"field": "price", "message": "Must be greater than 0"}]
    assert rows[5]["errors"] == [{"field": "vatRatePercent", "message": "Not used for this way of selling"}]
    assert rows[6]["errors"] == [{"field": "colour", "message": "Not a known field"}]


def test_a_crash_in_one_row_stays_in_that_row(client, monkeypatch):
    from finance.fullcosts.bulk import service

    real = service.evaluate_full_costs

    def sometimes(request, now):
        if request.price == 13:
            raise RuntimeError("steps miss the profit")
        return real(request, now)

    monkeypatch.setattr(service, "evaluate_full_costs", sometimes)
    rows = rows_of(client, "IN_US_DAP", [DAP, {**DAP, "price": "13"}, DAP])
    assert rows[1]["errors"] == [{"field": "", "message": service.NOT_CALCULATED}]
    assert rows[0]["result"]["profit"] == rows[2]["result"]["profit"] == "58.24"


def test_row_numbers_and_order_come_back_unchanged(client):
    body = {"sellingMethod": "IN_US_DAP", "rows": [{"row": n, "values": DAP} for n in (7, 3, 501)]}
    assert [r["row"] for r in client.post(URL, json=body).json()["rows"]] == [7, 3, 501]


def test_batch_limits(client):
    assert len(rows_of(client, "IN_US_DAP", [DAP] * MAX_ROWS)) == MAX_ROWS
    for response in (
        send(client, "IN_US_DAP", [DAP] * (MAX_ROWS + 1)),
        send(client, "IN_US_DAP", []),
        send(client, "MARS", [DAP]),
        client.post(URL, content=b"not json"),
        client.post(URL, content=b""),
        client.post(URL, json={"sellingMethod": "IN_US_DAP", "rows": [{"row": 1, "values": DAP, "sku": "A"}]}),
    ):
        assert response.status_code == 422
        for item in response.json()["detail"]:
            assert item["loc"][0] == "body" and "input" not in item and "ctx" not in item


def test_body_size_is_limited_with_and_without_a_length(client):
    huge = json.dumps({"sellingMethod": "IN_US_DAP", "rows": [{"row": 1, "values": {"price": "9" * (routes.MAX_BODY_BYTES + 1)}}]}).encode()
    assert client.post(URL, content=huge).status_code == 413
    assert client.post(URL, content=(huge[n : n + 50_000] for n in range(0, len(huge), 50_000))).status_code == 413
    # The fullest batch the page can send fits.
    rng = random.Random(1)
    fullest = max((generated("IN_US_DDP", rng) for _ in range(500)), key=lambda v: len(json.dumps(v)))
    assert len(json.dumps([{"row": 500, "values": fullest}] * MAX_ROWS)) < routes.MAX_BODY_BYTES / 2


def test_bulk_has_its_own_rate_limit(client, monkeypatch):
    assert GROUPS[("POST", URL)] == "bulk"
    monkeypatch.setitem(BULK_RULES, "shared", (Rule("visitor", 2, MINUTE, "Wait {wait}."),))
    monkeypatch.setitem(BULK_RULES, "direct", (Rule("visitor", 2, MINUTE, "Wait {wait}."),))
    assert [send(client, "IN_US_DAP", [DAP]).status_code for _ in range(3)] == [200, 200, 429]
    refused = send(client, "IN_US_DAP", [DAP])
    assert int(refused.headers["retry-after"]) >= 1 and refused.json()["limit"] == "bulk"
    assert client.post(SINGLE, json={"sellingMethod": "IN_US_DAP", **DAP}).status_code == 200


def test_a_full_file_fits_well_inside_the_limit():
    batches = 500 // MAX_ROWS
    assert all(rule.limit >= 5 * batches for rules in BULK_RULES.values() for rule in rules)


def test_only_so_many_batches_run_at_once(client, monkeypatch):
    monkeypatch.setenv("MARGINX_PROXY_SECRET", "test-only")
    headers = {"x-marginx-proxy-secret": "test-only", "x-marginx-client-ip": "203.0.113.7"}
    body = {"sellingMethod": "IN_US_DAP", "rows": [{"row": 1, "values": DAP}]}
    post = lambda: client.post(URL, json=body, headers=headers)
    monkeypatch.setitem(routes._running, "ip:203.0.113.7", routes.MAX_PER_VISITOR)
    refused = post()
    assert (refused.status_code, refused.headers["retry-after"]) == (429, "5")
    assert "limit" not in refused.json()  # how the page tells "busy" from this visitor's own limit
    monkeypatch.setitem(routes._running, "ip:203.0.113.7", routes.MAX_PER_VISITOR - 1)
    assert post().status_code == 200
    monkeypatch.setitem(routes._running, "ip:198.51.100.1", routes.MAX_AT_ONCE - 1)
    assert post().status_code == 429
    monkeypatch.delitem(routes._running, "ip:198.51.100.1")
    assert post().status_code == 200
    assert routes._running == {"ip:203.0.113.7": 1}  # every finished batch gave its place back


def test_a_batch_past_the_deadline_stops(client, monkeypatch):
    monkeypatch.setattr(routes, "DEADLINE_SECONDS", -1)
    assert send(client, "IN_US_DAP", [DAP]).status_code == 503
    assert not routes._running


def test_a_batch_stops_when_its_visitor_leaves(monkeypatch):
    """Through the whole app and its middleware, as a real server calls it."""
    calculated = []
    real = routes._check_slice
    monkeypatch.setattr(routes, "_check_slice", lambda *a: (calculated.append(1), time.sleep(0.05), real(*a))[2])
    body = json.dumps({"sellingMethod": "IN_US_DAP", "rows": [{"row": n, "values": DAP} for n in range(1, MAX_ROWS + 1)]}).encode()
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http", "path": URL,
             "raw_path": URL.encode(), "query_string": b"", "root_path": "", "headers": [], "client": ("203.0.113.9", 1), "server": ("test", 80)}

    async def visit():
        messages = iter([{"type": "http.request", "body": body, "more_body": False}])

        async def receive():
            for message in messages:
                return message
            await asyncio.sleep(0.12)
            return {"type": "http.disconnect"}

        async def ignore(message):
            pass

        await app(scope, receive, ignore)

    asyncio.run(visit())
    assert 1 <= len(calculated) < MAX_ROWS / routes.SLICE
    assert not routes._running


def test_bulk_counters_do_not_grow_without_end(monkeypatch):
    from finance.safety import limits
    from finance.safety.clientip import Caller

    monkeypatch.setattr(limits, "MAX_COUNTERS", 10)
    now = [1_000_000.0]
    limiter = Limiter(lambda: now[0])
    for n in range(200):
        limiter.check("bulk", Caller("visitor", f"10.0.0.{n}"))
        now[0] += limits.PRUNE_EVERY
    assert len(limiter._counts["bulk"]) <= 12


def test_nothing_about_the_products_is_logged(client, caplog):
    with caplog.at_level("DEBUG"):
        send(client, "IN_US_DAP", [{**DAP, "price": "98765.43"}, {**DAP, "price": "secret-price"}])
    assert "98765.43" not in caplog.text and "secret-price" not in caplog.text


def test_the_server_answers_others_while_it_calculates(client):
    """Health checks keep answering quickly while full batches run."""
    stop = threading.Event()
    statuses = []

    def load():
        while not stop.is_set() and len(statuses) < 20:
            statuses.append(send(client, "IN_US_DDP", [DDP] * MAX_ROWS).status_code)

    worker = threading.Thread(target=load)
    worker.start()
    waits = []
    try:
        for _ in range(40):
            started = time.perf_counter()
            assert client.get("/health").status_code == 200
            waits.append(time.perf_counter() - started)
    finally:
        stop.set()
        worker.join()
    assert set(statuses) == {200}
    assert sorted(waits)[len(waits) // 2] < 0.25  # generous: a slow CI machine must pass too


def test_switch_off_means_no_route(monkeypatch):
    monkeypatch.setattr(vocab, "COST_MODEL_ENABLED", False)
    off = FastAPI()
    assert include_bulk_check(off) is False
    assert TestClient(off).post(URL, json={}).status_code == 404
