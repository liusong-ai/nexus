"""Sample Python file for parser tests."""


class MyService:
    """A service class."""

    def __init__(self, name: str) -> None:
        self.name = name

    def greet(self, user: str) -> str:
        """Return a greeting."""
        return f"Hello {user} from {self.name}"

    async def fetch_data(self, url: str) -> dict:
        """Async method example."""
        return {"url": url}


def standalone_function(x: int, y: int) -> int:
    """Add two numbers."""
    return x + y


def main() -> None:
    svc = MyService("test")
    print(svc.greet("world"))
