"""Database engine, session factory, and FastAPI dependency for FolioSync."""
import os
import certifi
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

load_dotenv()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "mysql+pymysql://root:your_password@127.0.0.1:3306/foliosync?charset=utf8mb4",
)

# is_sqlite = DATABASE_URL.startswith("sqlite")
# connect_args = {"check_same_thread": False} if is_sqlite else {}

# Below Code added for DB connection 
if DATABASE_URL.startswith("mysql://"):
    DATABASE_URL = DATABASE_URL.replace("mysql://", "mysql+pymysql://", 1)

connect_args = {}
if "tidbcloud.com" in DATABASE_URL:
    connect_args["ssl"] = {
        "ca": certifi.where(),
        "check_hostname": True,
    }
elif DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,        # Drops stale MySQL connections cleanly
    pool_recycle=3600,         # Recycles connections every hour (MySQL wait_timeout)
    connect_args=connect_args,
    future=True,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def get_db():
    """Yields one SQLAlchemy session per HTTP request and closes it reliably."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
