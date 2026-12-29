"""Sign-in with a signed, HTTP-only session cookie."""

import time
from collections import defaultdict, deque
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from pwdlib import PasswordHash
from sqlmodel import Session, select

from app.config import settings
from app.db import SessionDep, engine
from app.models import Role, User

hasher = PasswordHash.recommended()
DUMMY = hasher.hash("no such user")
# shortcut: counted per API process, move to the database when running several API replicas
attempts: dict[str, deque[float]] = defaultdict(lambda: deque(maxlen=10))


def ensure_admin() -> None:
    """Without an admin nobody could add people. With one, a removed first account must not come back."""
    with Session(engine) as session:
        if not session.exec(select(User).where(User.role == Role.admin)).first():
            password = hasher.hash(settings.admin_password)
            session.add(User(email=settings.admin_email.lower(), password_hash=password, role=Role.admin))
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


def current_user(request: Request, session: SessionDep) -> User:
    """Looked up on every request, so a removed account is out at once."""
    if user := session.get(User, request.session.get("user", 0)):
        return user
    raise HTTPException(401, "Sign in first.")


UserDep = Annotated[User, Depends(current_user)]


def email_of(user: UserDep) -> str:
    return user.email


def admin_only(user: UserDep) -> str:
    if user.role != Role.admin:
        raise HTTPException(403, "Only an admin can do this.")
    return user.email


EmailDep = Annotated[str, Depends(email_of)]
AdminDep = Annotated[str, Depends(admin_only)]
