from sqlalchemy import text
from sqlalchemy.orm import Session


class SystemRepository:
    """Low-level database connectivity checks."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def ping(self) -> bool:
        try:
            self._db.execute(text("SELECT 1"))
            return True
        except Exception:
            return False
