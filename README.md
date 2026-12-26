# FolioSync

FolioSync is a full-stack personal wealth dashboard for tracking investments, financial goals, liabilities, insurance, tax planning, and net worth. The FastAPI backend persists each account's data in MySQL, while the browser dashboard provides a responsive interface and automatic synchronization.

<div align="center">
  <img src="static/earning.png" alt="FolioSync dashboard preview" width="900">
</div>

## Features

- **Secure accounts** - Registration, login, logout, password changes, JWT sessions, and scrypt password hashing
- **Portfolio overview** - Assets, liabilities, net worth, allocation, monthly investments, and net-worth history
- **Stocks** - Holdings, sectors, quantities, purchase prices, current prices, nominee details, and target weights
- **Mutual funds** - Units, NAV, SIP and lump-sum values, folio details, and AMFI mutual-fund search/NAV refresh
- **Accounts and assets** - FDs, PPF, EPF, NPS, bank accounts, emergency funds, gold, bonds, real estate, and custom types
- **Goals planner** - Targets, contributions, expected returns, target years, and goal progress
- **Income strategy** - Monthly income, expense/savings/investment allocation, and effective dates
- **Insurance** - Policies, holders, members, premiums, purchase dates, and nominees
- **Liabilities** - Loans and credit balances, lenders, EMIs, interest rates, remaining terms, and tax tags
- **Income tax** - Salary and interest income, deductions, and age-group-based planning inputs
- **Year and month views** - Year-wise investments and manual monthly buckets
- **Transaction journal** - Buy, sell, SIP, deposit, and withdrawal records
- **Stock alignment** - Target-weight drift and buy/hold/sell rebalancing signals
- **Backup and recovery** - Unified CSV export/import and authenticated SQL backup downloads in development mode


## Technology Stack

| Area | Technology |
| --- | --- |
| Backend | Python, FastAPI, SQLAlchemy 2 |
| Database | MySQL 8 |
| Authentication | JWT and scrypt password hashing |
| Frontend | HTML, JavaScript, Tailwind CSS, Lucide icons |
| Charts | Chart.js |
| Market data | AMFI NAV API |
| Deployment | Docker and Docker Compose |

## Repository Structure

```text
.
├── app/
│   ├── main.py               # FastAPI application, auth, and portfolio routes
│   ├── db/database.py        # SQLAlchemy engine and database session
│   ├── routers/crud.py       # Per-record CRUD endpoints
│   └── schemas/
│       ├── models.py         # SQLAlchemy models
│       ├── schemas.py        # Pydantic API models
│       └── schema.sql        # MySQL 8 schema
├── static/
│   ├── foliosync_dashboard.html
│   ├── js/api.js             # API and synchronization logic
│   ├── js/app.js             # Dashboard state and UI logic
│   └── earning.png
├── docker-compose.yml
├── Dockerfile
└── requirements.txt
```

## Requirements

- Python 3.12 or later
- MySQL 8.0 or Docker with Docker Compose
- A modern browser

## Run with Docker Compose

The recommended setup starts both MySQL and FolioSync.

1. Clone the repository and enter the project directory:

   ```bash
   git clone <repository-url>
   cd <repository-directory>
   ```

2. Start the services:

   ```bash
   docker compose up --build
   ```

3. Open `http://localhost:8000`.

4. Create an account or sign in from the dashboard.

MySQL data is stored in the `mysql_data` Docker volume. Stop the services with:

```bash
docker compose down
```

To delete database contents and start with a clean database:

```bash
docker compose down -v
```

### Docker Configuration

The compose file contains development-only example credentials. Before exposing the application to a network or deploying it, replace these values:

- `MYSQL_ROOT_PASSWORD`
- `JWT_SECRET_KEY`
- `DATABASE_URL`
- `CORS_ORIGINS`

Generate a suitable JWT secret with:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

## Run Locally Without Docker

1. Create and activate a virtual environment:

   **Windows (PowerShell)**

   ```powershell
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

   **macOS/Linux**

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

2. Install dependencies:

   ```bash
   python -m pip install --upgrade pip
   python -m pip install -r requirements.txt
   ```

3. Create the MySQL database and load the schema:

   ```bash
   mysql -u root -p < app/schemas/schema.sql
   ```

4. Configure the environment by creating a `.env` file in the project root:

   ```dotenv
   DATABASE_URL=mysql+pymysql://root:your_password@127.0.0.1:3306/foliosync?charset=utf8mb4
   JWT_SECRET_KEY=replace_with_a_long_random_secret
   JWT_ALGORITHM=HS256
   JWT_EXPIRE_MINUTES=10080
   CORS_ORIGINS=http://127.0.0.1:8000,http://localhost:8000
   DEV_MODE=true
   ```

   `DATABASE_URL`, `JWT_SECRET_KEY`, and CORS settings can also be supplied as process environment variables.

5. Start the API:

   ```bash
   uvicorn app.main:app --reload --port 8000
   ```

6. Open `http://127.0.0.1:8000`.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | MySQL connection to `127.0.0.1:3306/foliosync` | SQLAlchemy database URL |
| `JWT_SECRET_KEY` | Development placeholder | Secret used to sign access tokens |
| `JWT_ALGORITHM` | `HS256` | JWT signing algorithm |
| `JWT_EXPIRE_MINUTES` | `10080` | Access-token lifetime (7 days) |
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins, or `*` |
| `DEV_MODE` | `false` | Enables development-only SQL backup route |

> Never use the default JWT secret or sample database credentials in a public deployment.


## Backup and Restore

### CSV

Use **Journal & CSV** in the dashboard to export or import all sections. Imported CSV data is applied to MySQL after authentication.
