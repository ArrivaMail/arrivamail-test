"""Real email inboxes for automated tests. Standard library only. Python 3.9+.

    from arrivamail_test import create_inbox
    inbox = create_inbox()
    sign_up(inbox.address)
    code = inbox.wait_for_code()

With pytest installed, the ``inbox`` fixture is available with no import.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

__version__ = "0.1.0"
__all__ = ["create_inbox", "TestInbox", "ArrivaMailTestError"]


class ArrivaMailTestError(Exception):
    def __init__(self, message, code=None, status=None):
        super().__init__(message)
        self.code, self.status = code, status


def _api():
    return os.environ.get("ARRIVAMAIL_BASE_URL", "https://api.arrivamail.com").rstrip("/")


def _key_file():
    return Path(os.environ.get("ARRIVAMAIL_TEST_KEY_FILE") or Path.home() / ".arrivamail" / "test-key.json")


def _call(method, path, key=None, body=None):
    headers = {"user-agent": f"arrivamail-test-python/{__version__}"}
    if key:
        headers["authorization"] = f"Bearer {key}"
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["content-type"] = "application/json"
    req = urllib.request.Request(_api() + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as res:
            return json.loads(res.read())
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read()).get("error", {})
        except (ValueError, AttributeError):
            err = {}
        text = err.get("message") or f"HTTP {e.code}"
        if isinstance(err.get("next_action"), str):
            text += " " + err["next_action"]
        raise ArrivaMailTestError(text, err.get("code"), e.code) from None
    except urllib.error.URLError as e:
        raise ArrivaMailTestError(f"Could not reach {_api()}: {e.reason}.", "network") from None


def _saved_key():
    try:
        saved = json.loads(_key_file().read_text())
        ends = datetime.fromisoformat(saved["expires_at"].replace("Z", "+00:00")).timestamp()
        if saved["base"] == _api() and ends > time.time() + 3600:
            return saved["api_key"]
    except (OSError, ValueError, KeyError):
        pass
    return None


def _get_key():
    if os.environ.get("ARRIVAMAIL_API_KEY"):
        return os.environ["ARRIVAMAIL_API_KEY"]
    file = _key_file()
    lock = Path(f"{file}.lock")
    file.parent.mkdir(parents=True, exist_ok=True)
    # Parallel test workers share one free account instead of opening one each.
    for _ in range(150):
        key = _saved_key()
        if key:
            return key
        try:
            lock.mkdir()
        except FileExistsError:
            try:
                if time.time() - lock.stat().st_mtime > 30:
                    lock.rmdir()
            except OSError:
                pass
            time.sleep(0.2)
            continue
        try:
            key = _saved_key()
            if key:
                return key
            made = _call("POST", "/v1/sandbox/provision", body={"source": "arrivamail-test", "name": "arrivamail-test"})
            fd = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                json.dump({"base": _api(), "api_key": made["api_key"], "expires_at": made["expires_at"], "claim_url": made["claim_url"]}, f)
            return made["api_key"]
        finally:
            try:
                lock.rmdir()
            except OSError:
                pass
    raise ArrivaMailTestError("Timed out waiting for another process to open the free test account.", "lock_timeout")


def _matches(want, value):
    if want is None:
        return True
    if isinstance(want, re.Pattern):
        return bool(want.search(value or ""))
    return want.lower() in (value or "").lower()


class TestInbox:
    __test__ = False  # Not a pytest test class.

    def __init__(self, key, inbox):
        self._key, self._start, self._cursors = key, inbox["created_at"], {}
        self.id, self.address = inbox["id"], inbox["address"]

    def _wait(self, kind, timeout, subject, sender):
        deadline = time.monotonic() + timeout
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                what = "email" if kind == "message" else kind
                raise ArrivaMailTestError(f"No {what} reached {self.address} within {timeout} seconds.", "timeout")
            q = urllib.parse.urlencode({"for": kind, "since": self._cursors.get(kind, self._start), "timeout": max(1, min(int(left), 60))})
            try:
                r = _call("GET", f"/v1/inboxes/{self.id}/wait?{q}", self._key)
            except ArrivaMailTestError as e:
                if e.status != 429:
                    raise
                time.sleep(1)  # Too many tests waiting at once: try again shortly.
                continue
            if r["status"] != "matched":
                continue
            self._cursors[kind] = r["cursor"]
            m = r["message"]
            if _matches(subject, m.get("subject")) and _matches(sender, (m.get("from") or {}).get("address")):
                return m

    def wait_for_email(self, timeout=60, subject=None, sender=None):
        """The next email as a dict, with subject, from, text and html_sanitised."""
        return self._wait("message", timeout, subject, sender)

    def wait_for_code(self, timeout=60, subject=None, sender=None):
        """The next sign-up or sign-in code, as a string."""
        return self._wait("code", timeout, subject, sender)["extracted"]["codes"][0]["value"]

    def wait_for_link(self, timeout=60, subject=None, sender=None):
        """The next confirmation or sign-in link, as a string."""
        found = self._wait("link", timeout, subject, sender)["extracted"]
        return (found.get("magic_links") or found["links"])[0]["url"]

    def simulate(self, scenario="code"):
        """Puts a sample email in this inbox. Free test accounts only."""
        _call("POST", f"/v1/sandbox/inboxes/{self.id}/simulate", self._key, {"scenario": scenario})


def create_inbox(api_key=None):
    """Opens a new, empty, real email address."""
    key = api_key or _get_key()
    # The service allows 10 new inboxes a minute for each key. A big test run
    # waits its turn here instead of failing.
    deadline = time.monotonic() + 130
    while True:
        try:
            return TestInbox(key, _call("POST", "/v1/inboxes", key, {}))
        except ArrivaMailTestError as e:
            if e.status != 429 or time.monotonic() > deadline:
                raise
        time.sleep(5)


try:
    import pytest
except ImportError:
    pass
else:
    @pytest.fixture
    def inbox():
        """A new real email address for this test."""
        return create_inbox()
