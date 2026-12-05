# Sentinel

> An AI-assisted, cloud-native secret discovery, governance, and lifecycle management platform.

Sentinel is an open-source security platform being developed to discover, classify, analyze, and manage exposed secrets across software environments.

The project follows an issue-driven development workflow, with backend services, scanning capabilities, risk analysis, APIs, and a frontend dashboard developed incrementally.

## Table of Contents

- [Current Capabilities](#current-capabilities)
- [Planned Capabilities](#planned-capabilities)
- [Architecture](#architecture)
- [Technology Stack](#technology-stack)
- [Getting Started](#getting-started)
- [Documentation](#documentation)
- [Known Limitations](#known-limitations)
- [Contributing](#contributing)
- [License](#license)

---

## Current Capabilities

The following capabilities have been established in the project:

### Backend and Data Management
- Backend application foundation
- Database models and persistence layer
- Repository scan target model
- Finding lifecycle and status transitions

### Scanning
- Git repository scanning
- Scan configuration and scanner selection
- End-to-end Git scanning workflow

### Analysis
- Finding normalization
- Risk scoring

### REST APIs
- Findings API
- Repository scan targets API
- Scan history API
- Token authentication and role-based access control (admin, analyst, viewer)

### Frontend Foundation
- Frontend application bootstrap
- Application layout and navigation
- Frontend routing
- Frontend API type generation from OpenAPI

---

## Planned Capabilities

The following areas are part of the broader project roadmap and should not be considered fully implemented:

- Advanced secret detection and validation
- Cloud integrations, including AWS
- Kubernetes and CI/CD scanning
- AI-assisted classification and context analysis
- Ownership mapping and remediation recommendations
- Advanced dashboard visualizations
- Compliance reporting and notifications

See [docs/roadmap.md](docs/roadmap.md) and [docs/tasks.md](docs/tasks.md) for development progress.

---

## Architecture

Sentinel is being developed around the following logical workflow:

1. Repository scan targets are configured.
2. The scanner executes the selected scanning workflow.
3. Detected findings are normalized.
4. Findings are assessed using risk scoring.
5. Scan and finding information is persisted.
6. REST APIs expose the available information to clients.
7. The frontend consumes API contracts generated from OpenAPI.

The architecture is evolving as new features are implemented.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Backend | Python, FastAPI |
| Database | PostgreSQL |
| Frontend | Next.js, React, Tailwind CSS |
| API Specification | OpenAPI |
| Cloud (planned) | AWS |
| Infrastructure (planned) | Docker, Kubernetes, Terraform |
| CI/CD | GitHub Actions |

---

## Getting Started

### Prerequisites

- Git
- Python
- Node.js and npm (for frontend development)
- PostgreSQL (for database-backed development)

### Clone the repository

```bash
git clone https://github.com/vxrdhxn/Sentinel.git
cd Sentinel
```

### Run the backend with Docker

Requires Docker with Compose v2.24 or later. One command starts PostgreSQL and the API (with Gitleaks 8.30.1 inside the image):

```bash
docker compose up -d --build --wait
```

- The API listens on <http://localhost:8000> (`/health`, `/docs`). PostgreSQL is published on `localhost:5433`.
- Database migrations run automatically when the API container starts. Set `RUN_MIGRATIONS=false` to skip them and run `docker compose run --rm backend alembic upgrade head` yourself.
- Settings such as `JWT_SECRET_KEY` are read from an optional `.env` file. `DATABASE_URL` and `SCAN_ALLOWED_BASE_DIRS` are set by Compose.
- Repositories to scan go in `./repos`, mounted read-only at `/repos` (set `SENTINEL_REPOS_DIR` to use another directory). Register a target with the URL `/repos/<name>`. Mount only repositories you trust: their repository-local Git configuration is honoured during scans.

Create the first admin inside the container:

```bash
docker compose exec backend python -m backend.scripts.manage_users create admin@example.com --role admin
```

`scripts/container-smoke-test.sh` checks the running stack end to end: it creates a throwaway repository with a synthetic key, scans it through the API and verifies the finding. CI runs the same check.

### Backend setup

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

Linux/macOS:

```bash
source .venv/bin/activate
```

Install backend dependencies:

```bash
pip install -r requirements.txt
```

Configure the required environment variables and database connection according to the backend configuration before running the application.

Create the first admin account (prompts for a password). Self-registered accounts are read-only viewers until an admin promotes them:

```bash
uv run python -m backend.scripts.manage_users create admin@example.com --role admin
```

### Frontend setup

```bash
cd frontend
npm install
```

Use the frontend scripts defined in `frontend/package.json` to start the development server.

> Note: Application startup commands and environment requirements may evolve as development progresses. Check the backend and frontend configuration files for the current commands.

---

## Documentation

Project documentation is maintained in the `docs/` directory.

| Document | Description |
|---|---|
| `architecture.md` | System architecture |
| `roadmap.md` | Development roadmap |
| `tasks.md` | Implementation progress checklist |
| `risk-scoring.md` | Risk scoring approach |

---

## Known Limitations

Sentinel is under active development.

- The current implementation focuses on the backend foundation and Git scanning workflow.
- Not all planned scanning integrations are available.
- AWS, Kubernetes, and other cloud integrations remain planned work.
- Advanced AI-assisted analysis and governance capabilities are not yet complete.
- Frontend development is ongoing.
- Production deployment capabilities should not be assumed to be complete.

Check the open GitHub issues and project roadmap for current development status.

---

## Contributing

Contributions are welcome!

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting changes.

Development follows an issue-driven workflow. Choose an issue, check its dependencies, create a dedicated branch, implement and test your changes, and submit a pull request for review.

For security-related issues, please refer to [SECURITY.md](SECURITY.md).

---

## License

Sentinel is licensed under the [Apache License 2.0](LICENSE).