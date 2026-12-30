FROM python:3.11-slim

WORKDIR /app

# Install minimal system libs for optional WeasyPrint/Pillow support
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libpango-1.0-0 libpangoft2-1.0-0 libgdk-pixbuf-2.0-0 libffi-dev \
    && rm -rf /var/lib/apt/lists/*

ARG INSTALL_FULL_ML=0
COPY requirements.txt requirements-full.txt ./
RUN if [ "$INSTALL_FULL_ML" = "1" ]; then \
      pip install --no-cache-dir -r requirements-full.txt; \
    else \
      pip install --no-cache-dir -r requirements.txt; \
    fi

COPY main.py ./

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
