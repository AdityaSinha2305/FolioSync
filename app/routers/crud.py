"""Per-record REST CRUD routes for FolioSync (strictly scoped by authenticated user_id)."""
import logging
import re
from datetime import datetime, timezone
from typing import Dict, List

from fastapi import APIRouter, Depends, HTTPException, Path as ApiPath, Response, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

import app.schemas.models as models
import app.schemas.schemas as schemas
from app.routers.auth import get_current_user
from app.db.database import get_db

logger = logging.getLogger("foliosync.crud")
router = APIRouter(prefix="/api", tags=["CRUD"])

YM_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _safe_commit(db: Session, action: str) -> None:
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        logger.exception("Database error during %s", action)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error while saving {action}.",
        )


def _touch_settings(db: Session, user_id: int) -> None:
    s = db.query(models.UserSettings).filter_by(user_id=user_id).first()
    if s:
        s.updated_at = datetime.now(timezone.utc)


def _validate_ym(ym: str) -> str:
    if not YM_RE.match(ym):
        raise HTTPException(status_code=422, detail="Month must use YYYY-MM format (e.g. 2026-12).")
    return ym


# ---------------------------------------------------------------------------
# DTO <-> ORM MAPPERS
# ---------------------------------------------------------------------------
def stock_to_dto(x: models.Stock) -> schemas.StockDTO:
    return schemas.StockDTO(
        id=x.client_id, symbol=x.symbol, name=x.name, sector=x.sector,
        qty=x.qty, avgPrice=x.avg_price, currentPrice=x.current_price,
        targetWeight=x.target_weight, nominee=x.nominee,
    )


def mf_to_dto(x: models.MutualFund) -> schemas.MutualFundDTO:
    return schemas.MutualFundDTO(
        id=x.client_id, name=x.name, amc=x.amc, category=x.category,
        investType=x.invest_type, units=x.units, avgNav=x.avg_nav,
        currentNav=x.current_nav, sip=x.sip, lumpsum=x.lumpsum,
        startDate=x.start_date, autoEstimateSip=x.auto_estimate_sip,
        folioNo=x.folio_no, nominee=x.nominee, schemeCode=x.scheme_code,
    )


def asset_to_dto(x: models.OtherAsset) -> schemas.OtherAssetDTO:
    return schemas.OtherAssetDTO(
        id=x.client_id, name=x.name, institution=x.institution, type=x.type,
        principal=x.principal, currentValue=x.current_value, rate=x.rate,
        startDate=x.start_date, maturityDate=x.maturity_date, tag=x.tag,
        folioNo=x.folio_no, nominee=x.nominee,
    )


def goal_to_dto(x: models.Goal) -> schemas.GoalDTO:
    return schemas.GoalDTO(
        id=x.client_id, name=x.name, category=x.category,
        targetAmount=x.target_amount, currentAmount=x.current_amount,
        linkedType=x.linked_type, monthlyContribution=x.monthly_contribution,
        targetYear=x.target_year, expectedReturn=x.expected_return,
    )


def strategy_to_dto(x: models.IncomeStrategy) -> schemas.IncomeStrategyDTO:
    return schemas.IncomeStrategyDTO(
        id=x.client_id, name=x.name, effectiveFrom=x.effective_from,
        monthlyIncome=x.monthly_income, expensePct=x.expense_pct,
        savePct=x.save_pct, investPct=x.invest_pct, notes=x.notes,
    )


def insurance_to_dto(x: models.Insurance) -> schemas.InsuranceDTO:
    return schemas.InsuranceDTO(
        id=x.client_id, name=x.name, type=x.type, policyNo=x.policy_no,
        holder=x.holder, member=x.member, purchaseDate=x.purchase_date,
        monthlyPremium=x.monthly_premium, nominee=x.nominee,
    )


def liability_to_dto(x: models.Liability) -> schemas.LiabilityDTO:
    return schemas.LiabilityDTO(
        id=x.client_id, name=x.name, lender=x.lender, type=x.type,
        principal=x.principal, outstanding=x.outstanding, rate=x.rate,
        emi=x.emi, remainingMonths=x.remaining_months, taxTag=x.tax_tag,
    )


def journal_to_dto(x: models.JournalEntry) -> schemas.JournalDTO:
    return schemas.JournalDTO(
        id=x.client_id, date=x.date, action=x.action, asset=x.asset,
        qty=x.qty, price=x.price, total=x.total, notes=x.notes,
    )


# ---------------------------------------------------------------------------
# SETTINGS (SINGLETON)
# ---------------------------------------------------------------------------
@router.get("/settings", response_model=schemas.SettingsDTO)
def get_settings(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(models.UserSettings).filter_by(user_id=user.id).first()
    if not s:
        return schemas.SettingsDTO()
    return schemas.SettingsDTO(
        isSample=s.is_sample, compactFormat=s.compact_format,
        projYears=s.proj_years, autoExtractYearly=s.auto_extract_yearly,
    )


@router.patch("/settings", response_model=schemas.SettingsDTO)
def patch_settings(
    payload: schemas.SettingsPatchDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    s = db.query(models.UserSettings).filter_by(user_id=user.id).first()
    if not s:
        s = models.UserSettings(user_id=user.id)
        db.add(s)
    if payload.isSample is not None:
        s.is_sample = payload.isSample
    if payload.compactFormat is not None:
        s.compact_format = payload.compactFormat
    if payload.projYears is not None:
        s.proj_years = payload.projYears
    if payload.autoExtractYearly is not None:
        s.auto_extract_yearly = payload.autoExtractYearly
    s.updated_at = datetime.now(timezone.utc)
    _safe_commit(db, "settings")
    return schemas.SettingsDTO(
        isSample=s.is_sample, compactFormat=s.compact_format,
        projYears=s.proj_years, autoExtractYearly=s.auto_extract_yearly,
    )


# ---------------------------------------------------------------------------
# TAX PROFILE (SINGLETON)
# ---------------------------------------------------------------------------
@router.get("/tax-profile", response_model=schemas.TaxProfileDTO)
def get_tax_profile(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    tp = db.query(models.TaxProfile).filter_by(user_id=user.id).first()
    if not tp:
        return schemas.TaxProfileDTO()
    return schemas.TaxProfileDTO(
        salary=tp.salary, fdInterest=tp.fd_interest, savingsInterest=tp.savings_interest,
        otherIncome=tp.other_income, ageGroup=tp.age_group, ded80C=tp.ded_80c,
        dedNps=tp.ded_nps, ded80D=tp.ded_80d, ded80E=tp.ded_80e, ded24b=tp.ded_24b, dedHra=tp.ded_hra,
    )


@router.put("/tax-profile", response_model=schemas.TaxProfileDTO)
def upsert_tax_profile(
    payload: schemas.TaxProfileDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tp = db.query(models.TaxProfile).filter_by(user_id=user.id).first()
    if not tp:
        tp = models.TaxProfile(user_id=user.id)
        db.add(tp)
    tp.salary = payload.salary
    tp.fd_interest = payload.fdInterest
    tp.savings_interest = payload.savingsInterest
    tp.other_income = payload.otherIncome
    tp.age_group = payload.ageGroup
    tp.ded_80c = payload.ded80C
    tp.ded_nps = payload.dedNps
    tp.ded_80d = payload.ded80D
    tp.ded_80e = payload.ded80E
    tp.ded_24b = payload.ded24b
    tp.ded_hra = payload.dedHra
    _touch_settings(db, user.id)
    _safe_commit(db, "tax profile")
    return payload


# ---------------------------------------------------------------------------
# CUSTOM ASSET TYPES
# ---------------------------------------------------------------------------
@router.get("/custom-asset-types", response_model=List[str])
def list_custom_asset_types(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [c.name for c in db.query(models.CustomAssetType).filter_by(user_id=user.id).all()]


@router.post("/custom-asset-types", response_model=schemas.CustomAssetTypeDTO, status_code=201)
def create_custom_asset_type(
    payload: schemas.CustomAssetTypeDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Category name cannot be empty.")
    existing = db.query(models.CustomAssetType).filter_by(user_id=user.id, name=name).first()
    if existing:
        return schemas.CustomAssetTypeDTO(name=name)
    db.add(models.CustomAssetType(user_id=user.id, name=name))
    _touch_settings(db, user.id)
    _safe_commit(db, "custom asset type")
    return schemas.CustomAssetTypeDTO(name=name)


@router.delete("/custom-asset-types/{name}", status_code=204)
def delete_custom_asset_type(
    name: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.CustomAssetType).filter_by(user_id=user.id, name=name).first()
    if not row:
        raise HTTPException(status_code=404, detail="Custom asset type not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "custom asset type")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# STOCKS CRUD
# ---------------------------------------------------------------------------
@router.get("/stocks", response_model=List[schemas.StockDTO])
def list_stocks(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [stock_to_dto(x) for x in db.query(models.Stock).filter_by(user_id=user.id).all()]


@router.post("/stocks", response_model=schemas.StockDTO, status_code=201)
def create_stock(payload: schemas.StockDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.Stock).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Stock with this ID already exists.")
    row = models.Stock(
        user_id=user.id, client_id=payload.id, symbol=payload.symbol, name=payload.name,
        sector=payload.sector, qty=payload.qty, avg_price=payload.avgPrice,
        current_price=payload.currentPrice, target_weight=payload.targetWeight, nominee=payload.nominee,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "stock")
    return stock_to_dto(row)


@router.put("/stocks/{client_id}", response_model=schemas.StockDTO)
def update_stock(
    client_id: str,
    payload: schemas.StockDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.Stock).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Stock not found.")
    row.symbol = payload.symbol
    row.name = payload.name
    row.sector = payload.sector
    row.qty = payload.qty
    row.avg_price = payload.avgPrice
    row.current_price = payload.currentPrice
    row.target_weight = payload.targetWeight
    row.nominee = payload.nominee
    _touch_settings(db, user.id)
    _safe_commit(db, "stock")
    return stock_to_dto(row)


@router.delete("/stocks/{client_id}", status_code=204)
def delete_stock(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.Stock).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Stock not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "stock")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# MUTUAL FUNDS CRUD
# ---------------------------------------------------------------------------
@router.get("/mutual-funds", response_model=List[schemas.MutualFundDTO])
def list_mutual_funds(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [mf_to_dto(x) for x in db.query(models.MutualFund).filter_by(user_id=user.id).all()]


@router.post("/mutual-funds", response_model=schemas.MutualFundDTO, status_code=201)
def create_mutual_fund(payload: schemas.MutualFundDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.MutualFund).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Mutual fund with this ID already exists.")
    row = models.MutualFund(
        user_id=user.id, client_id=payload.id, name=payload.name, amc=payload.amc,
        category=payload.category, invest_type=payload.investType, units=payload.units,
        avg_nav=payload.avgNav, current_nav=payload.currentNav, sip=payload.sip,
        lumpsum=payload.lumpsum, start_date=payload.startDate, auto_estimate_sip=payload.autoEstimateSip,
        folio_no=payload.folioNo, nominee=payload.nominee, scheme_code=(payload.schemeCode or '').strip(),
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "mutual fund")
    return mf_to_dto(row)


@router.put("/mutual-funds/{client_id}", response_model=schemas.MutualFundDTO)
def update_mutual_fund(
    client_id: str,
    payload: schemas.MutualFundDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.MutualFund).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Mutual fund not found.")
    row.name = payload.name
    row.amc = payload.amc
    row.category = payload.category
    row.invest_type = payload.investType
    row.units = payload.units
    row.avg_nav = payload.avgNav
    row.current_nav = payload.currentNav
    row.sip = payload.sip
    row.lumpsum = payload.lumpsum
    row.start_date = payload.startDate
    row.auto_estimate_sip = payload.autoEstimateSip
    row.folio_no = payload.folioNo
    row.nominee = payload.nominee
    row.scheme_code = (payload.schemeCode or '').strip()
    _touch_settings(db, user.id)
    _safe_commit(db, "mutual fund")
    return mf_to_dto(row)


@router.delete("/mutual-funds/{client_id}", status_code=204)
def delete_mutual_fund(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.MutualFund).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Mutual fund not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "mutual fund")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# OTHER ASSETS CRUD
# ---------------------------------------------------------------------------
@router.get("/other-assets", response_model=List[schemas.OtherAssetDTO])
def list_other_assets(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [asset_to_dto(x) for x in db.query(models.OtherAsset).filter_by(user_id=user.id).all()]


@router.post("/other-assets", response_model=schemas.OtherAssetDTO, status_code=201)
def create_other_asset(payload: schemas.OtherAssetDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.OtherAsset).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Asset with this ID already exists.")
    row = models.OtherAsset(
        user_id=user.id, client_id=payload.id, name=payload.name, institution=payload.institution,
        type=payload.type, principal=payload.principal, current_value=payload.currentValue,
        rate=payload.rate, start_date=payload.startDate, maturity_date=payload.maturityDate,
        tag=payload.tag, folio_no=payload.folioNo, nominee=payload.nominee,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "asset")
    return asset_to_dto(row)


@router.put("/other-assets/{client_id}", response_model=schemas.OtherAssetDTO)
def update_other_asset(
    client_id: str,
    payload: schemas.OtherAssetDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.OtherAsset).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Asset not found.")
    row.name = payload.name
    row.institution = payload.institution
    row.type = payload.type
    row.principal = payload.principal
    row.current_value = payload.currentValue
    row.rate = payload.rate
    row.start_date = payload.startDate
    row.maturity_date = payload.maturityDate
    row.tag = payload.tag
    row.folio_no = payload.folioNo
    row.nominee = payload.nominee
    _touch_settings(db, user.id)
    _safe_commit(db, "asset")
    return asset_to_dto(row)


@router.delete("/other-assets/{client_id}", status_code=204)
def delete_other_asset(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.OtherAsset).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Asset not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "asset")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# GOALS CRUD
# ---------------------------------------------------------------------------
@router.get("/goals", response_model=List[schemas.GoalDTO])
def list_goals(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [goal_to_dto(x) for x in db.query(models.Goal).filter_by(user_id=user.id).all()]


@router.post("/goals", response_model=schemas.GoalDTO, status_code=201)
def create_goal(payload: schemas.GoalDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.Goal).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Goal with this ID already exists.")
    row = models.Goal(
        user_id=user.id, client_id=payload.id, name=payload.name, category=payload.category,
        target_amount=payload.targetAmount, current_amount=payload.currentAmount,
        linked_type=payload.linkedType, monthly_contribution=payload.monthlyContribution,
        target_year=payload.targetYear, expected_return=payload.expectedReturn,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "goal")
    return goal_to_dto(row)


@router.put("/goals/{client_id}", response_model=schemas.GoalDTO)
def update_goal(
    client_id: str,
    payload: schemas.GoalDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.Goal).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Goal not found.")
    row.name = payload.name
    row.category = payload.category
    row.target_amount = payload.targetAmount
    row.current_amount = payload.currentAmount
    row.linked_type = payload.linkedType
    row.monthly_contribution = payload.monthlyContribution
    row.target_year = payload.targetYear
    row.expected_return = payload.expectedReturn
    _touch_settings(db, user.id)
    _safe_commit(db, "goal")
    return goal_to_dto(row)


@router.delete("/goals/{client_id}", status_code=204)
def delete_goal(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.Goal).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Goal not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "goal")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# INCOME STRATEGIES CRUD
# ---------------------------------------------------------------------------
@router.get("/income-strategies", response_model=List[schemas.IncomeStrategyDTO])
def list_income_strategies(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [strategy_to_dto(x) for x in db.query(models.IncomeStrategy).filter_by(user_id=user.id).all()]


@router.post("/income-strategies", response_model=schemas.IncomeStrategyDTO, status_code=201)
def create_income_strategy(payload: schemas.IncomeStrategyDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.IncomeStrategy).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Strategy with this ID already exists.")
    row = models.IncomeStrategy(
        user_id=user.id, client_id=payload.id, name=payload.name, effective_from=payload.effectiveFrom,
        monthly_income=payload.monthlyIncome, expense_pct=payload.expensePct,
        save_pct=payload.savePct, invest_pct=payload.investPct, notes=payload.notes,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "income strategy")
    return strategy_to_dto(row)


@router.put("/income-strategies/{client_id}", response_model=schemas.IncomeStrategyDTO)
def update_income_strategy(
    client_id: str,
    payload: schemas.IncomeStrategyDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.IncomeStrategy).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Income strategy not found.")
    row.name = payload.name
    row.effective_from = payload.effectiveFrom
    row.monthly_income = payload.monthlyIncome
    row.expense_pct = payload.expensePct
    row.save_pct = payload.savePct
    row.invest_pct = payload.investPct
    row.notes = payload.notes
    _touch_settings(db, user.id)
    _safe_commit(db, "income strategy")
    return strategy_to_dto(row)


@router.delete("/income-strategies/{client_id}", status_code=204)
def delete_income_strategy(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.IncomeStrategy).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Income strategy not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "income strategy")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# INSURANCES CRUD
# ---------------------------------------------------------------------------
@router.get("/insurances", response_model=List[schemas.InsuranceDTO])
def list_insurances(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [insurance_to_dto(x) for x in db.query(models.Insurance).filter_by(user_id=user.id).all()]


@router.post("/insurances", response_model=schemas.InsuranceDTO, status_code=201)
def create_insurance(payload: schemas.InsuranceDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.Insurance).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Insurance policy with this ID already exists.")
    row = models.Insurance(
        user_id=user.id, client_id=payload.id, name=payload.name, type=payload.type,
        policy_no=payload.policyNo, holder=payload.holder, member=payload.member,
        purchase_date=payload.purchaseDate, monthly_premium=payload.monthlyPremium, nominee=payload.nominee,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "insurance")
    return insurance_to_dto(row)


@router.put("/insurances/{client_id}", response_model=schemas.InsuranceDTO)
def update_insurance(
    client_id: str,
    payload: schemas.InsuranceDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.Insurance).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Insurance policy not found.")
    row.name = payload.name
    row.type = payload.type
    row.policy_no = payload.policyNo
    row.holder = payload.holder
    row.member = payload.member
    row.purchase_date = payload.purchaseDate
    row.monthly_premium = payload.monthlyPremium
    row.nominee = payload.nominee
    _touch_settings(db, user.id)
    _safe_commit(db, "insurance")
    return insurance_to_dto(row)


@router.delete("/insurances/{client_id}", status_code=204)
def delete_insurance(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.Insurance).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Insurance policy not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "insurance")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# LIABILITIES CRUD
# ---------------------------------------------------------------------------
@router.get("/liabilities", response_model=List[schemas.LiabilityDTO])
def list_liabilities(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [liability_to_dto(x) for x in db.query(models.Liability).filter_by(user_id=user.id).all()]


@router.post("/liabilities", response_model=schemas.LiabilityDTO, status_code=201)
def create_liability(payload: schemas.LiabilityDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.Liability).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Liability with this ID already exists.")
    row = models.Liability(
        user_id=user.id, client_id=payload.id, name=payload.name, lender=payload.lender,
        type=payload.type, principal=payload.principal, outstanding=payload.outstanding,
        rate=payload.rate, emi=payload.emi, remaining_months=payload.remainingMonths, tax_tag=payload.taxTag,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "liability")
    return liability_to_dto(row)


@router.put("/liabilities/{client_id}", response_model=schemas.LiabilityDTO)
def update_liability(
    client_id: str,
    payload: schemas.LiabilityDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.Liability).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Liability not found.")
    row.name = payload.name
    row.lender = payload.lender
    row.type = payload.type
    row.principal = payload.principal
    row.outstanding = payload.outstanding
    row.rate = payload.rate
    row.emi = payload.emi
    row.remaining_months = payload.remainingMonths
    row.tax_tag = payload.taxTag
    _touch_settings(db, user.id)
    _safe_commit(db, "liability")
    return liability_to_dto(row)


@router.delete("/liabilities/{client_id}", status_code=204)
def delete_liability(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.Liability).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Liability not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "liability")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# YEARLY DATA UPSERT / DELETE (keyed by year)
# ---------------------------------------------------------------------------
@router.get("/yearly-data", response_model=List[schemas.YearlyDataDTO])
def list_yearly_data(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [
        schemas.YearlyDataDTO(
            year=x.year, mf=x.mf, stocks=x.stocks, sip=x.sip, fd=x.fd,
            emergency=x.emergency, retirement=x.retirement, other=x.other,
        )
        for x in db.query(models.YearlyData).filter_by(user_id=user.id).order_by(models.YearlyData.year).all()
    ]


@router.put("/yearly-data/{year}", response_model=schemas.YearlyDataDTO)
def upsert_yearly_data(
    payload: schemas.YearlyDataDTO,
    year: int = ApiPath(..., ge=1990, le=2100),
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.YearlyData).filter_by(user_id=user.id, year=year).first()
    if not row:
        row = models.YearlyData(user_id=user.id, year=year)
        db.add(row)
    row.mf = payload.mf
    row.stocks = payload.stocks
    row.sip = payload.sip
    row.fd = payload.fd
    row.emergency = payload.emergency
    row.retirement = payload.retirement
    row.other = payload.other
    _touch_settings(db, user.id)
    _safe_commit(db, "yearly data")
    return schemas.YearlyDataDTO(
        year=row.year, mf=row.mf, stocks=row.stocks, sip=row.sip, fd=row.fd,
        emergency=row.emergency, retirement=row.retirement, other=row.other,
    )


@router.delete("/yearly-data/{year}", status_code=204)
def delete_yearly_data(
    year: int = ApiPath(..., ge=1990, le=2100),
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.YearlyData).filter_by(user_id=user.id, year=year).first()
    if not row:
        raise HTTPException(status_code=404, detail="Yearly baseline not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "yearly data")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# MONTHLY MANUAL UPSERT / DELETE (keyed by YYYY-MM)
# ---------------------------------------------------------------------------
@router.get("/monthly-manual", response_model=Dict[str, schemas.BucketDTO])
def list_monthly_manual(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {
        m.ym: schemas.BucketDTO(
            mf=m.mf, stocks=m.stocks, sip=m.sip, fd=m.fd,
            emergency=m.emergency, retirement=m.retirement, other=m.other,
        )
        for m in db.query(models.MonthlyManual).filter_by(user_id=user.id).all()
    }


@router.put("/monthly-manual/{ym}", response_model=schemas.BucketDTO)
def upsert_monthly_manual(
    ym: str,
    payload: schemas.BucketDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _validate_ym(ym)
    row = db.query(models.MonthlyManual).filter_by(user_id=user.id, ym=ym).first()
    if not row:
        row = models.MonthlyManual(user_id=user.id, ym=ym)
        db.add(row)
    row.mf = payload.mf
    row.stocks = payload.stocks
    row.sip = payload.sip
    row.fd = payload.fd
    row.emergency = payload.emergency
    row.retirement = payload.retirement
    row.other = payload.other
    _touch_settings(db, user.id)
    _safe_commit(db, "monthly manual")
    return payload


@router.delete("/monthly-manual/{ym}", status_code=204)
def delete_monthly_manual(
    ym: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _validate_ym(ym)
    row = db.query(models.MonthlyManual).filter_by(user_id=user.id, ym=ym).first()
    if not row:
        raise HTTPException(status_code=404, detail="Monthly entry not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "monthly manual")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# JOURNAL CRUD
# ---------------------------------------------------------------------------
@router.get("/journal", response_model=List[schemas.JournalDTO])
def list_journal(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [journal_to_dto(x) for x in db.query(models.JournalEntry).filter_by(user_id=user.id).all()]


@router.post("/journal", response_model=schemas.JournalDTO, status_code=201)
def create_journal(payload: schemas.JournalDTO, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    if db.query(models.JournalEntry).filter_by(user_id=user.id, client_id=payload.id).first():
        raise HTTPException(status_code=409, detail="Journal entry with this ID already exists.")
    row = models.JournalEntry(
        user_id=user.id, client_id=payload.id, date=payload.date, action=payload.action,
        asset=payload.asset, qty=payload.qty, price=payload.price, total=payload.total, notes=payload.notes,
    )
    db.add(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "journal entry")
    return journal_to_dto(row)


@router.put("/journal/{client_id}", response_model=schemas.JournalDTO)
def update_journal(
    client_id: str,
    payload: schemas.JournalDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.JournalEntry).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Journal entry not found.")
    row.date = payload.date
    row.action = payload.action
    row.asset = payload.asset
    row.qty = payload.qty
    row.price = payload.price
    row.total = payload.total
    row.notes = payload.notes
    _touch_settings(db, user.id)
    _safe_commit(db, "journal entry")
    return journal_to_dto(row)


@router.delete("/journal/{client_id}", status_code=204)
def delete_journal(client_id: str, user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(models.JournalEntry).filter_by(user_id=user.id, client_id=client_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Journal entry not found.")
    db.delete(row)
    _touch_settings(db, user.id)
    _safe_commit(db, "journal entry")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# NET WORTH HISTORY UPSERT (1 row per YYYY-MM)
# ---------------------------------------------------------------------------
@router.get("/net-worth-history", response_model=List[schemas.NetWorthHistoryDTO])
def list_net_worth_history(user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [
        schemas.NetWorthHistoryDTO(
            ym=x.ym, totalAssets=x.total_assets, totalLiabilities=x.total_liabilities,
            netWorth=x.net_worth, updatedAt=x.updated_at,
        )
        for x in db.query(models.NetWorthHistory).filter_by(user_id=user.id).order_by(models.NetWorthHistory.ym).all()
    ]


@router.put("/net-worth-history/{ym}", response_model=schemas.NetWorthHistoryDTO)
def upsert_net_worth_history(
    ym: str,
    payload: schemas.NetWorthHistoryDTO,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _validate_ym(ym)
    row = db.query(models.NetWorthHistory).filter_by(user_id=user.id, ym=ym).first()
    if not row:
        row = models.NetWorthHistory(user_id=user.id, ym=ym)
        db.add(row)
    row.total_assets = payload.totalAssets
    row.total_liabilities = payload.totalLiabilities
    row.net_worth = payload.netWorth
    row.updated_at = payload.updatedAt or datetime.now(timezone.utc).isoformat()
    _safe_commit(db, "net worth history")
    return schemas.NetWorthHistoryDTO(
        ym=row.ym, totalAssets=row.total_assets, totalLiabilities=row.total_liabilities,
        netWorth=row.net_worth, updatedAt=row.updated_at,
    )
