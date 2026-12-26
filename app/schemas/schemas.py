"""Pydantic v2 request/response contracts with strict validation for FolioSync Schema v1.1.0."""
from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class AuthCredentials(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class StockDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    symbol: str = Field(..., min_length=1, max_length=32)
    name: str = Field(..., min_length=1, max_length=160)
    sector: str = Field("Other", max_length=80)
    qty: float = Field(0, ge=0)
    avgPrice: float = Field(0, ge=0)
    currentPrice: float = Field(0, ge=0)
    targetWeight: float = Field(0, ge=0, le=100)
    nominee: str = Field("", max_length=120)


class MutualFundDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    amc: str = Field("", max_length=120)
    category: str = Field("Equity", max_length=64)
    investType: str = Field("SIP", max_length=32)
    units: float = Field(0, ge=0)
    avgNav: float = Field(0, ge=0)
    currentNav: float = Field(0, ge=0)
    sip: float = Field(0, ge=0)
    lumpsum: float = Field(0, ge=0)
    startDate: str = Field("", max_length=16)
    autoEstimateSip: bool = False
    folioNo: str = Field("", max_length=80)
    nominee: str = Field("", max_length=120)
    schemeCode: str = Field("", max_length=32)


class OtherAssetDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    institution: str = Field("", max_length=160)
    type: str = Field("FD", min_length=1, max_length=80)
    principal: float = Field(0, ge=0)
    currentValue: float = Field(0, ge=0)
    rate: float = Field(0, ge=0, le=100)
    startDate: str = Field("", max_length=16)
    maturityDate: str = Field("", max_length=16)
    tag: str = Field("", max_length=120)
    folioNo: str = Field("", max_length=80)
    nominee: str = Field("", max_length=120)


class GoalDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    category: str = Field("General", max_length=80)
    targetAmount: float = Field(0, ge=0)
    currentAmount: float = Field(0, ge=0)
    linkedType: str = Field("MANUAL", max_length=80)
    monthlyContribution: float = Field(0, ge=0)
    targetYear: int = Field(..., ge=1990, le=2150)
    expectedReturn: float = Field(8.0, ge=0, le=100)


class IncomeStrategyDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=160)
    effectiveFrom: str = Field(..., min_length=7, max_length=10)
    monthlyIncome: float = Field(0, ge=0)
    expensePct: float = Field(0, ge=0, le=100)
    savePct: float = Field(0, ge=0, le=100)
    investPct: float = Field(0, ge=0, le=100)
    notes: str = ""


class InsuranceDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    type: str = Field("Health Insurance", max_length=80)
    policyNo: str = Field("", max_length=100)
    holder: str = Field("Self", max_length=120)
    member: str = Field("", max_length=120)
    purchaseDate: str = Field("", max_length=16)
    monthlyPremium: float = Field(0, ge=0)
    nominee: str = Field("", max_length=120)


class LiabilityDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    lender: str = Field("", max_length=160)
    type: str = Field("Personal Loan", max_length=80)
    principal: float = Field(0, ge=0)
    outstanding: float = Field(0, ge=0)
    rate: float = Field(0, ge=0, le=100)
    emi: float = Field(0, ge=0)
    remainingMonths: int = Field(0, ge=0, le=1200)
    taxTag: str = Field("None", max_length=80)


class TaxProfileDTO(BaseModel):
    salary: float = Field(0, ge=0)
    fdInterest: float = Field(0, ge=0)
    savingsInterest: float = Field(0, ge=0)
    otherIncome: float = Field(0, ge=0)
    ageGroup: str = Field("under60", max_length=16)
    ded80C: float = Field(0, ge=0)
    dedNps: float = Field(0, ge=0)
    ded80D: float = Field(0, ge=0)
    ded80E: float = Field(0, ge=0)
    ded24b: float = Field(0, ge=0)
    dedHra: float = Field(0, ge=0)


class BucketDTO(BaseModel):
    mf: float = Field(0, ge=0)
    stocks: float = Field(0, ge=0)
    sip: float = Field(0, ge=0)
    fd: float = Field(0, ge=0)
    emergency: float = Field(0, ge=0)
    retirement: float = Field(0, ge=0)
    other: float = Field(0, ge=0)


class YearlyDataDTO(BucketDTO):
    year: int = Field(..., ge=1990, le=2100)


class JournalDTO(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    date: str = Field(..., min_length=8, max_length=16)
    action: str = Field("BUY", max_length=32)
    asset: str = Field("", max_length=200)
    qty: float = Field(0, ge=0)
    price: float = Field(0, ge=0)
    total: float = Field(0, ge=0)
    notes: str = ""


class NetWorthHistoryDTO(BaseModel):
    ym: str = Field(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    totalAssets: float = 0
    totalLiabilities: float = 0
    netWorth: float = 0
    updatedAt: str = Field("", max_length=40)


class CustomAssetTypeDTO(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class SettingsDTO(BaseModel):
    isSample: bool = False
    compactFormat: bool = False
    projYears: int = Field(5, ge=1, le=50)
    autoExtractYearly: bool = True


class SettingsPatchDTO(BaseModel):
    isSample: Optional[bool] = None
    compactFormat: Optional[bool] = None
    projYears: Optional[int] = Field(None, ge=1, le=50)
    autoExtractYearly: Optional[bool] = None


class CollectionsDTO(BaseModel):
    customAssetTypes: List[str] = Field(default_factory=list)
    stocks: List[StockDTO] = Field(default_factory=list)
    mutualFunds: List[MutualFundDTO] = Field(default_factory=list)
    otherAssets: List[OtherAssetDTO] = Field(default_factory=list)
    goals: List[GoalDTO] = Field(default_factory=list)
    incomeStrategies: List[IncomeStrategyDTO] = Field(default_factory=list)
    insurances: List[InsuranceDTO] = Field(default_factory=list)
    liabilities: List[LiabilityDTO] = Field(default_factory=list)
    taxProfile: TaxProfileDTO = Field(default_factory=TaxProfileDTO)
    yearlyData: List[YearlyDataDTO] = Field(default_factory=list)
    monthlyManual: Dict[str, BucketDTO] = Field(default_factory=dict)
    journal: List[JournalDTO] = Field(default_factory=list)
    netWorthHistory: List[NetWorthHistoryDTO] = Field(default_factory=list)


class DbEnvelopeDTO(BaseModel):
    app: str = "FolioSync"
    schemaVersion: str = "1.1.0"
    updatedAt: Optional[str] = None
    settings: SettingsDTO = Field(default_factory=SettingsDTO)
    collections: CollectionsDTO = Field(default_factory=CollectionsDTO)
