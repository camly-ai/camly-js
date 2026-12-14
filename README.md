# Camly for JavaScript

Ask your cameras questions in plain words, and get a structured answer back.
Node 18+, no dependencies.

```js
import { Camly } from 'camly';

const camly = new Camly(); // reads CAMLY_API_KEY
const run = await camly.check('exit.jpg', 'Is the marked fire exit blocked?');
console.log(run.result.flagged, run.result.description);
```

## Install

```bash
npm install github:o-messai/camly-js
```

## Get a key

Sign up at [platform.camly.ai](https://platform.camly.ai): every new organisation gets €5 of trial
credit, no card. Create a key on the Keys page and set `CAMLY_API_KEY`
(`cmly_sk_test_...` keys answer without charging).

## What you can ask

```js
await camly.check('door.jpg', 'Is there a parcel on the doormat?');          // yes/no
await camly.detect('yard.jpg', ['person', 'car', 'bicycle']);                 // boxes
await camly.read('container.jpg', 'The number painted on the container door'); // text
await camly.runs.create({
  config: { type: 'measure', question: 'How full is the scrap barrel?', measure: { variable: 'level', unit: '%' } },
  image: 'barrel.jpg',
});
```

Pictures are a file path or a `Buffer`.

## Watch a camera, get called back

```js
const cam = await camly.cameras.create('Front door');
const agent = await camly.agents.create('Parcel', { type: 'event', question: 'Is there a parcel on the doormat?' });
await camly.webhookEndpoints.create('https://example.com/camly');
await camly.monitors.create('Parcel watch', cam.id, agent.id);

await camly.cameras.sendFrame(cam.id, 'frame.jpg'); // from your Pi, ESP32 gateway or script
```

Check deliveries on your server (Express):

```js
import express from 'express';
import { verifyWebhook } from 'camly';

const app = express();
app.post('/camly', express.raw({ type: 'application/json' }), (req, res) => {
  const event = verifyWebhook(req.body, req.get('Camly-Signature'), process.env.CAMLY_WEBHOOK_SECRET);
  console.log(event.type);
  res.sendStatus(200);
});
```

## Anything else

Every endpoint in the [API reference](https://platform.camly.ai/docs/reference) is one call away:

```js
await camly.request('GET', '/v1/incidents', { params: { status: 'open' } });
```

Errors throw `CamlyError` with `status`, `code`, `message` and `request_id`.
Rate limits and server errors are retried twice. TypeScript types included.

## Links

- Docs: https://platform.camly.ai/docs
- Examples (Raspberry Pi, ESP32-CAM, n8n): https://github.com/o-messai/camly-examples
- Python: https://github.com/o-messai/camly-python
- Contact: contact@camly.ai

MIT licence.
