FROM mcr.microsoft.com/playwright/python:v1.49.1-jammy

WORKDIR /app

# Install Python deps first for layer caching
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Application code
COPY . .

# Screenshots dir (overridable via env)
RUN mkdir -p /app/screenshots
ENV SCREENSHOT_DIR=/app/screenshots
ENV PYTHONUNBUFFERED=1

# Default: run the worker. Override CMD to run explore_portal.py.
CMD ["python", "main.py"]
