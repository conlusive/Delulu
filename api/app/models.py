"""Database schema. Rules the data must always obey live here as constraints, not only in code."""

from datetime import datetime, time

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

EVENT_TONES = ("cobalt", "ember", "lime", "pink")
EVENT_STATUSES = ("draft", "published", "cancelled")
TICKET_STATUSES = ("available", "low", "soldOut", "soon")
ISSUED_TICKET_STATUSES = ("valid", "cancelled")
# admin runs the whole panel; scanner may only work the door (scan, look up guests).
ADMIN_ROLES = ("admin", "scanner")
# refund_needed: the provider took the money but no tickets could be issued (late, sold out).
ORDER_STATUSES = ("pending", "paid", "expired", "declined", "refund_needed", "refunded")
MAX_ORDER_QUANTITY = 6


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class Venue(Base):
    __tablename__ = "venues"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    address: Mapped[str] = mapped_column(String(240))
    shelter: Mapped[str] = mapped_column(Text, default="", server_default="")


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (
        CheckConstraint(r"slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'", name="slug_format"),
        CheckConstraint(_in("tone", EVENT_TONES), name="tone_known"),
        CheckConstraint(_in("status", EVENT_STATUSES), name="status_known"),
        CheckConstraint("route_number > 0", name="route_number_positive"),
        CheckConstraint("min_age BETWEEN 0 AND 99", name="min_age_range"),
        # The night plan on the site assumes a party shorter than a day.
        CheckConstraint(
            "ends_at > starts_at AND ends_at - starts_at < interval '24 hours'",
            name="duration_valid",
        ),
        # Only https links: the value ends up in an href.
        CheckConstraint("ticket_url IS NULL OR ticket_url ~ '^https://'", name="ticket_url_https"),
        Index("ix_events_status_starts_at", "status", "starts_at"),
        Index("ix_events_venue_id", "venue_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    title: Mapped[str] = mapped_column(String(120))
    summary: Mapped[str] = mapped_column(Text)
    tone: Mapped[str] = mapped_column(String(16))
    route_number: Mapped[int] = mapped_column(unique=True)
    genres: Mapped[list[str]] = mapped_column(
        ARRAY(String(40)), default=list, server_default=text("'{}'")
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    venue_id: Mapped[int] = mapped_column(ForeignKey("venues.id", ondelete="RESTRICT"))
    min_age: Mapped[int] = mapped_column(default=18, server_default="18")
    dress_code: Mapped[str] = mapped_column(Text, default="", server_default="")
    ticket_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), default="draft", server_default="draft")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # onupdate fires only for ORM updates; raw SQL must set updated_at itself.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    venue: Mapped[Venue] = relationship()
    lineup: Mapped[list["LineupSlot"]] = relationship(
        back_populates="event", cascade="all, delete-orphan", order_by="LineupSlot.id"
    )
    tickets: Mapped[list["TicketTier"]] = relationship(
        back_populates="event", cascade="all, delete-orphan", order_by="TicketTier.position"
    )


class LineupSlot(Base):
    """Wall clock start of a set in Kyiv time; the set lasts until the next one starts."""

    __tablename__ = "lineup_slots"
    __table_args__ = (Index("ix_lineup_slots_event_id", "event_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    time: Mapped[time] = mapped_column(Time)
    artist: Mapped[str] = mapped_column(String(120))
    style: Mapped[str] = mapped_column(String(60))

    event: Mapped[Event] = relationship(back_populates="lineup")


class TicketTier(Base):
    __tablename__ = "ticket_tiers"
    __table_args__ = (
        UniqueConstraint("event_id", "position", name="uq_ticket_tiers_event_id_position"),
        # Issued tickets point at a tier by name, so a name must identify the tier within the event.
        UniqueConstraint("event_id", "name", name="uq_ticket_tiers_event_id_name"),
        CheckConstraint(_in("status", TICKET_STATUSES), name="status_known"),
        CheckConstraint("price_uah >= 0", name="price_non_negative"),
        CheckConstraint("capacity IS NULL OR capacity >= 0", name="capacity_non_negative"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    position: Mapped[int]
    name: Mapped[str] = mapped_column(String(80))
    price_uah: Mapped[int]
    status: Mapped[str] = mapped_column(String(16), default="soon", server_default="soon")
    note: Mapped[str | None] = mapped_column(String(160))
    # Own tickets that may be issued for this tier; NULL means no limit (e.g. sold elsewhere).
    capacity: Mapped[int | None]

    event: Mapped[Event] = relationship(back_populates="tickets")


class AdminUser(Base):
    __tablename__ = "admin_users"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint(_in("role", ADMIN_ROLES), name="role_known"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(16), default="admin", server_default="admin")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AdminSession(Base):
    """Server-side session. Only a hash of the cookie token is stored."""

    __tablename__ = "admin_sessions"
    __table_args__ = (
        CheckConstraint("expires_at > created_at", name="expires_after_creation"),
        Index("ix_admin_sessions_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("admin_users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LoginFailure(Base):
    """A failed sign-in, kept only to throttle guessing; rows older than the window are pruned."""

    __tablename__ = "login_failures"
    __table_args__ = (Index("ix_login_failures_email_created_at", "email", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class GuestLoginFailure(Base):
    """A password guess by a guest, recorded before it is checked; pruned after the window.

    Separate from the admin failures so guests and the organizer never share a limit.
    """

    __tablename__ = "guest_login_failures"
    __table_args__ = (Index("ix_guest_login_failures_email_created_at", "email", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base):
    """A guest account, created only after an email code proves the address.

    The password is optional: guests who signed in by code alone have none until they set one.
    """

    __tablename__ = "users"
    __table_args__ = (CheckConstraint("email = lower(email)", name="email_lowercase"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Set when an emailed code proved the address. Accounts made while verification was off
    # have none and cannot sign in once verification is required (they recover with a code).
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RateHit(Base):
    """One counted request of a rate-limited action from one client; see app.rate_limit."""

    __tablename__ = "rate_hits"
    __table_args__ = (Index("ix_rate_hits_kind_key_created_at", "kind", "key", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(40))
    key: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserSession(Base):
    """Server-side guest session. Only a hash of the cookie token is stored."""

    __tablename__ = "user_sessions"
    __table_args__ = (
        CheckConstraint("expires_at > created_at", name="expires_after_creation"),
        Index("ix_user_sessions_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LoginCode(Base):
    """A one-time sign-in code sent by email. Only a hash is stored; rows are short-lived."""

    __tablename__ = "login_codes"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint("expires_at > created_at", name="expires_after_creation"),
        CheckConstraint("attempts >= 0", name="attempts_non_negative"),
        Index("ix_login_codes_email_created_at", "email", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254))
    code_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Ticket(Base):
    """An issued ticket. The code is the secret shown to the holder and scanned at the door.

    Tier name and price are copied because the admin replaces tier rows on every event save.
    """

    __tablename__ = "tickets"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        # A batch ticket is printed and has no holder email; every other ticket must have one.
        CheckConstraint("email IS NOT NULL OR batch_id IS NOT NULL", name="holder_known"),
        CheckConstraint(_in("status", ISSUED_TICKET_STATUSES), name="status_known"),
        CheckConstraint("price_uah >= 0", name="price_non_negative"),
        CheckConstraint("(status = 'cancelled') = (cancelled_at IS NOT NULL)", name="cancel_time"),
        CheckConstraint("status = 'valid' OR checked_in_at IS NULL", name="checked_in_is_valid"),
        Index("ix_tickets_email", "email"),
        Index("ix_tickets_order_id", "order_id"),
        Index("ix_tickets_batch_id", "batch_id"),
        Index("ix_tickets_event_id_tier_name", "event_id", "tier_name"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    # RESTRICT: an event with tickets must not silently disappear.
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="RESTRICT"))
    tier_name: Mapped[str] = mapped_column(String(80))
    price_uah: Mapped[int]
    email: Mapped[str | None] = mapped_column(String(254))
    status: Mapped[str] = mapped_column(String(16), default="valid", server_default="valid")
    # Client-chosen key that makes a repeated issue request return the same ticket.
    issue_key: Mapped[str | None] = mapped_column(String(64), unique=True)
    issued_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set once at the door. A checked-in ticket stays "valid" so it still counts against capacity.
    checked_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checked_in_by: Mapped[int | None] = mapped_column(
        ForeignKey("admin_users.id", ondelete="SET NULL")
    )
    # Set for tickets bought online; NULL for tickets an admin issued by hand.
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="RESTRICT"))
    # Set for tickets made in advance for the door, a box office or a promoter.
    batch_id: Mapped[int | None] = mapped_column(
        ForeignKey("ticket_batches.id", ondelete="RESTRICT")
    )

    event: Mapped[Event] = relationship()
    batch: Mapped["TicketBatch | None"] = relationship(lazy="selectin")


class TicketBatch(Base):
    """A set of tickets made at once for one event and tier, e.g. for a box office or a promoter.

    The tickets exist and scan from the start and count against the tier's capacity. They are
    free in the books: whatever the holder paid, the organizer took outside the site.
    """

    __tablename__ = "ticket_batches"
    __table_args__ = (
        CheckConstraint("quantity BETWEEN 1 AND 500", name="quantity_bounded"),
        Index("ix_ticket_batches_event_id", "event_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="RESTRICT"))
    tier_name: Mapped[str] = mapped_column(String(80))
    label: Mapped[str] = mapped_column(String(80))
    quantity: Mapped[int]
    # Client-chosen key that makes a repeated create request return the same batch.
    create_key: Mapped[str] = mapped_column(String(64), unique=True)
    created_by: Mapped[int | None] = mapped_column(
        ForeignKey("admin_users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Order(Base):
    """An online purchase. While `pending` and not expired it reserves capacity (see `orders`).

    Tier name and price are copied for the same reason as on tickets. `reference` is both the
    id the payment provider knows and the unguessable handle of the buyer's status page.
    """

    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint(_in("status", ORDER_STATUSES), name="status_known"),
        CheckConstraint(f"quantity BETWEEN 1 AND {MAX_ORDER_QUANTITY}", name="quantity_range"),
        CheckConstraint("price_uah > 0", name="price_positive"),
        CheckConstraint("amount_uah = price_uah * quantity", name="amount_matches"),
        CheckConstraint("(status = 'refunded') = (refunded_at IS NOT NULL)", name="refund_time"),
        Index("ix_orders_email_status", "email", "status"),
        Index("ix_orders_event_id_tier_name_status", "event_id", "tier_name", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    reference: Mapped[str] = mapped_column(String(32), unique=True)
    # Client-chosen key that makes a repeated create request return the same order.
    request_key: Mapped[str | None] = mapped_column(String(64), unique=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="RESTRICT"))
    tier_name: Mapped[str] = mapped_column(String(80))
    price_uah: Mapped[int]
    quantity: Mapped[int]
    amount_uah: Mapped[int]
    email: Mapped[str] = mapped_column(String(254))
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default="pending")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set when the guest asked for the money back; the admin returns it and marks the order.
    refund_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The provider's last reported transaction status, kept for the admin to see.
    provider_status: Mapped[str | None] = mapped_column(String(32))

    event: Mapped[Event] = relationship()
