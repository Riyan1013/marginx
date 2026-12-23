"""Visitor identification behind Vercel and Render (finance/safety/clientip.py)."""

import pytest

from finance.safety.clientip import identify, normalise_ip, peer_address

SECRET = "test-secret-not-real"
ENV = {"MARGINX_PROXY_SECRET": SECRET}


def test_without_a_secret_the_mode_is_shared_and_uses_the_connecting_address():
    caller = identify({"x-forwarded-for": "203.0.113.9, 198.51.100.7"}, "10.0.0.1", environ={})
    assert caller.mode == "shared"
    assert caller.key == "peer:198.51.100.7"  # the last entry, not the claimed first one


def test_a_spoofed_first_forwarded_entry_is_ignored():
    a = identify({"x-forwarded-for": "1.1.1.1, 198.51.100.7"}, "10.0.0.1", environ={})
    b = identify({"x-forwarded-for": "2.2.2.2, 198.51.100.7"}, "10.0.0.1", environ={})
    assert a.key == b.key


def test_without_forwarded_header_the_socket_peer_is_used():
    assert identify({}, "198.51.100.7", environ={}).key == "peer:198.51.100.7"
    assert identify({}, None, environ={}).key == "peer:unknown"


def test_matching_secret_trusts_the_visitor_ip():
    headers = {
        "x-marginx-proxy-secret": SECRET,
        "x-marginx-client-ip": "203.0.113.9",
        "x-forwarded-for": "203.0.113.9, 76.76.21.1",
    }
    caller = identify(headers, "10.0.0.1", environ=ENV)
    assert caller.mode == "visitor"
    assert caller.key == "ip:203.0.113.9"


@pytest.mark.parametrize("sent", ["", "wrong", SECRET + "x", SECRET[:-1]])
def test_missing_or_wrong_secret_is_a_direct_caller(sent):
    headers = {"x-marginx-client-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9, 198.51.100.7"}
    if sent:
        headers["x-marginx-proxy-secret"] = sent
    caller = identify(headers, "10.0.0.1", environ=ENV)
    assert caller.mode == "direct"
    assert caller.key == "direct:all"  # neither the claimed IP nor any header counts


def test_client_ip_header_without_a_configured_secret_is_ignored():
    headers = {"x-marginx-proxy-secret": "", "x-marginx-client-ip": "203.0.113.9"}
    assert identify(headers, "198.51.100.7", environ={}).key == "peer:198.51.100.7"


def test_matching_secret_with_an_invalid_visitor_ip_is_not_trusted():
    headers = {"x-marginx-proxy-secret": SECRET, "x-marginx-client-ip": "not-an-ip"}
    assert identify(headers, "198.51.100.7", environ=ENV).mode == "direct"


def test_ipv6_visitors_are_grouped_by_their_64_network():
    one = normalise_ip("2001:db8:1:2:aaaa::1")
    two = normalise_ip("2001:db8:1:2:bbbb::9")
    other = normalise_ip("2001:db8:1:3::1")
    assert one == two == "2001:db8:1:2::/64"
    assert other != one


def test_ipv4_mapped_ipv6_is_the_ipv4_address():
    assert normalise_ip("::ffff:203.0.113.9") == "203.0.113.9"


@pytest.mark.parametrize("value", [None, "", "999.1.1.1", "abc", "1.2.3.4/24"])
def test_invalid_addresses_are_rejected(value):
    assert normalise_ip(value) is None


def test_invalid_last_forwarded_entry_falls_back_to_the_socket():
    assert peer_address({"x-forwarded-for": "1.1.1.1, junk"}, "198.51.100.7") == "198.51.100.7"


def test_the_secret_never_appears_in_the_key():
    headers = {"x-marginx-proxy-secret": SECRET, "x-marginx-client-ip": "203.0.113.9"}
    for env in (ENV, {}):
        caller = identify(headers, "198.51.100.7", environ=env)
        assert SECRET not in caller.key


def test_secret_whitespace_is_ignored_on_both_sides():
    headers = {"x-marginx-proxy-secret": SECRET + "\n", "x-marginx-client-ip": "203.0.113.9"}
    assert identify(headers, None, environ={"MARGINX_PROXY_SECRET": f"  {SECRET}\n"}).mode == "visitor"


def test_several_secrets_allow_rotation():
    env = {"MARGINX_PROXY_SECRET": f"old-value-not-real, {SECRET}"}
    for sent in ("old-value-not-real", SECRET):
        headers = {"x-marginx-proxy-secret": sent, "x-marginx-client-ip": "203.0.113.9"}
        assert identify(headers, None, environ=env).mode == "visitor"
    headers = {"x-marginx-proxy-secret": "", "x-marginx-client-ip": "203.0.113.9"}
    assert identify(headers, None, environ=env).mode == "direct"
    assert identify(headers, None, environ={"MARGINX_PROXY_SECRET": " , "}).mode == "shared"


def test_scoped_ipv6_does_not_crash():
    assert normalise_ip("fe80::1%eth0") == "fe80::/64"
    assert peer_address({"x-forwarded-for": "fe80::1%x"}, None) == "fe80::/64"


def test_network_key_groups_ipv6_by_48():
    headers = {"x-marginx-proxy-secret": SECRET, "x-marginx-client-ip": "2001:db8:1:2::1"}
    caller = identify(headers, None, environ=ENV)
    assert caller.key_for("visitor") == "ip:2001:db8:1:2::/64"
    assert caller.key_for("network") == "net:2001:db8:1::/48"
    ipv4 = identify(dict(headers, **{"x-marginx-client-ip": "203.0.113.9"}), None, environ=ENV)
    assert ipv4.key_for("visitor") == "ip:203.0.113.9"
    assert ipv4.key_for("network") == "net:203.0.113.9"
