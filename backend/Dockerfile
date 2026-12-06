FROM python:3.11-slim

WORKDIR /app

ENV PIP_DEFAULT_TIMEOUT=300 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update && apt-get install -y git libgomp1 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
# CPU torch only. The default PyPI wheel pulls multi-GB CUDA libraries and
# timed out while downloading torch (~539 MB) plus NVIDIA packages.
RUN pip install --no-cache-dir --timeout 300 --retries 10 \
        torch --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir --timeout 300 --retries 10 \
        --upgrade-strategy only-if-needed \
        -r requirements.txt

COPY . .

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "/app"]
