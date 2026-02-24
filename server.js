#!/usr/bin/env node
/**
 * Dorple AI Worker – web interface
 *
 * MODE:
 *   network – RabbitMQ + S3 (worker fetches image via BASE_URL, uploads to S3, publishes to RabbitMQ)
 *   local   – HTTP only (testfrontend forwards image to worker's /analyze; no RabbitMQ, no S3)
 *
 * Env: PORT, MODE (network|local), RABBITMQ_URL, BASE_URL, WORKER_URL
 */

require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { sendTaskAndWait } = require('./amqp-client');

const PORT = process.env.PORT || 3000;
const MODE = (process.env.MODE || 'local').toLowerCase();
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const WORKER_URL = process.env.WORKER_URL || 'http://localhost:11435';
const ENTITY_TYPES = ['building', 'improvement_spot', 'notbuilding', 'project_idea'];

const app = express();
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `img-${Date.now()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpe?g|png|webp/i;
    if (allowed.test(file.mimetype)) return cb(null, true);
    cb(new Error('Alleen jpg, png of webp toegestaan'));
  },
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

app.post('/api/analyze', (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      console.error('[analyze] Multer error', err.code || err.message, err);
      return res.status(400).json({ error: err.message || 'Uploadfout' });
    }
    next();
  });
}, async (req, res) => {
  try {
    console.log('[analyze] Request received', {
      hasFile: !!req.file,
      contentType: req.headers['content-type']?.slice(0, 50),
      bodyKeys: Object.keys(req.body || {}),
      fileField: req.file ? { originalname: req.file.originalname, size: req.file.size } : null,
    });
    if (!req.file) {
      return res.status(400).json({ error: 'Geen afbeelding gekozen. Selecteer een bestand en klik op Upload & analyseer.' });
    }
    const entityType = req.body.entityType || 'building';
    if (!ENTITY_TYPES.includes(entityType)) {
      return res.status(400).json({ error: `Ongeldig entityType. Toegestaan: ${ENTITY_TYPES.join(', ')}` });
    }

    if (MODE === 'local') {
      // Local mode: forward image directly to worker HTTP API (no RabbitMQ, no S3)
      // Gebruik native FormData+Blob (Node 18+) - form-data package gaf lege body bij forwarding
      const fileBuffer = fs.readFileSync(req.file.path);
      const filename = req.file.originalname || req.file.filename || 'image.jpg';
      const fd = new FormData();
      fd.append('image', new Blob([fileBuffer], { type: req.file.mimetype || 'image/jpeg' }), filename);
      fd.append('entityType', entityType);

      const workerRes = await fetch(`${WORKER_URL.replace(/\/$/, '')}/analyze`, {
        method: 'POST',
        body: fd,
        // Geen headers - fetch zet Content-Type met boundary automatisch
      });

      const result = await workerRes.json();
      if (!workerRes.ok) {
        return res.status(workerRes.status).json(result);
      }
      return res.json(result);
    }

    // Network mode: RabbitMQ + S3
    const imageUrl = `${BASE_URL}/uploads/${req.file.filename}`;
    console.log('[analyze] Sending task', { imageUrl, entityType });
    const result = await sendTaskAndWait(imageUrl, entityType);
    res.json(result);
  } catch (err) {
    console.error('[analyze] Error', err);
    let message = err.message || 'Interne fout';
    if (err.cause?.code === 'ECONNREFUSED' && MODE === 'local') {
      message = `Geen verbinding met worker op ${WORKER_URL}. Start: cd dorple-docker && docker compose up ollama ai-worker-local (of wacht op ollama-init als moondream nog niet gepulled is). Test: curl http://localhost:11435/health`;
    }
    res.status(500).json({
      error: message,
      status: 'FAILED',
    });
  }
});

const server = app.listen(PORT, () => {
  console.log(`Dorple AI Worker Testfrontend: http://localhost:${PORT}`);
  console.log(`Mode: ${MODE}${MODE === 'local' ? ` (worker: ${WORKER_URL})` : ` (BASE_URL: ${BASE_URL})`}`);
});
