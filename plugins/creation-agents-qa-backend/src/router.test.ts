import { mockErrorHandler, mockServices } from '@backstage/backend-test-utils';
import express from 'express';
import request from 'supertest';
import { createRouter } from './router';
import http from 'node:http';
import { once } from 'node:events';

const agentUrl = 'http://agent.test/a2a/AZURE_Mejorar_HU';
const chat = { agentUrl, contextId: 'sala-123', text: 'sí, publícalo' };
const task = {
  id: 'task-26',
  contextId: 'context-26',
  status: { state: 'TASK_STATE_COMPLETED' },
  artifacts: [
    { name: 'respuesta', parts: [{ text: 'Respuesta de la HU 26' }] },
  ],
};

const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;
const update = (state: string, message?: string) => ({
  statusUpdate: {
    taskId: task.id,
    contextId: task.contextId,
    status: {
      state,
      ...(message ? { message: { content: [{ text: message }] } } : {}),
    },
  },
});
const streamResponse = (snapshot: unknown = task) =>
  new Response(frame({ task: snapshot }), {
    headers: { 'Content-Type': 'text/event-stream' },
  });

describe('A2A chat', () => {
  let app: express.Express;
  let fetchMock: jest.SpyInstance<
    ReturnType<typeof fetch>,
    Parameters<typeof fetch>
  >;

  beforeEach(async () => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
    app = express();
    app.use(await createRouter({ logger: mockServices.logger.mock() }));
    app.use(mockErrorHandler());
  });

  afterEach(() => jest.restoreAllMocks());

  it('carries the previous HU conversation into a new task', async () => {
    fetchMock.mockResolvedValue(streamResponse());
    const history = [
      { sender: 'user', text: 'Mejora la HU 26' },
      { sender: 'agent', text: '¿Publico las sugerencias de la HU 26?' },
    ];

    const response = await request(app)
      .post('/chat')
      .send({ ...chat, history });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.text).toContain('Respuesta de la HU 26');
    expect(fetchMock.mock.calls[0][0]).toBe(`${agentUrl}/v1/message:stream`);
    const payload = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(payload.message.contextId).toBe(chat.contextId);
    expect(payload.message.taskId).toBeUndefined();
    expect(payload.message.content[0].text).toContain(JSON.stringify(history));
    expect(payload.message.content[0].text).toContain(chat.text);
  });

  it('carries a long design into the next task without truncating it', async () => {
    fetchMock.mockResolvedValue(streamResponse());
    const history = [{ sender: 'agent', text: 'caso '.repeat(2000) }];
    await request(app)
      .post('/chat')
      .send({ ...chat, history })
      .expect(200);
    const payload = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(payload.message.content[0].text).toContain(JSON.stringify(history));
    expect(payload.message.content[0].text).toContain(chat.text);
  });

  it('rejects history over the supported limit before starting a task', async () => {
    await request(app)
      .post('/chat')
      .send({
        ...chat,
        history: [{ sender: 'agent', text: 'a'.repeat(65536) }],
      })
      .expect(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows a pending approval without an artifact and resumes the same task', async () => {
    const pending = {
      ...task,
      status: {
        state: 'TASK_STATE_INPUT_REQUIRED',
        message: {
          content: [{ text: 'Confirma publicar el comentario de HU 26' }],
        },
      },
      artifacts: [],
    };
    fetchMock.mockResolvedValueOnce(streamResponse(pending));
    fetchMock.mockResolvedValueOnce(streamResponse());

    const first = await request(app).post('/chat').send(chat);
    expect(first.status).toBe(200);
    expect(first.text).toContain('TASK_STATE_INPUT_REQUIRED');
    expect(first.text).toContain('Confirma publicar el comentario de HU 26');

    await request(app)
      .post('/chat')
      .send({
        ...chat,
        contextId: pending.contextId,
        taskId: pending.id,
        history: [{ sender: 'agent', text: 'Confirmación pendiente' }],
      })
      .expect(200);

    const payload = JSON.parse(fetchMock.mock.calls[1][1]?.body as string);
    expect(payload.message).toMatchObject({
      contextId: 'context-26',
      taskId: 'task-26',
      content: [{ text: chat.text }],
    });
  });

  it('returns the failure message rather than treating a failed task as an empty answer', async () => {
    fetchMock.mockResolvedValue(
      streamResponse({
        ...task,
        status: {
          state: 'TASK_STATE_FAILED',
          message: {
            content: [{ text: 'Error interno (corrida task-26)' }],
          },
        },
      }),
    );
    const response = await request(app).post('/chat').send(chat);
    expect(response.text).toContain('TASK_STATE_FAILED');
    expect(response.text).toContain('Error interno (corrida task-26)');
  });

  it.each([
    [
      new Response(JSON.stringify({ message: 'Sin permiso para comentar' }), {
        status: 403,
      }),
      'HTTP 403: Sin permiso para comentar',
    ],
    [new Response('<html>Error</html>', { status: 500 }), 'HTTP 500'],
    [new Response('{}'), 'stream SSE válido'],
  ])('surfaces upstream errors explicitly', async (upstream, message) => {
    fetchMock.mockResolvedValue(upstream);
    const response = await request(app).post('/chat').send(chat);
    expect(response.status).toBe(502);
    expect(response.body.error.message).toContain(message);
    expect(response.body.reply).toBeUndefined();
  });

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const response = await request(app).post('/chat').send(chat);
    expect(response.status).toBe(502);
    expect(response.body.error.message).toContain('conectar');
  });

  it('relays the publication message before the upstream stream finishes', async () => {
    const encoder = new TextEncoder();
    const publication =
      'Comentario publicado: https://dev.azure.com/example/26';
    let finish: () => void = () => {
      throw new Error('El stream no está iniciado');
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(frame(update('TASK_STATE_WORKING', publication))),
        );
        let finished = false;
        finish = () => {
          if (finished) return;
          finished = true;
          controller.enqueue(
            encoder.encode(
              frame(update('TASK_STATE_COMPLETED', 'Archivo guardado')),
            ),
          );
          controller.close();
        };
      },
    });
    fetchMock.mockResolvedValue(
      new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    );
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Sin puerto');
    let client: http.ClientRequest | undefined;
    let contents = '';
    try {
      await new Promise<void>((resolve, reject) => {
        client = http.request(
          `http://127.0.0.1:${address.port}/chat`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' } },
          response => {
            response.on('data', chunk => {
              contents += chunk.toString();
              if (contents.includes(publication)) resolve();
            });
            response.on('error', reject);
          },
        );
        client.on('error', reject);
        client.end(JSON.stringify(chat));
      });
      expect(contents).toContain(publication);
      expect(contents).not.toContain('Archivo guardado');
    } finally {
      finish();
      client?.destroy();
      server.close();
    }
  });

  it('rejects an empty message before calling the agent', async () => {
    await request(app)
      .post('/chat')
      .send({ ...chat, text: ' ' })
      .expect(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
