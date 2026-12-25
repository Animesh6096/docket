"""Sign-in with a signed, HTTP-only session cookie."""

import time
from collections import defaultdict, deque
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from pwdlib import PasswordHash
from sqlmodel import Session, select

from app.config import settings
from app.db import engine
from app.models import User

hasher = PasswordHash.recommended()
DUMMY = hasher.hash("no such user")
# shortcut: counted per API process, move to the database when running several API replicas
attempts: dict[str, deque[float]] = defaultdict(lambda: deque(maxlen=10))


def ensure_admin() -> None:
    with Session(engine) as session:
        if not session.exec(select(User).where(User.email == settings.admin_email)).first():
            session.add(User(email=settings.admin_email, password_hash=hasher.hash(settings.admin_password)))
            session.commit()


def verify(session: Session, email: str, password: str, client: str) -> User:
    recent = attempts[client]
    if len(recent) == recent.maxlen and time.monotonic() - recent[0] < 300:
        raise HTTPException(429, "Too many attempts. Wait five minutes and try again.")
    user = session.exec(select(User).where(User.email == email)).first()
    # Hash even for an unknown address, so timing does not reveal which addresses exist.
    if not hasher.verify(password, user.password_hash if user else DUMMY) or not user:
        recent.append(time.monotonic())
        raise HTTPException(401, "Email or password is wrong.")
    recent.clear()
    return user


def current_user(request: Request) -> str:
    if email := request.session.get("email"):
        return email
    raise HTTPException(401, "Sign in first.")


UserDep = Annotated[str, Depends(current_user)]
