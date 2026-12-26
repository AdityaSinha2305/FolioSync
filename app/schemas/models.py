"""SQLAlchemy 2.0 ORM models mirroring FolioSync Schema v1.1.0 exactly."""
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.db.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    username = Column(String(64), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    settings = relationship("UserSettings", back_populates="user", uselist=False, cascade="all, delete-orphan")
    custom_asset_types = relationship("CustomAssetType", back_populates="user", cascade="all, delete-orphan")
    stocks = relationship("Stock", back_populates="user", cascade="all, delete-orphan")
    mutual_funds = relationship("MutualFund", back_populates="user", cascade="all, delete-orphan")
    other_assets = relationship("OtherAsset", back_populates="user", cascade="all, delete-orphan")
    goals = relationship("Goal", back_populates="user", cascade="all, delete-orphan")
    income_strategies = relationship("IncomeStrategy", back_populates="user", cascade="all, delete-orphan")
    insurances = relationship("Insurance", back_populates="user", cascade="all, delete-orphan")
    liabilities = relationship("Liability", back_populates="user", cascade="all, delete-orphan")
    tax_profile = relationship("TaxProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    yearly_data = relationship("YearlyData", back_populates="user", cascade="all, delete-orphan")
    monthly_manual = relationship("MonthlyManual", back_populates="user", cascade="all, delete-orphan")
    journal = relationship("JournalEntry", back_populates="user", cascade="all, delete-orphan")
    net_worth_history = relationship("NetWorthHistory", back_populates="user", cascade="all, delete-orphan")


class UserSettings(Base):
    __tablename__ = "user_settings"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    is_sample = Column(Boolean, default=False, nullable=False)
    compact_format = Column(Boolean, default=False, nullable=False)
    proj_years = Column(Integer, default=5, nullable=False)
    auto_extract_yearly = Column(Boolean, default=True, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="settings")


class CustomAssetType(Base):
    __tablename__ = "custom_asset_types"
    __table_args__ = (UniqueConstraint("user_id", "name", name="uq_user_asset_type"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name = Column(String(120), nullable=False)

    user = relationship("User", back_populates="custom_asset_types")


class Stock(Base):
    __tablename__ = "stocks"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    symbol = Column(String(32), nullable=False)
    name = Column(String(160), nullable=False)
    sector = Column(String(80), default="Other", nullable=False)
    qty = Column(Float, default=0.0, nullable=False)
    avg_price = Column(Float, default=0.0, nullable=False)
    current_price = Column(Float, default=0.0, nullable=False)
    target_weight = Column(Float, default=0.0, nullable=False)
    nominee = Column(String(120), default="", nullable=False)

    user = relationship("User", back_populates="stocks")


class MutualFund(Base):
    __tablename__ = "mutual_funds"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    amc = Column(String(120), default="", nullable=False)
    category = Column(String(64), default="Equity", nullable=False)
    invest_type = Column(String(32), default="SIP", nullable=False)  # SIP | Lump Sum | Both
    units = Column(Float, default=0.0, nullable=False)
    avg_nav = Column(Float, default=0.0, nullable=False)
    current_nav = Column(Float, default=0.0, nullable=False)
    sip = Column(Float, default=0.0, nullable=False)
    lumpsum = Column(Float, default=0.0, nullable=False)
    start_date = Column(String(16), default="", nullable=False)
    auto_estimate_sip = Column(Boolean, default=False, nullable=False)
    folio_no = Column(String(80), default="", nullable=False)
    nominee = Column(String(120), default="", nullable=False)
    scheme_code = Column(String(32), default="", nullable=False)

    user = relationship("User", back_populates="mutual_funds")


class OtherAsset(Base):
    __tablename__ = "other_assets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    institution = Column(String(160), default="", nullable=False)
    type = Column(String(80), default="FD", nullable=False)
    principal = Column(Float, default=0.0, nullable=False)
    current_value = Column(Float, default=0.0, nullable=False)
    rate = Column(Float, default=0.0, nullable=False)
    start_date = Column(String(16), default="", nullable=False)
    maturity_date = Column(String(16), default="", nullable=False)
    tag = Column(String(120), default="", nullable=False)
    folio_no = Column(String(80), default="", nullable=False)
    nominee = Column(String(120), default="", nullable=False)

    user = relationship("User", back_populates="other_assets")


class Goal(Base):
    __tablename__ = "goals"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    category = Column(String(80), default="General", nullable=False)
    target_amount = Column(Float, default=0.0, nullable=False)
    current_amount = Column(Float, default=0.0, nullable=False)
    linked_type = Column(String(80), default="MANUAL", nullable=False)
    monthly_contribution = Column(Float, default=0.0, nullable=False)
    target_year = Column(Integer, nullable=False)
    expected_return = Column(Float, default=8.0, nullable=False)

    user = relationship("User", back_populates="goals")


class IncomeStrategy(Base):
    __tablename__ = "income_strategies"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    name = Column(String(160), nullable=False)
    effective_from = Column(String(10), nullable=False)  # YYYY-MM
    monthly_income = Column(Float, default=0.0, nullable=False)
    expense_pct = Column(Float, default=0.0, nullable=False)
    save_pct = Column(Float, default=0.0, nullable=False)
    invest_pct = Column(Float, default=0.0, nullable=False)
    notes = Column(Text, default="", nullable=False)

    user = relationship("User", back_populates="income_strategies")


class Insurance(Base):
    __tablename__ = "insurances"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    type = Column(String(80), default="Health Insurance", nullable=False)
    policy_no = Column(String(100), default="", nullable=False)
    holder = Column(String(120), default="Self", nullable=False)
    member = Column(String(120), default="", nullable=False)
    purchase_date = Column(String(16), default="", nullable=False)
    monthly_premium = Column(Float, default=0.0, nullable=False)
    nominee = Column(String(120), default="", nullable=False)

    user = relationship("User", back_populates="insurances")


class Liability(Base):
    __tablename__ = "liabilities"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    lender = Column(String(160), default="", nullable=False)
    type = Column(String(80), default="Personal Loan", nullable=False)
    principal = Column(Float, default=0.0, nullable=False)
    outstanding = Column(Float, default=0.0, nullable=False)
    rate = Column(Float, default=0.0, nullable=False)
    emi = Column(Float, default=0.0, nullable=False)
    remaining_months = Column(Integer, default=0, nullable=False)
    tax_tag = Column(String(80), default="None", nullable=False)

    user = relationship("User", back_populates="liabilities")


class TaxProfile(Base):
    __tablename__ = "tax_profiles"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    salary = Column(Float, default=0.0, nullable=False)
    fd_interest = Column(Float, default=0.0, nullable=False)
    savings_interest = Column(Float, default=0.0, nullable=False)
    other_income = Column(Float, default=0.0, nullable=False)
    age_group = Column(String(16), default="under60", nullable=False)
    ded_80c = Column(Float, default=0.0, nullable=False)
    ded_nps = Column(Float, default=0.0, nullable=False)
    ded_80d = Column(Float, default=0.0, nullable=False)
    ded_80e = Column(Float, default=0.0, nullable=False)
    ded_24b = Column(Float, default=0.0, nullable=False)
    ded_hra = Column(Float, default=0.0, nullable=False)

    user = relationship("User", back_populates="tax_profile")


class YearlyData(Base):
    __tablename__ = "yearly_data"
    __table_args__ = (UniqueConstraint("user_id", "year", name="uq_user_year"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    year = Column(Integer, nullable=False)
    mf = Column(Float, default=0.0, nullable=False)
    stocks = Column(Float, default=0.0, nullable=False)
    sip = Column(Float, default=0.0, nullable=False)
    fd = Column(Float, default=0.0, nullable=False)
    emergency = Column(Float, default=0.0, nullable=False)
    retirement = Column(Float, default=0.0, nullable=False)
    other = Column(Float, default=0.0, nullable=False)

    user = relationship("User", back_populates="yearly_data")


class MonthlyManual(Base):
    __tablename__ = "monthly_manual"
    __table_args__ = (UniqueConstraint("user_id", "ym", name="uq_user_ym"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    ym = Column(String(7), nullable=False)  # YYYY-MM
    mf = Column(Float, default=0.0, nullable=False)
    stocks = Column(Float, default=0.0, nullable=False)
    sip = Column(Float, default=0.0, nullable=False)
    fd = Column(Float, default=0.0, nullable=False)
    emergency = Column(Float, default=0.0, nullable=False)
    retirement = Column(Float, default=0.0, nullable=False)
    other = Column(Float, default=0.0, nullable=False)

    user = relationship("User", back_populates="monthly_manual")


class JournalEntry(Base):
    __tablename__ = "journal_entries"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    client_id = Column(String(64), index=True, nullable=False)
    date = Column(String(16), nullable=False)
    action = Column(String(32), default="BUY", nullable=False)
    asset = Column(String(200), default="", nullable=False)
    qty = Column(Float, default=0.0, nullable=False)
    price = Column(Float, default=0.0, nullable=False)
    total = Column(Float, default=0.0, nullable=False)
    notes = Column(Text, default="", nullable=False)

    user = relationship("User", back_populates="journal")


class NetWorthHistory(Base):
    __tablename__ = "net_worth_history"
    __table_args__ = (UniqueConstraint("user_id", "ym", name="uq_user_nw_ym"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    ym = Column(String(7), nullable=False)  # YYYY-MM
    total_assets = Column(Float, default=0.0, nullable=False)
    total_liabilities = Column(Float, default=0.0, nullable=False)
    net_worth = Column(Float, default=0.0, nullable=False)
    updated_at = Column(String(40), default="", nullable=False)

    user = relationship("User", back_populates="net_worth_history")
