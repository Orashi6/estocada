FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY bot.py db.py handlers.py keyboards.py texts.py schema.sql ./

EXPOSE 8080

CMD ["python", "bot.py"]
