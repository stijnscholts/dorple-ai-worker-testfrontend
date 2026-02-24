const amqp = require('amqplib');

const AI_TASKS_QUEUE = 'dorple_ai_tasks';
const AI_RESULTS_QUEUE = 'dorple_ai_results';
const ENTITY_TYPES = ['building', 'improvement_spot', 'notbuilding', 'project_idea'];

function getConnection() {
  const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
  return amqp.connect(url);
}

function createTask(imageUrl, entityType = 'building') {
  if (!ENTITY_TYPES.includes(entityType)) entityType = 'building';
  const taskId = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userId = 'test-user-1';
  return { taskId, userId, imageUrl, entityType };
}

async function sendTaskAndWait(imageUrl, entityType, timeoutMs = 120000) {
  const conn = await getConnection();
  const ch = await conn.createChannel();

  await ch.assertQueue(AI_TASKS_QUEUE, { durable: true });
  await ch.assertQueue(AI_RESULTS_QUEUE, { durable: true });

  const task = createTask(imageUrl, entityType);
  ch.sendToQueue(AI_TASKS_QUEUE, Buffer.from(JSON.stringify(task)), {
    persistent: true,
  });

  const result = await new Promise((resolve, reject) => {
    let consumerTag;
    const t = setTimeout(() => {
      if (consumerTag) ch.cancel(consumerTag).catch(() => {});
      reject(new Error(`Timeout: geen resultaat na ${timeoutMs / 1000}s. Controleer of de python-worker draait.`));
    }, timeoutMs);

    const handler = (msg) => {
      if (!msg) return;
      const body = JSON.parse(msg.content.toString());
      if (body.taskId === task.taskId) {
        clearTimeout(t);
        if (consumerTag) ch.cancel(consumerTag).catch(() => {});
        ch.ack(msg);
        resolve(body);
      } else {
        ch.nack(msg, false, true);
      }
    };

    ch.consume(AI_RESULTS_QUEUE, handler, { noAck: false }).then((r) => {
      consumerTag = r.consumerTag;
    });
  });

  await ch.close();
  await conn.close();

  return result;
}

module.exports = {
  getConnection,
  createTask,
  sendTaskAndWait,
  AI_TASKS_QUEUE,
  AI_RESULTS_QUEUE,
  ENTITY_TYPES,
};
