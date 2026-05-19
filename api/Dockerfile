FROM python:3.12-slim

WORKDIR /app

# Install uv (pinned version for reproducibility)
RUN pip install uv==0.7.2

# Copy lockfile + manifest first — only re-installs when deps change
COPY pyproject.toml uv.lock ./

# Install production deps into /app/.venv — no dev extras
RUN uv sync --frozen --no-dev

# Copy source
COPY src/ ./src/
COPY alembic.ini ./

EXPOSE 8000

# Use the pre-built venv directly — avoids uv run re-syncing deps on every cold start
ENV PATH="/app/.venv/bin:$PATH"
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000"]
