#!/usr/bin/env node
/**
 * Dorple AI Worker – simple Node test client
 *
 * Usage:
 *   node index.js                    Send one test task and wait for result
 *   node index.js send               Same, with optional --url and --type
 *   node index.js listen             Only consume and log results (no send)
 *
 * Env: RABBITMQ_URL (default: amqp://guest:guest@localhost:5672)
 */

require('dotenv').config();
const amqp = require('amqplib');

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
const AI_TASKS_QUEUE = 'dorple_ai_tasks';
const AI_RESULTS_QUEUE = 'dorple_ai_results';

// Default test image (small placeholder)
const DEFAULT_IMAGE_URL = 'https://placehold.co/600x400/png?text=Test+Building';
const ENTITY_TYPES = ['building', 'improvement_spot', 'notbuilding', 'project_idea'];

function parseArgs() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'web';
  let imageUrl = DEFAULT_IMAGE_URL;
  let entityType = 'building';

  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--url' && args[i + 1]) {
      imageUrl = args[++i];
    } else if ((args[i] === '--type' || args[i] === '-t') && args[i + 1]) {
      entityType = args[++i];
      if (!ENTITY_TYPES.includes(entityType)) {
        console.warn(`Unknown entityType "${entityType}", using "building". Allowed: ${ENTITY_TYPES.join(', ')}`);
        entityType = 'building';
      }
    }
  }

  return { cmd, imageUrl, entityType };
}

function createTask(imageUrl, entityType) {
  const taskId = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userId = 'test-user-1';
  return {
    taskId,
    userId,
    imageUrl,
    entityType,
  };
}

async function sendTask(ch, task) {
  const ok = ch.assertQueue(AI_TASKS_QUEUE, { durable: true });
  await ok;
  ch.sendToQueue(AI_TASKS_QUEUE, Buffer.from(JSON.stringify(task)), {
    persistent: true,
  });
  console.log('[send] Task published:', JSON.stringify(task, null, 2));
  return task.taskId;
}

async function waitForResult(ch, taskId, timeoutMs = 120000) {
  await ch.assertQueue(AI_RESULTS_QUEUE, { durable: true });

  return new Promise((resolve, reject) => {
    let consumerTag;
    const t = setTimeout(() => {
      if (consumerTag) ch.cancel(consumerTag).catch(() => {});
      reject(new Error(`Timeout waiting for result for taskId=${taskId}`));
    }, timeoutMs);

    const handler = (msg) => {
      if (!msg) return;
      const body = JSON.parse(msg.content.toString());
      if (body.taskId === taskId) {
        clearTimeout(t);
        if (consumerTag) ch.cancel(consumerTag).catch(() => {});
        ch.ack(msg);
        resolve(body);
      } else {
        ch.nack(msg, false, true); // requeue other results
      }
    };

    ch.consume(AI_RESULTS_QUEUE, handler, { noAck: false }).then((r) => {
      consumerTag = r.consumerTag;
    });
  });
}

async function runSendAndWait(imageUrl, entityType) {
  const conn = await amqp.connect(RABBITMQ_URL);
  const ch = await conn.createChannel();

  const task = createTask(imageUrl, entityType);
  await sendTask(ch, task);

  console.log('[listen] Waiting for result (timeout 2 min)...');
  const result = await waitForResult(ch, task.taskId);
  console.log('[result]', JSON.stringify(result, null, 2));

  await ch.close();
  await conn.close();
}

async function runListenOnly() {
  const conn = await amqp.connect(RABBITMQ_URL);
  const ch = await conn.createChannel();
  await ch.assertQueue(AI_RESULTS_QUEUE, { durable: true });

  console.log('Listening for results on', AI_RESULTS_QUEUE, '...');
  ch.consume(
    AI_RESULTS_QUEUE,
    (msg) => {
      if (!msg) return;
      const body = JSON.parse(msg.content.toString());
      console.log('[result]', JSON.stringify(body, null, 2));
      ch.ack(msg);
    },
    { noAck: false }
  );
}

async function main() {
  const { cmd, imageUrl, entityType } = parseArgs();

  try {
    if (cmd === 'web') {
      require('./server.js');
      return;
    }
    if (cmd === 'listen') {
      await runListenOnly();
      return;
    }
    if (cmd === 'send') {
      await runSendAndWait(imageUrl, entityType);
      return;
    }
    console.error('Unknown command:', cmd);
    console.error('Usage: node index.js [web|send|listen] [--url IMAGE_URL] [--type building|...]');
    process.exit(1);
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}

main();
