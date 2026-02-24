# Dorple AI Worker – Test Frontend

Simpele Node-app om de **python-worker** (dorple-docker) te testen: web-interface om afbeeldingen te uploaden en AI-resultaten te bekijken, plus CLI-optie om taken te sturen.

## Vereisten

- Node.js 18+
- RabbitMQ bereikbaar (lokaal of via dorple-docker)
- Python-worker draait en is verbonden met dezelfde RabbitMQ

## Installatie

```bash
cd dorple-ai-worker-testfrontend
npm install
```

## Configuratie

Kopieer `.env.example` naar `.env` en pas eventueel aan:

```bash
cp .env.example .env
```

**Modes**

| Mode | Beschrijving |
|------|--------------|
| **local** | Geen RabbitMQ, geen S3. Testfrontend stuurt de afbeelding direct naar de worker via HTTP. Worker moet lokaal draaien met `WORKER_MODE=local` of `python worker.py --local`. |
| **network** | Volledige keten: RabbitMQ, S3. Worker haalt afbeelding via URL, uploadt resultaat naar S3, publiceert naar RabbitMQ. |

**Local mode**
- `WORKER_URL` – standaard `http://localhost:11435` (worker HTTP API)

**Network mode**
- `RABBITMQ_URL` – standaard `amqp://guest:guest@localhost:5672`
- `BASE_URL` – URL waar de worker afbeeldingen kan ophalen (bijv. `http://host.docker.internal:3000` als worker in Docker draait)

## Gebruik

**Webinterface (standaard):**

```bash
npm start
# of
node index.js web
```

Open http://localhost:3000 in je browser. Upload een afbeelding, kies een type en klik op "Upload & analyseer". De AI-resultaten verschijnen op het scherm.

**Local mode:** Start de worker (Docker of lokaal):
- **Docker:** `cd dorple-docker && docker compose up ai-worker-local` – worker op poort 11435
- **Lokaal:** `WORKER_MODE=local python worker.py` of `python worker.py --local`. Ollama moet draaien (`ollama pull moondream`). Geen RabbitMQ of S3 nodig.

**CLI: één testtaak sturen en wachten op resultaat:**

```bash
node index.js send
```

**Eigen afbeelding en entity-type:**

```bash
node index.js send --url "https://example.com/my-image.jpg" --type building
```

Toegestane `--type`: `building`, `improvement_spot`, `notbuilding`, `project_idea`.

**Alleen resultaten van de worker luisteren (geen taak sturen):**

```bash
npm run listen
```

Handig om resultaten te bekijken terwijl de backend of andere clients taken sturen.

## Voorbeeldoutput

- **Web**: tags, verwerkte afbeelding (S3-URL) en ruwe AI-respons in de browser.
- **CLI (`send`)**: gepubliceerde taak en JSON-resultaat in de terminal (o.a. `processedUrl`, `suggestions`, `aiResponse`, eventueel `predictedCategory`).

## Queues

- **dorple_ai_tasks** – taken naar de python-worker (taskId, userId, imageUrl, entityType)
- **dorple_ai_results** – resultaten van de worker (taskId, status, processedUrl, suggestions, …)

De python-worker consumeert van `dorple_ai_tasks` en publiceert naar `dorple_ai_results`.
