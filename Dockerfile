# Runs the whole app: API, web pages and detector. See "Put it online" in README.md.
FROM python:3.13-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
# The road data is not in Git. A copy that is already there is used as it is.
RUN test -f authority/data/roads.geojson || python scripts/fetch_roads.py

# The host's proxy puts the visitor's address here. Used only for the daily limit.
ENV CLIENT_IP_HEADER=X-Real-IP

# One process: the database is a file, and the daily limits are counted in memory.
CMD ["sh", "-c", "exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
