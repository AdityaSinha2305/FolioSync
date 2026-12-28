import re
"""FastAPI backend for FolioSync — cross-browser MySQL persistence with JWT auth."""
import os
from datetime import datetime, timezone
from pathlib import Path
from fastapi import Depends, FastAPI, HTTPException, status
from pydantic import BaseModel
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

import logging
import app.routers.crud as crud
import app.schemas.models as models
import app.schemas.schemas as schemas
from app.routers.auth import create_access_token, get_current_user, hash_password, verify_password
from app.db.database import Base, engine, get_db

# Automatically create tables if they don't exist yet (safe for local dev)
Base.metadata.create_all(bind=engine)


def _ensure_mutual_fund_scheme_code_column():
    """Safe idempotent migration for existing MySQL databases without scheme_code."""
    from sqlalchemy import inspect, text as sa_text
    try:
        cols = {c["name"] for c in inspect(engine).get_columns("mutual_funds")}
        if "scheme_code" not in cols:
            with engine.begin() as conn:
                conn.execute(sa_text("ALTER TABLE mutual_funds ADD COLUMN scheme_code VARCHAR(32) NOT NULL DEFAULT ''"))
    except Exception:
        pass


def _ensure_users_role_column():
    """Safe idempotent migration for existing databases without users.role."""
    from sqlalchemy import inspect, text as sa_text
    try:
        cols = {c["name"] for c in inspect(engine).get_columns("users")}
        if "role" not in cols:
            with engine.begin() as conn:
                conn.execute(sa_text("ALTER TABLE users ADD COLUMN role VARCHAR(32) NOT NULL DEFAULT 'user'"))
    except Exception:
        pass


_ensure_mutual_fund_scheme_code_column()
_ensure_users_role_column()

app = FastAPI(
    title="FolioSync API",
    version="1.1.0",
    description="Persistent MySQL/SQLAlchemy backend for the FolioSync wealth dashboard.",
)

DEV_MODE = os.getenv("DEV_MODE", "false").strip().lower() in {"1", "true", "yes"}
cors_raw = os.getenv("CORS_ORIGINS", "*").strip()
origins = ["*"] if cors_raw == "*" else [o.strip() for o in cors_raw.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False if origins == ["*"] else True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(crud.router)
logger = logging.getLogger("foliosync.main")

STATIC_DIR = Path(__file__).parent.parent / "static"
STATIC_INDEX = STATIC_DIR / "index.html"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.middleware("http")
async def disable_api_cache(request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/api/") or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response


@app.get("/", include_in_schema=False)
def serve_frontend():
    return FileResponse(STATIC_INDEX, headers={"Cache-Control": "no-store"})


@app.get("/api/health")
def health_check():
    return {"status": "ok", "schemaVersion": "1.1.0", "app": "FolioSync API", "mode": "direct-mysql", "devMode": DEV_MODE}


# ---------------------------------------------------------------------------
# Strict username & password edge-case validation
_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
_RESERVED_USERNAMES = {
    "admin", "root", "system", "support", "help", "api", "null", "undefined",
    "anonymous", "guest", "test", "owner", "superuser", "staff", "foliosync"
}
_COMMON_PASSWORDS = {
    "password", "password1", "password123", "12345678", "123456789", "1234567890",
    "qwerty123", "admin123", "letmein123", "welcome123", "abc12345", "iloveyou",
    "pass@123", "admin@123", "test@123", "user@123"
}

def _validate_username(raw: str) -> str:
    uname = (raw or "").strip().lower()
    if len(uname) < 3:
        raise HTTPException(status_code=400, detail="Username must be at least 3 characters.")
    if len(uname) > 32:
        raise HTTPException(status_code=400, detail="Username must be 32 characters or fewer.")
    if " " in uname:
        raise HTTPException(status_code=400, detail="Username cannot contain spaces.")
    if not _USERNAME_RE.match(uname):
        raise HTTPException(
            status_code=400,
            detail="Username must start with a letter or number and use only letters, numbers, '.', '_' or '-'.",
        )
    if uname in _RESERVED_USERNAMES:
        raise HTTPException(status_code=400, detail="This username is reserved. Please choose another.")
    return uname

def _validate_password(password: str, username: str = "") -> str:
    pw = password or ""
    if len(pw) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")
    if len(pw) > 128:
        raise HTTPException(status_code=400, detail="Password must be 128 characters or fewer.")
    if pw != pw.strip():
        raise HTTPException(status_code=400, detail="Password cannot start or end with spaces.")
    if len(set(pw)) < 3:
        raise HTTPException(status_code=400, detail="Password is too simple. Use a mix of different characters.")
    if not re.search(r"[A-Za-z]", pw) or not re.search(r"[0-9]", pw):
        raise HTTPException(status_code=400, detail="Password must include at least one letter and one number.")
    pw_low = pw.lower()
    if pw_low in _COMMON_PASSWORDS:
        raise HTTPException(status_code=400, detail="This password is too common. Please choose a stronger one.")
    if username and username.lower() in pw_low:
        raise HTTPException(status_code=400, detail="Password cannot contain your username.")
    return pw

# AUTH ROUTES
# ---------------------------------------------------------------------------
@app.post("/api/auth/register", response_model=schemas.TokenResponse, status_code=201)
def register(payload: schemas.AuthCredentials, db: Session = Depends(get_db)):
    uname = _validate_username(payload.username)
    _validate_password(payload.password, uname)
    exists = db.query(models.User).filter((models.User.username) == uname).first()
    if exists:
        raise HTTPException(status_code=409, detail="Username is already registered.")
    user = models.User(username=uname, password_hash=hash_password(payload.password))
    db.add(user)
    db.flush()
    db.add(models.UserSettings(user_id=user.id))
    db.add(models.TaxProfile(user_id=user.id))
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.username)
    return schemas.TokenResponse(access_token=token, username=user.username)


@app.post("/api/auth/login", response_model=schemas.TokenResponse)
def login(payload: schemas.AuthCredentials, db: Session = Depends(get_db)):
    uname = (payload.username or "").strip().lower()
    if not uname or not payload.password:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")
    user = db.query(models.User).filter((models.User.username) == uname).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )
    token = create_access_token(user.id, user.username)
    return schemas.TokenResponse(access_token=token, username=user.username)


def _get_user_role_from_db(db: Session, user_id: int) -> str:
    """Always read users.role straight from SQL so it works even if models.User lacks the column."""
    from sqlalchemy import text as sa_text
    try:
        row = db.execute(sa_text("SELECT role FROM users WHERE id = :uid"), {"uid": user_id}).fetchone()
        if row and row[0]:
            return str(row[0]).strip().lower()
    except Exception:
        pass
    return "user"


@app.get("/api/auth/me")
def me(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"id": user.id, "username": user.username, "role": _get_user_role_from_db(db, user.id)}


@app.post("/api/auth/change-password", response_model=schemas.TokenResponse)
def change_password(
    payload: schemas.PasswordChangeRequest,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )
    _validate_password(payload.new_password, user.username)
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.username)
    return schemas.TokenResponse(access_token=token, username=user.username)


# ---------------------------------------------------------------------------
class UsernameChangeRequest(BaseModel):
    new_username: str


@app.post("/api/auth/change-username", response_model=schemas.TokenResponse)
def change_username(
    payload: UsernameChangeRequest,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update the authenticated user's username in the database and issue a fresh JWT."""
    new_uname = _validate_username(payload.new_username)
    if new_uname == (user.username or "").strip().lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New username is the same as your current username.",
        )
    exists = db.query(models.User).filter(models.User.username == new_uname).first()
    if exists:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username is already taken. Please choose another.",
        )
    user.username = new_uname
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.username)
    return schemas.TokenResponse(access_token=token, username=user.username)


@app.delete("/api/auth/account")
def delete_account(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Permanently delete the authenticated user's account and all associated portfolio data."""
    uid = user.id
    try:
        for tbl in (
            models.CustomAssetType,
            models.Stock,
            models.MutualFund,
            models.OtherAsset,
            models.Goal,
            models.IncomeStrategy,
            models.Insurance,
            models.Liability,
            models.YearlyData,
            models.MonthlyManual,
            models.JournalEntry,
            models.NetWorthHistory,
            models.UserSettings,
            models.TaxProfile,
        ):
            db.query(tbl).filter_by(user_id=uid).delete(synchronize_session=False)

        db.query(models.User).filter_by(id=uid).delete(synchronize_session=False)
        db.commit()
        return {"status": "deleted", "message": "Account and all associated data permanently deleted."}
    except Exception:
        db.rollback()
        logger.exception("Account deletion failed for user_id=%s", uid)
        raise HTTPException(status_code=500, detail="Failed to delete account. Please try again.")


# ---------------------------------------------------------------------------
# FULL PORTFOLIO SYNC (GET / PUT matching FolioSync JSON Envelope v1.1.0)
# ---------------------------------------------------------------------------
@app.get("/api/portfolio", response_model=schemas.DbEnvelopeDTO)
def get_portfolio(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    uid = user.id
    s = db.query(models.UserSettings).filter_by(user_id=uid).first()
    tp = db.query(models.TaxProfile).filter_by(user_id=uid).first()

    settings = schemas.SettingsDTO(
        isSample=s.is_sample if s else False,
        compactFormat=s.compact_format if s else False,
        projYears=s.proj_years if s else 5,
        autoExtractYearly=s.auto_extract_yearly if s else True,
    )

    monthly_map = {}
    for m in db.query(models.MonthlyManual).filter_by(user_id=uid).all():
        monthly_map[m.ym] = schemas.BucketDTO(
            mf=m.mf, stocks=m.stocks, sip=m.sip, fd=m.fd,
            emergency=m.emergency, retirement=m.retirement, other=m.other,
        )

    collections = schemas.CollectionsDTO(
        customAssetTypes=[c.name for c in db.query(models.CustomAssetType).filter_by(user_id=uid).all()],
        stocks=[
            schemas.StockDTO(
                id=x.client_id, symbol=x.symbol, name=x.name, sector=x.sector,
                qty=x.qty, avgPrice=x.avg_price, currentPrice=x.current_price,
                targetWeight=x.target_weight, nominee=x.nominee,
            )
            for x in db.query(models.Stock).filter_by(user_id=uid).all()
        ],
        mutualFunds=[
            schemas.MutualFundDTO(
                id=x.client_id, name=x.name, amc=x.amc, category=x.category,
                investType=x.invest_type, units=x.units, avgNav=x.avg_nav,
                currentNav=x.current_nav, sip=x.sip, lumpsum=x.lumpsum,
                startDate=x.start_date, autoEstimateSip=x.auto_estimate_sip,
                folioNo=x.folio_no, nominee=x.nominee,
            )
            for x in db.query(models.MutualFund).filter_by(user_id=uid).all()
        ],
        otherAssets=[
            schemas.OtherAssetDTO(
                id=x.client_id, name=x.name, institution=x.institution, type=x.type,
                principal=x.principal, currentValue=x.current_value, rate=x.rate,
                startDate=x.start_date, maturityDate=x.maturity_date, tag=x.tag,
                folioNo=x.folio_no, nominee=x.nominee,
            )
            for x in db.query(models.OtherAsset).filter_by(user_id=uid).all()
        ],
        goals=[
            schemas.GoalDTO(
                id=x.client_id, name=x.name, category=x.category,
                targetAmount=x.target_amount, currentAmount=x.current_amount,
                linkedType=x.linked_type, monthlyContribution=x.monthly_contribution,
                targetYear=x.target_year, expectedReturn=x.expected_return,
            )
            for x in db.query(models.Goal).filter_by(user_id=uid).all()
        ],
        incomeStrategies=[
            schemas.IncomeStrategyDTO(
                id=x.client_id, name=x.name, effectiveFrom=x.effective_from,
                monthlyIncome=x.monthly_income, expensePct=x.expense_pct,
                savePct=x.save_pct, investPct=x.invest_pct, notes=x.notes,
            )
            for x in db.query(models.IncomeStrategy).filter_by(user_id=uid).all()
        ],
        insurances=[
            schemas.InsuranceDTO(
                id=x.client_id, name=x.name, type=x.type, policyNo=x.policy_no,
                holder=x.holder, member=x.member, purchaseDate=x.purchase_date,
                monthlyPremium=x.monthly_premium, nominee=x.nominee,
            )
            for x in db.query(models.Insurance).filter_by(user_id=uid).all()
        ],
        liabilities=[
            schemas.LiabilityDTO(
                id=x.client_id, name=x.name, lender=x.lender, type=x.type,
                principal=x.principal, outstanding=x.outstanding, rate=x.rate,
                emi=x.emi, remainingMonths=x.remaining_months, taxTag=x.tax_tag,
            )
            for x in db.query(models.Liability).filter_by(user_id=uid).all()
        ],
        taxProfile=schemas.TaxProfileDTO(
            salary=tp.salary if tp else 0,
            fdInterest=tp.fd_interest if tp else 0,
            savingsInterest=tp.savings_interest if tp else 0,
            otherIncome=tp.other_income if tp else 0,
            ageGroup=tp.age_group if tp else "under60",
            ded80C=tp.ded_80c if tp else 0,
            dedNps=tp.ded_nps if tp else 0,
            ded80D=tp.ded_80d if tp else 0,
            ded80E=tp.ded_80e if tp else 0,
            ded24b=tp.ded_24b if tp else 0,
            dedHra=tp.ded_hra if tp else 0,
        ),
        yearlyData=[
            schemas.YearlyDataDTO(
                year=x.year, mf=x.mf, stocks=x.stocks, sip=x.sip, fd=x.fd,
                emergency=x.emergency, retirement=x.retirement, other=x.other,
            )
            for x in db.query(models.YearlyData).filter_by(user_id=uid).order_by(models.YearlyData.year).all()
        ],
        monthlyManual=monthly_map,
        journal=[
            schemas.JournalDTO(
                id=x.client_id, date=x.date, action=x.action, asset=x.asset,
                qty=x.qty, price=x.price, total=x.total, notes=x.notes,
            )
            for x in db.query(models.JournalEntry).filter_by(user_id=uid).all()
        ],
        netWorthHistory=[
            schemas.NetWorthHistoryDTO(
                ym=x.ym, totalAssets=x.total_assets, totalLiabilities=x.total_liabilities,
                netWorth=x.net_worth, updatedAt=x.updated_at,
            )
            for x in db.query(models.NetWorthHistory).filter_by(user_id=uid).order_by(models.NetWorthHistory.ym).all()
        ],
    )

    return schemas.DbEnvelopeDTO(
        app="FolioSync",
        schemaVersion="1.1.0",
        updatedAt=s.updated_at.isoformat() if s and s.updated_at else datetime.now(timezone.utc).isoformat(),
        settings=settings,
        collections=collections,
    )


@app.put("/api/portfolio")
def save_portfolio(
    envelope: schemas.DbEnvelopeDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Atomic transactional upsert of the authenticated user's full portfolio."""
    uid = user.id
    col = envelope.collections

    try:
        # Clear user's child tables cleanly inside one transaction
        for tbl in (
            models.CustomAssetType,
            models.Stock,
            models.MutualFund,
            models.OtherAsset,
            models.Goal,
            models.IncomeStrategy,
            models.Insurance,
            models.Liability,
            models.YearlyData,
            models.MonthlyManual,
            models.JournalEntry,
            models.NetWorthHistory,
        ):
            db.query(tbl).filter_by(user_id=uid).delete(synchronize_session=False)

        # Upsert settings
        s = db.query(models.UserSettings).filter_by(user_id=uid).first()
        if not s:
            s = models.UserSettings(user_id=uid)
            db.add(s)
        s.is_sample = envelope.settings.isSample
        s.compact_format = envelope.settings.compactFormat
        s.proj_years = envelope.settings.projYears
        s.auto_extract_yearly = envelope.settings.autoExtractYearly
        s.updated_at = datetime.now(timezone.utc)

        # Upsert tax profile
        tp = db.query(models.TaxProfile).filter_by(user_id=uid).first()
        if not tp:
            tp = models.TaxProfile(user_id=uid)
            db.add(tp)
        t = col.taxProfile
        tp.salary = t.salary
        tp.fd_interest = t.fdInterest
        tp.savings_interest = t.savingsInterest
        tp.other_income = t.otherIncome
        tp.age_group = t.ageGroup
        tp.ded_80c = t.ded80C
        tp.ded_nps = t.dedNps
        tp.ded_80d = t.ded80D
        tp.ded_80e = t.ded80E
        tp.ded_24b = t.ded24b
        tp.ded_hra = t.dedHra

        # Re-insert collections
        seen_types = set()
        for name in col.customAssetTypes:
            if name and name not in seen_types:
                seen_types.add(name)
                db.add(models.CustomAssetType(user_id=uid, name=name))

        for x in col.stocks:
            db.add(models.Stock(
                user_id=uid, client_id=x.id, symbol=x.symbol, name=x.name, sector=x.sector,
                qty=x.qty, avg_price=x.avgPrice, current_price=x.currentPrice,
                target_weight=x.targetWeight, nominee=x.nominee,
            ))

        for x in col.mutualFunds:
            db.add(models.MutualFund(
                user_id=uid, client_id=x.id, name=x.name, amc=x.amc, category=x.category,
                invest_type=x.investType, units=x.units, avg_nav=x.avgNav,
                current_nav=x.currentNav, sip=x.sip, lumpsum=x.lumpsum,
                start_date=x.startDate, auto_estimate_sip=x.autoEstimateSip,
                folio_no=x.folioNo, nominee=x.nominee,
            ))

        for x in col.otherAssets:
            db.add(models.OtherAsset(
                user_id=uid, client_id=x.id, name=x.name, institution=x.institution, type=x.type,
                principal=x.principal, current_value=x.currentValue, rate=x.rate,
                start_date=x.startDate, maturity_date=x.maturityDate, tag=x.tag,
                folio_no=x.folioNo, nominee=x.nominee,
            ))

        for x in col.goals:
            db.add(models.Goal(
                user_id=uid, client_id=x.id, name=x.name, category=x.category,
                target_amount=x.targetAmount, current_amount=x.currentAmount,
                linked_type=x.linkedType, monthly_contribution=x.monthlyContribution,
                target_year=x.targetYear, expected_return=x.expectedReturn,
            ))

        for x in col.incomeStrategies:
            db.add(models.IncomeStrategy(
                user_id=uid, client_id=x.id, name=x.name, effective_from=x.effectiveFrom,
                monthly_income=x.monthlyIncome, expense_pct=x.expensePct,
                save_pct=x.savePct, invest_pct=x.investPct, notes=x.notes,
            ))

        for x in col.insurances:
            db.add(models.Insurance(
                user_id=uid, client_id=x.id, name=x.name, type=x.type, policy_no=x.policyNo,
                holder=x.holder, member=x.member, purchase_date=x.purchaseDate,
                monthly_premium=x.monthlyPremium, nominee=x.nominee,
            ))

        for x in col.liabilities:
            db.add(models.Liability(
                user_id=uid, client_id=x.id, name=x.name, lender=x.lender, type=x.type,
                principal=x.principal, outstanding=x.outstanding, rate=x.rate,
                emi=x.emi, remaining_months=x.remainingMonths, tax_tag=x.taxTag,
            ))

        for x in col.yearlyData:
            db.add(models.YearlyData(
                user_id=uid, year=x.year, mf=x.mf, stocks=x.stocks, sip=x.sip, fd=x.fd,
                emergency=x.emergency, retirement=x.retirement, other=x.other,
            ))

        for ym, b in col.monthlyManual.items():
            db.add(models.MonthlyManual(
                user_id=uid, ym=ym, mf=b.mf, stocks=b.stocks, sip=b.sip, fd=b.fd,
                emergency=b.emergency, retirement=b.retirement, other=b.other,
            ))

        for x in col.journal:
            db.add(models.JournalEntry(
                user_id=uid, client_id=x.id, date=x.date, action=x.action, asset=x.asset,
                qty=x.qty, price=x.price, total=x.total, notes=x.notes,
            ))

        for x in col.netWorthHistory:
            db.add(models.NetWorthHistory(
                user_id=uid, ym=x.ym, total_assets=x.totalAssets,
                total_liabilities=x.totalLiabilities, net_worth=x.netWorth, updated_at=x.updatedAt,
            ))

        db.commit()
        return {"status": "synced", "updatedAt": s.updated_at.isoformat()}
    except Exception:
        db.rollback()
        logger.exception("Bulk portfolio import failed")
        raise HTTPException(status_code=500, detail="Failed to save portfolio.")


# ---------------------------------------------------------------------------
# AUTHENTICATED SQL BACKUP DOWNLOAD (Per-user MySQL dump, zero CLI needed)
# ---------------------------------------------------------------------------
def _sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    escaped = (
        str(v)
        .replace("\\", "\\\\")
        .replace("'", "\\'")
        .replace("\r", "\\r")
        .replace("\n", "\\n")
    )
    return f"'{escaped}'"


@app.get("/api/backup/sql", tags=["Backup"])
def download_sql_backup(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generates a downloadable SQL backup of the authenticated user's portfolio rows."""
    if not DEV_MODE:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    from fastapi.responses import Response

    uid = user.id
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    lines = [
        f"-- FolioSync MySQL Backup ({today})",
        f"-- Account: {user.username}",
        "-- Note: Replace @TARGET_USER_ID with your destination users.id before restoring on a new account.",
        f"SET @TARGET_USER_ID = {uid};",
        "SET FOREIGN_KEY_CHECKS = 0;",
        "",
    ]

    def dump_table(table_name, rows, cols, getters):
        if not rows:
            return
        lines.append(f"-- {table_name} ({len(rows)} rows)")
        col_list = ", ".join(cols)
        for r in rows:
            vals = ", ".join(
                "@TARGET_USER_ID" if g == "__UID__" else _sql_val(g(r))
                for g in getters
            )
            lines.append(f"INSERT INTO {table_name} ({col_list}) VALUES ({vals});")
        lines.append("")

    dump_table(
        "custom_asset_types",
        db.query(models.CustomAssetType).filter_by(user_id=uid).all(),
        ["user_id", "name"],
        ["__UID__", lambda x: x.name],
    )
    dump_table(
        "stocks",
        db.query(models.Stock).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "symbol", "name", "sector", "qty", "avg_price", "current_price", "target_weight", "nominee"],
        ["__UID__", lambda x: x.client_id, lambda x: x.symbol, lambda x: x.name, lambda x: x.sector,
         lambda x: x.qty, lambda x: x.avg_price, lambda x: x.current_price, lambda x: x.target_weight, lambda x: x.nominee],
    )
    dump_table(
        "mutual_funds",
        db.query(models.MutualFund).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "name", "amc", "category", "invest_type", "units", "avg_nav", "current_nav", "sip", "lumpsum", "start_date", "auto_estimate_sip", "folio_no", "nominee"],
        ["__UID__", lambda x: x.client_id, lambda x: x.name, lambda x: x.amc, lambda x: x.category,
         lambda x: x.invest_type, lambda x: x.units, lambda x: x.avg_nav, lambda x: x.current_nav,
         lambda x: x.sip, lambda x: x.lumpsum, lambda x: x.start_date, lambda x: x.auto_estimate_sip,
         lambda x: x.folio_no, lambda x: x.nominee],
    )
    dump_table(
        "other_assets",
        db.query(models.OtherAsset).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "name", "institution", "type", "principal", "current_value", "rate", "start_date", "maturity_date", "tag", "folio_no", "nominee"],
        ["__UID__", lambda x: x.client_id, lambda x: x.name, lambda x: x.institution, lambda x: x.type,
         lambda x: x.principal, lambda x: x.current_value, lambda x: x.rate, lambda x: x.start_date,
         lambda x: x.maturity_date, lambda x: x.tag, lambda x: x.folio_no, lambda x: x.nominee],
    )
    dump_table(
        "goals",
        db.query(models.Goal).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "name", "category", "target_amount", "current_amount", "linked_type", "monthly_contribution", "target_year", "expected_return"],
        ["__UID__", lambda x: x.client_id, lambda x: x.name, lambda x: x.category, lambda x: x.target_amount,
         lambda x: x.current_amount, lambda x: x.linked_type, lambda x: x.monthly_contribution,
         lambda x: x.target_year, lambda x: x.expected_return],
    )
    dump_table(
        "income_strategies",
        db.query(models.IncomeStrategy).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "name", "effective_from", "monthly_income", "expense_pct", "save_pct", "invest_pct", "notes"],
        ["__UID__", lambda x: x.client_id, lambda x: x.name, lambda x: x.effective_from, lambda x: x.monthly_income,
         lambda x: x.expense_pct, lambda x: x.save_pct, lambda x: x.invest_pct, lambda x: x.notes],
    )
    dump_table(
        "insurances",
        db.query(models.Insurance).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "name", "type", "policy_no", "holder", "member", "purchase_date", "monthly_premium", "nominee"],
        ["__UID__", lambda x: x.client_id, lambda x: x.name, lambda x: x.type, lambda x: x.policy_no,
         lambda x: x.holder, lambda x: x.member, lambda x: x.purchase_date, lambda x: x.monthly_premium, lambda x: x.nominee],
    )
    dump_table(
        "liabilities",
        db.query(models.Liability).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "name", "lender", "type", "principal", "outstanding", "rate", "emi", "remaining_months", "tax_tag"],
        ["__UID__", lambda x: x.client_id, lambda x: x.name, lambda x: x.lender, lambda x: x.type,
         lambda x: x.principal, lambda x: x.outstanding, lambda x: x.rate, lambda x: x.emi,
         lambda x: x.remaining_months, lambda x: x.tax_tag],
    )
    dump_table(
        "yearly_data",
        db.query(models.YearlyData).filter_by(user_id=uid).order_by(models.YearlyData.year).all(),
        ["user_id", "year", "mf", "stocks", "sip", "fd", "emergency", "retirement", "other"],
        ["__UID__", lambda x: x.year, lambda x: x.mf, lambda x: x.stocks, lambda x: x.sip,
         lambda x: x.fd, lambda x: x.emergency, lambda x: x.retirement, lambda x: x.other],
    )
    dump_table(
        "monthly_manual",
        db.query(models.MonthlyManual).filter_by(user_id=uid).all(),
        ["user_id", "ym", "mf", "stocks", "sip", "fd", "emergency", "retirement", "other"],
        ["__UID__", lambda x: x.ym, lambda x: x.mf, lambda x: x.stocks, lambda x: x.sip,
         lambda x: x.fd, lambda x: x.emergency, lambda x: x.retirement, lambda x: x.other],
    )
    dump_table(
        "journal_entries",
        db.query(models.JournalEntry).filter_by(user_id=uid).all(),
        ["user_id", "client_id", "date", "action", "asset", "qty", "price", "total", "notes"],
        ["__UID__", lambda x: x.client_id, lambda x: x.date, lambda x: x.action, lambda x: x.asset,
         lambda x: x.qty, lambda x: x.price, lambda x: x.total, lambda x: x.notes],
    )
    dump_table(
        "net_worth_history",
        db.query(models.NetWorthHistory).filter_by(user_id=uid).order_by(models.NetWorthHistory.ym).all(),
        ["user_id", "ym", "total_assets", "total_liabilities", "net_worth", "updated_at"],
        ["__UID__", lambda x: x.ym, lambda x: x.total_assets, lambda x: x.total_liabilities,
         lambda x: x.net_worth, lambda x: x.updated_at],
    )
    lines.append("SET FOREIGN_KEY_CHECKS = 1;")
    sql_bytes = "\n".join(lines).encode("utf-8")
    return Response(
        content=sql_bytes,
        media_type="application/sql; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="foliosync_sql_backup_{today}.sql"',
            "Cache-Control": "no-store",
        },
    )


# =========================================================================
# LIVE MARKET PRICES (AMFI NAV + YAHOO FINANCE NSE/BSE) — ZERO NEW DEPS
# =========================================================================
_PRICE_CACHE = {}
_PRICE_CACHE_TTL_SEC = 900  # 15 minutes


def _http_get_json(url: str, timeout: int = 8):
    import json as _json
    import urllib.request as _urlreq

    req = _urlreq.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; FolioSync/1.0)",
            "Accept": "application/json",
        },
    )
    with _urlreq.urlopen(req, timeout=timeout) as resp:
        return _json.loads(resp.read().decode("utf-8", errors="replace"))


def _cache_get(key: str):
    import time as _time
    hit = _PRICE_CACHE.get(key)
    if hit and (_time.time() - hit[1]) < _PRICE_CACHE_TTL_SEC:
        return hit[0]
    return None


def _cache_set(key: str, val):
    import time as _time
    _PRICE_CACHE[key] = (val, _time.time())


def _fetch_stock_price_inr(symbol: str):
    """Returns (price_float, used_ticker, was_cached) using Yahoo Finance chart API (.NS then .BO)."""
    import urllib.parse as _urlparse

    sym = (symbol or "").strip().upper()
    if not sym:
        return None, "", False
    # Allow explicit suffix if user already typed RELIANCE.NS / .BO
    candidates = [sym] if (sym.endswith(".NS") or sym.endswith(".BO")) else [f"{sym}.NS", f"{sym}.BO"]
    for ticker in candidates:
        ckey = f"stk:{ticker}"
        cached = _cache_get(ckey)
        if cached is not None:
            return cached, ticker, True
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{_urlparse.quote(ticker)}?interval=1d&range=1d"
        try:
            data = _http_get_json(url, timeout=6)
            meta = ((data.get("chart") or {}).get("result") or [{}])[0].get("meta") or {}
            px = meta.get("regularMarketPrice") or meta.get("chartPreviousClose")
            if px is not None and float(px) > 0:
                val = round(float(px), 2)
                _cache_set(ckey, val)
                return val, ticker, False
        except Exception:
            continue
    return None, "", False


def _search_amfi_schemes(query: str, limit: int = 12):
    import urllib.parse as _urlparse

    q = (query or "").strip()
    if len(q) < 2:
        return []
    ckey = f"amfi_search:{q.lower()}"
    cached = _cache_get(ckey)
    if cached is not None:
        return cached[:limit]
    url = f"https://api.mfapi.in/mf/search?q={_urlparse.quote(q)}"
    data = _http_get_json(url, timeout=8)
    out = []
    if isinstance(data, list):
        for row in data[:25]:
            code = str(row.get("schemeCode") or "").strip()
            name = str(row.get("schemeName") or "").strip()
            if code and name:
                out.append({"schemeCode": code, "schemeName": name})
    _cache_set(ckey, out)
    return out[:limit]


def _fetch_amfi_nav(scheme_code: str):
    """Returns (nav_float, scheme_name, nav_date, was_cached)."""
    code = "".join(ch for ch in str(scheme_code or "") if ch.isdigit())
    if not code:
        return None, "", "", False
    ckey = f"mf:{code}"
    cached = _cache_get(ckey)
    if cached is not None:
        return cached[0], cached[1], cached[2], True
    url = f"https://api.mfapi.in/mf/{code}"
    data = _http_get_json(url, timeout=8)
    rows = data.get("data") or []
    meta = data.get("meta") or {}
    if rows and rows[0].get("nav"):
        nav = round(float(rows[0]["nav"]), 4)
        if nav > 0:
            sname = str(meta.get("scheme_name") or "").strip()
            ndate = str(rows[0].get("date") or "").strip()
            _cache_set(ckey, (nav, sname, ndate))
            return nav, sname, ndate, False
    return None, "", "", False


@app.get("/api/market/mf-search", tags=["Market"])
def market_mf_search(q: str, db: Session = Depends(get_db), _user: models.User = Depends(get_current_user)):
    term = (q or "").strip()
    if len(term) < 2:
        return {"results": []}
    like_pat = f"%{term}%"
    db_rows = (
        db.query(MarketCatalogItem)
        .filter(
            MarketCatalogItem.kind == "mf",
            (MarketCatalogItem.name.ilike(like_pat)) | (MarketCatalogItem.code.ilike(like_pat)),
        )
        .limit(15)
        .all()
    )
    if db_rows:
        return {
            "results": [
                {
                    "schemeCode": r.code,
                    "schemeName": r.name,
                    "nav": r.last_price,
                    "date": r.price_date,
                    "meta": r.meta,
                }
                for r in db_rows
            ]
        }
    try:
        return {"results": _search_amfi_schemes(term, limit=12)}
    except Exception:
        raise HTTPException(status_code=502, detail="Could not reach AMFI search service (api.mfapi.in).")


@app.get("/api/market/mf-nav/{scheme_code}", tags=["Market"])
def market_mf_nav(scheme_code: str, _user: models.User = Depends(get_current_user)):
    try:
        nav, sname, ndate, cached = _fetch_amfi_nav(scheme_code)
    except Exception:
        raise HTTPException(status_code=502, detail="Could not reach AMFI NAV service (api.mfapi.in).")
    if nav is None:
        raise HTTPException(status_code=404, detail="NAV not found for this scheme code.")
    return {"schemeCode": scheme_code, "schemeName": sname, "nav": nav, "date": ndate, "cached": cached}


@app.post("/api/market/refresh-prices", tags=["Market"])
def market_refresh_prices(
    dry_run: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    from datetime import datetime as _dt

    uid = current_user.id
    updated_stocks = 0
    skipped_stocks = []
    updated_mfs = 0
    skipped_mfs = []
    cached_hits = 0

    stock_rows = db.query(models.Stock).filter_by(user_id=uid).all()
    stock_updates = []
    for st in stock_rows:
        px, ticker, was_cached = _fetch_stock_price_inr(st.symbol)
        if was_cached:
            cached_hits += 1
        if px is not None and px > 0:
            old_px = float(st.current_price or 0)
            if not dry_run:
                st.current_price = px
            updated_stocks += 1
            stock_updates.append({"id": st.client_id, "symbol": st.symbol, "oldPrice": old_px, "currentPrice": px, "ticker": ticker})
        else:
            skipped_stocks.append(st.symbol)

    mf_rows = db.query(models.MutualFund).filter_by(user_id=uid).all()
    mf_updates = []
    for mf in mf_rows:
        code = (mf.scheme_code or "").strip()
        if not code:
            try:
                matches = _search_amfi_schemes(mf.name, limit=5)
                if len(matches) == 1:
                    code = matches[0]["schemeCode"]
                elif matches:
                    # Pick exact case-insensitive match or highest token overlap with Direct/Growth preference
                    target_words = set(mf.name.lower().split())
                    def _score(item):
                        nm = item["schemeName"].lower()
                        words = set(nm.split())
                        overlap = len(target_words & words)
                        bonus = 2 if ("direct" in nm and "direct" in mf.name.lower()) else 0
                        return overlap + bonus
                    best = max(matches, key=_score)
                    if _score(best) >= 2:
                        code = best["schemeCode"]
            except Exception:
                code = ""
        if not code:
            skipped_mfs.append(mf.name)
            continue
        try:
            nav, _sname, ndate, was_cached = _fetch_amfi_nav(code)
            if was_cached:
                cached_hits += 1
        except Exception:
            nav, ndate = None, ""
        if nav is not None and nav > 0:
            old_nav = float(mf.current_nav or 0)
            if not dry_run:
                mf.current_nav = nav
                if not mf.scheme_code:
                    mf.scheme_code = code
            updated_mfs += 1
            mf_updates.append({"id": mf.client_id, "name": mf.name, "oldNav": old_nav, "currentNav": nav, "schemeCode": code, "date": ndate})
        else:
            skipped_mfs.append(mf.name)

    if not dry_run:
        db.commit()
    return {
        "dryRun": dry_run,
        "updatedStocks": updated_stocks,
        "updatedFunds": updated_mfs,
        "skippedStocks": skipped_stocks,
        "skippedFunds": skipped_mfs,
        "cachedHits": cached_hits,
        "stocks": stock_updates,
        "mutualFunds": mf_updates,
        "refreshedAt": _dt.utcnow().isoformat() + "Z",
    }


# =========================================================================
# MARKET CATALOG CACHE (STOCKS + AMFI MUTUAL FUNDS IN MYSQL)
# =========================================================================
from sqlalchemy import Column as _Col, Integer as _Int, String as _Str, Float as _Float, DateTime as _DtCol

class MarketCatalogItem(Base):
    __tablename__ = "market_catalog"
    id = _Col(_Int, primary_key=True, autoincrement=True)
    kind = _Col(_Str(16), nullable=False, index=True)          # "stock" | "mf"
    code = _Col(_Str(64), nullable=False, index=True)          # NSE/BSE symbol or AMFI schemeCode
    name = _Col(_Str(255), nullable=False, index=True)         # Company / Scheme name
    meta = _Col(_Str(128), nullable=False, default="")         # Sector / AMC / Category
    last_price = _Col(_Float, nullable=False, default=0.0)     # Latest LTP or NAV
    price_date = _Col(_Str(32), nullable=False, default="")
    updated_at = _Col(_DtCol, default=lambda: datetime.now(timezone.utc))

Base.metadata.create_all(bind=engine)

def _sync_amfi_catalog_to_db(db: Session) -> int:
    """Downloads AMFI NAVAll.txt (~14k schemes + latest NAVs) and upserts into market_catalog."""
    import urllib.request as _urlreq
    url = "https://www.amfiindia.com/spages/NAVAll.txt"
    req = _urlreq.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; FolioSync/1.0)"})
    with _urlreq.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8", errors="replace")

    db.query(MarketCatalogItem).filter_by(kind="mf").delete(synchronize_session=False)
    cur_amc = ""
    cur_cat = ""
    batch = []
    now_dt = datetime.now(timezone.utc)
    for line in raw.splitlines():
        s = line.strip()
        if not s:
            continue
        if ";" not in s:
            if s.startswith("Open Ended") or s.startswith("Close Ended") or s.startswith("Interval"):
                cur_cat = s[:120]
            else:
                cur_amc = s[:120]
            continue
        parts = [p.strip() for p in s.split(";")]
        if len(parts) < 6 or not parts[0].isdigit():
            continue
        code = parts[0]
        # Support both the new 8-column AMFI NAVAll.txt format (Aug 2026+):
        #   Scheme Code;ISIN Div Payout/Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date
        # and the legacy 6-column format:
        #   Scheme Code;ISIN Div Payout/Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date
        if len(parts) >= 8:
            base_name = parts[3]
            plan = parts[4]
            option = parts[5]
            scheme_name = " - ".join([x for x in (base_name, plan, option) if x and x != "-"])[:250]
            nav_str = parts[6]
            nav_date = parts[7][:30]
        else:
            scheme_name = parts[3][:250]
            nav_str = parts[4]
            nav_date = parts[5][:30]
        try:
            nav_val = float(nav_str)
        except Exception:
            nav_val = 0.0
        if not scheme_name or nav_val <= 0:
            continue
        meta_lbl = f"{cur_amc} | {cur_cat}".strip(" |")[:125]
        batch.append(MarketCatalogItem(
            kind="mf",
            code=code,
            name=scheme_name,
            meta=meta_lbl,
            last_price=round(nav_val, 4),
            price_date=nav_date,
            updated_at=now_dt,
        ))
        if len(batch) >= 1500:
            db.bulk_save_objects(batch)
            batch.clear()
    if batch:
        db.bulk_save_objects(batch)
    db.commit()
    return db.query(MarketCatalogItem).filter_by(kind="mf").count()

def _search_yahoo_stocks(query: str, limit: int = 12):
    import urllib.parse as _urlparse
    q = (query or "").strip()
    if len(q) < 2:
        return []
    ckey = f"y_stk_search:{q.lower()}"
    cached = _cache_get(ckey)
    if cached is not None:
        return cached[:limit]
    url = f"https://query1.finance.yahoo.com/v1/finance/search?q={_urlparse.quote(q)}&quotesCount=15&newsCount=0"
    data = _http_get_json(url, timeout=6)
    out = []
    for item in (data.get("quotes") or []):
        sym = str(item.get("symbol") or "").upper()
        exch = str(item.get("exchange") or "").upper()
        if sym.endswith(".NS") or sym.endswith(".BO") or exch in {"NSI", "BOM", "NSE", "BSE"}:
            clean_sym = sym.replace(".NS", "").replace(".BO", "")
            name = str(item.get("shortname") or item.get("longname") or clean_sym).strip()
            sector = str(item.get("sector") or "Equity").strip()
            out.append({"symbol": clean_sym, "ticker": sym, "name": name, "sector": sector})
    _cache_set(ckey, out)
    return out[:limit]

@app.post("/api/market/catalog/sync", tags=["Market"])
def market_catalog_sync(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    role = _get_user_role_from_db(db, current_user.id)
    if role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin role required to sync AMFI DB.")
    try:
        mf_count = _sync_amfi_catalog_to_db(db)
        return {"status": "synced", "mutualFunds": mf_count}
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=502, detail=f"AMFI catalog sync failed: {exc}")

@app.get("/api/market/stock-search", tags=["Market"])
def market_stock_search(
    q: str,
    db: Session = Depends(get_db),
    _user: models.User = Depends(get_current_user),
):
    term = (q or "").strip()
    if len(term) < 2:
        return {"results": []}
    like_pat = f"%{term}%"
    rows = (
        db.query(MarketCatalogItem)
        .filter(
            MarketCatalogItem.kind == "stock",
            (MarketCatalogItem.code.ilike(like_pat)) | (MarketCatalogItem.name.ilike(like_pat)),
        )
        .limit(12)
        .all()
    )
    if rows:
        return {
            "results": [
                {
                    "symbol": r.code,
                    "name": r.name,
                    "sector": r.meta or "Equity",
                    "price": r.last_price,
                }
                for r in rows
            ]
        }
    try:
        return {"results": _search_yahoo_stocks(term, limit=12)}
    except Exception:
        return {"results": []}

@app.get("/api/market/stock-price/{symbol}", tags=["Market"])
def market_stock_price(
    symbol: str,
    db: Session = Depends(get_db),
    _user: models.User = Depends(get_current_user),
):
    px, ticker, cached = _fetch_stock_price_inr(symbol)
    if px is None:
        raise HTTPException(status_code=404, detail="Live stock price not found.")
    sym_clean = (symbol or "").strip().upper().replace(".NS", "").replace(".BO", "")
    # Upsert into local catalog cache so subsequent searches are instant
    existing = db.query(MarketCatalogItem).filter_by(kind="stock", code=sym_clean).first()
    if existing:
        existing.last_price = px
        existing.updated_at = datetime.now(timezone.utc)
    else:
        db.add(MarketCatalogItem(kind="stock", code=sym_clean, name=sym_clean, meta="Equity", last_price=px))
    db.commit()
    return {"symbol": sym_clean, "ticker": ticker, "price": px, "cached": cached}
