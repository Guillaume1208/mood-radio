import pytest
from fakes import FakeSpotify, make_client


@pytest.fixture
def fake() -> FakeSpotify:
    return FakeSpotify()


@pytest.fixture
def client(fake: FakeSpotify):
    with make_client(fake) as c:
        yield c
