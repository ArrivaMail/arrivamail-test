import pytest
from arrivamail_test import ArrivaMailTestError


def test_reads_a_code(inbox):
    inbox.simulate("code")
    assert inbox.wait_for_code(timeout=30) == "042069"


def test_reads_a_link(inbox):
    inbox.simulate("link")
    assert inbox.wait_for_link(timeout=30).startswith("https://app.service.example/")


def test_filters_by_subject(inbox):
    inbox.simulate("code")
    inbox.simulate("link")
    assert inbox.wait_for_email(timeout=30, subject="sign in")["subject"] == "Sign in to Service"


def test_says_when_nothing_arrives(inbox):
    with pytest.raises(ArrivaMailTestError, match="No code reached"):
        inbox.wait_for_code(timeout=2)
