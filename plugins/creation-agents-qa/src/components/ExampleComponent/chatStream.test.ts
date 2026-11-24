/** @jest-environment node */

import { ChatStreamEvent, readChatStream } from './chatStream';

const taskId = 'task-26';
const contextId = 'context-26';
const update = (state: string, message: string) => ({
  statusUpdate: {
    taskId,
    contextId,
    status: { state, message: { content: [{ text: message }] } },
  },
});
const frame = (event: unknown) => `data: ${JSON.stringify(event)}\r\n\r\n`;

function response(chunks: Uint8Array[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        chunks.forEach(chunk => controller.enqueue(chunk));
        controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
}

describe('readChatStream', () => {
  it('decodes split UTF-8 and CRLF events while ignoring keepalive comments', async () => {
    const text = [
      ': keepalive\r\n\r\n',
      frame(
        update('TASK_STATE_WORKING', 'Publicación completada: enlace Azure'),
      ),
      frame(update('TASK_STATE_COMPLETED', 'Archivo guardado')),
    ].join('');
    const bytes = new TextEncoder().encode(text);
    const events: ChatStreamEvent[] = [];
    await readChatStream(
      response(Array.from(bytes, byte => new Uint8Array([byte]))),
      event => events.push(event),
    );
    expect(events.map(event => event.text)).toEqual([
      'Publicación completada: enlace Azure',
      'Archivo guardado',
    ]);
  });

  it('reads a multiline data event and accepts a pending approval without artifacts', async () => {
    const json = JSON.stringify(
      update('TASK_STATE_INPUT_REQUIRED', 'Confirma publicar HU 26'),
      null,
      2,
    );
    const data = `${json
      .split('\n')
      .map(line => `data: ${line}`)
      .join('\n')}\n\n`;
    const events: ChatStreamEvent[] = [];
    await readChatStream(response([new TextEncoder().encode(data)]), event =>
      events.push(event),
    );
    expect(events[0]).toMatchObject({
      taskId,
      contextId,
      state: 'TASK_STATE_INPUT_REQUIRED',
      text: 'Confirma publicar HU 26',
    });
  });

  it.each([
    ['data: {bad}\n\n', 'JSON inválido'],
    ['data: {"statusUpdate":', 'evento incompleto'],
    [
      frame(update('TASK_STATE_WORKING', 'Publicación enviada')),
      'puede seguir activa',
    ],
  ])(
    'rejects malformed or prematurely closed streams',
    async (data, message) => {
      await expect(
        readChatStream(response([new TextEncoder().encode(data)]), () => {}),
      ).rejects.toThrow(message);
    },
  );
});
