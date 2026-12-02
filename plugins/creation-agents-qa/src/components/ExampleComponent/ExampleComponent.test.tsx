import { ExampleComponent } from './ExampleComponent';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  MockFetchApi,
  renderInTestApp,
  TestApiProvider,
} from '@backstage/test-utils';
import { discoveryApiRef, fetchApiRef } from '@backstage/core-plugin-api';
import { ReadableStream } from 'node:stream/web';
import { TextDecoder, TextEncoder } from 'node:util';

const baseUrl = 'http://a2a.test';
const reply = {
  taskId: 'task-26',
  contextId: 'context-26',
  state: 'TASK_STATE_COMPLETED',
  reply: 'Sugerencias para la HU 26',
};
const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;

function responseWithBody(body: ReadableStream<Uint8Array>) {
  const response = new Response(null, {
    headers: { 'Content-Type': 'text/event-stream' },
  });
  // Jest 29's fetch polyfill does not expose a Web ReadableStream body.
  Object.defineProperty(response, 'body', { value: body });
  return response;
}

function streamResponse(data = reply) {
  const snapshot = {
    task: {
      id: data.taskId,
      contextId: data.contextId,
      status: {
        state: data.state,
        ...(data.state === 'TASK_STATE_INPUT_REQUIRED'
          ? { message: { content: [{ text: data.reply }] } }
          : {}),
      },
      artifacts:
        data.state === 'TASK_STATE_INPUT_REQUIRED'
          ? []
          : [{ name: 'respuesta', parts: [{ text: data.reply }] }],
    },
  };
  return responseWithBody(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(frame(snapshot)));
        controller.close();
      },
    }),
  );
}

describe('ExampleComponent streaming chat', () => {
  const fetchMock = jest.fn<
    ReturnType<typeof fetch>,
    Parameters<typeof fetch>
  >();
  const decoderDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'TextDecoder',
  );
  let requests: unknown[];
  let responses: Response[];

  beforeAll(() => {
    Object.defineProperty(globalThis, 'TextDecoder', {
      configurable: true,
      value: TextDecoder,
    });
  });
  afterAll(() => {
    if (decoderDescriptor) {
      Object.defineProperty(globalThis, 'TextDecoder', decoderDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'TextDecoder');
    }
  });
  beforeEach(() => {
    requests = [];
    responses = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/agents')) {
        return new Response(
          JSON.stringify([
            {
              slug: 'mejorar',
              name: 'Mejorar HU',
              description: 'Mejora historias',
              url: 'http://agent.test/mejorar',
            },
            {
              slug: 'disenar',
              name: 'Diseñar casos',
              description: 'Diseña pruebas',
              url: 'http://agent.test/disenar',
              skills: [{ id: 'casos', name: 'Casos', tags: ['QA'] }],
            },
          ]),
        );
      }
      if (typeof init?.body !== 'string') throw new Error('Sin cuerpo de chat');
      requests.push(JSON.parse(init.body));
      const response = responses.shift();
      if (!response) throw new Error('Sin respuesta simulada');
      return response;
    });
  });

  async function renderChat() {
    await renderInTestApp(
      <TestApiProvider
        apis={[
          [discoveryApiRef, { getBaseUrl: async () => baseUrl }],
          [fetchApiRef, new MockFetchApi({ baseImplementation: fetchMock })],
        ]}
      >
        <ExampleComponent />
      </TestApiProvider>,
    );
    await screen.findByRole('button', { name: /Agente Mejorar HU/ });
    await screen.findByText('Mejora historias');
    expect(
      screen.getByRole('heading', { name: 'Área de trabajo' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Chat con/)).not.toBeInTheDocument();
  }

  async function send(text: string) {
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Enviar' })).toBeEnabled(),
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        'Indica qué necesitas que haga el agente...',
      ),
      { target: { value: text } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  }

  it('preserves history and resumes only the pending approval task', async () => {
    responses.push(
      streamResponse(),
      streamResponse({
        ...reply,
        taskId: 'publish-26',
        state: 'TASK_STATE_INPUT_REQUIRED',
        reply: 'Confirma el comentario de HU 26',
      }),
      streamResponse({
        ...reply,
        taskId: 'publish-26',
        reply: 'Confirmación procesada',
      }),
      streamResponse({ ...reply, taskId: 'next-task', reply: 'Nuevo turno' }),
    );
    await renderChat();
    await send('Mejora la HU 26');
    await screen.findByText(reply.reply);
    await send('sí, publícalo');
    await screen.findByText('Confirma el comentario de HU 26');
    expect(requests[1]).toMatchObject({
      contextId: 'context-26',
      history: [
        { sender: 'user', text: 'Mejora la HU 26' },
        { sender: 'agent', text: reply.reply },
      ],
    });
    expect(requests[1]).not.toHaveProperty('taskId');
    await send('sí');
    await screen.findByText('Confirmación procesada');
    expect(requests[2]).toMatchObject({
      taskId: 'publish-26',
      contextId: 'context-26',
      text: 'sí',
    });
    await send('Continúa');
    await screen.findByText('Nuevo turno');
    expect(requests[3]).not.toHaveProperty('taskId');
  });

  it('shows publication immediately and keeps it after a later file-save response', async () => {
    const publication = 'Comentario publicado: https://dev.azure.com/test/26';
    const saved = 'Listo, el archivo 26-final.json ha sido guardado.';
    let finish: () => void = () => {
      throw new Error('Stream no iniciado');
    };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            frame({
              statusUpdate: {
                taskId: reply.taskId,
                contextId: reply.contextId,
                status: {
                  state: 'TASK_STATE_WORKING',
                  message: { content: [{ text: publication }] },
                },
              },
            }),
          ),
        );
        finish = () => {
          controller.enqueue(
            new TextEncoder().encode(
              frame({
                artifactUpdate: {
                  taskId: reply.taskId,
                  contextId: reply.contextId,
                  artifact: { name: 'respuesta', parts: [{ text: saved }] },
                },
              }) +
                frame({
                  statusUpdate: {
                    taskId: reply.taskId,
                    contextId: reply.contextId,
                    status: { state: 'TASK_STATE_COMPLETED' },
                  },
                }),
            ),
          );
          controller.close();
        };
      },
    });
    responses.push(responseWithBody(body), streamResponse());
    await renderChat();
    await send('Publica las sugerencias de HU 26');
    await screen.findByRole('link', { name: 'https://dev.azure.com/test/26' });
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Dame un momento, estoy viendo cómo puedo ayudarte',
    );
    expect(
      screen.getByRole('button', { name: /Agente Mejorar HU/ }),
    ).toHaveAttribute('aria-disabled', 'true');
    finish();
    await screen.findByText(saved);
    await waitFor(() =>
      expect(screen.queryByRole('status')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('log')).toHaveTextContent(publication);
    await send('Continúa');
    await screen.findByText(reply.reply);
    expect(requests[1]).toMatchObject({
      history: [
        { sender: 'user', text: 'Publica las sugerencias de HU 26' },
        { sender: 'agent', text: `${publication}\n\n${saved}` },
      ],
    });
  });

  it('renders Markdown tables and identifies tool operations without changing history', async () => {
    const markdown =
      '## Resumen\n\n| Tipo | Cantidad |\n| --- | --- |\n| funcional | 3 |\n\n**Listo**: `POST /booking`\n\n```\n{"firstname": "Jim"}\n```';
    const operation =
      'writeFile → espacio_trabajo/Casos_de_Prueba/26/26-test-cases.json';
    const data =
      frame({
        statusUpdate: {
          taskId: reply.taskId,
          contextId: reply.contextId,
          status: {
            state: 'TASK_STATE_WORKING',
            message: {
              content: [{ text: markdown }],
              metadata: { progressType: 'assistant' },
            },
          },
        },
      }) +
      frame({
        statusUpdate: {
          taskId: reply.taskId,
          contextId: reply.contextId,
          status: {
            state: 'TASK_STATE_WORKING',
            message: {
              content: [{ text: operation }],
              metadata: { progressType: 'tool-call' },
            },
          },
        },
      }) +
      frame({
        statusUpdate: {
          taskId: reply.taskId,
          contextId: reply.contextId,
          status: { state: 'TASK_STATE_COMPLETED' },
        },
      });
    responses.push(
      responseWithBody(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(data));
            controller.close();
          },
        }),
      ),
      streamResponse(),
    );
    await renderChat();
    await send('Diseña los casos');
    const table = await screen.findByRole('table');
    expect(
      within(table).getByRole('columnheader', { name: 'Cantidad' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('cell', { name: 'funcional' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Listo').tagName).toBe('STRONG');
    expect(screen.getByText('POST /booking').tagName).toBe('CODE');
    expect(
      screen.getByText('{"firstname": "Jim"}').closest('pre'),
    ).toBeInTheDocument();
    expect(screen.getByText('Operación del agente')).toBeInTheDocument();
    expect(screen.getByText(operation)).toBeInTheDocument();
    await send('Continúa');
    await screen.findByText(reply.reply);
    expect(requests[1]).toMatchObject({
      history: [
        { sender: 'user', text: 'Diseña los casos' },
        { sender: 'agent', text: `${markdown}\n\n${operation}` },
      ],
    });
  });

  it('clears the previous conversation and pending task when switching agents', async () => {
    responses.push(
      streamResponse({
        ...reply,
        state: 'TASK_STATE_INPUT_REQUIRED',
        reply: 'Confirmación pendiente',
      }),
      streamResponse({
        ...reply,
        state: 'TASK_STATE_INPUT_REQUIRED',
        reply: 'Nueva confirmación',
      }),
    );
    await renderChat();
    await send('Mejora la HU 26');
    await screen.findByText('Confirmación pendiente');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Enviar' })).toBeEnabled(),
    );
    fireEvent.mouseDown(
      screen.getByRole('button', { name: /Agente Mejorar HU/ }),
    );
    expect(screen.getByRole('option', { name: 'Mejorar HU' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('option', { name: 'Diseñar casos' }));
    expect(
      screen.getByText('Agente seleccionado: Diseñar casos'),
    ).toBeInTheDocument();
    fireEvent.mouseDown(
      screen.getByRole('button', { name: /Agente Diseñar casos/ }),
    );
    expect(
      screen.getByRole('option', { name: 'Diseñar casos' }),
    ).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.getByText('Diseña pruebas')).toBeInTheDocument();
    expect(screen.getByText('QA')).toBeInTheDocument();
    expect(screen.queryByText('Mejora historias')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Confirmación pendiente'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/sala-123/i)).not.toBeInTheDocument();
    await send('Diseña pruebas');
    await screen.findByText('Nueva confirmación');
    expect(requests[1]).toMatchObject({
      agentUrl: 'http://agent.test/disenar',
      history: [],
    });
    expect(requests[0]).toMatchObject({
      contextId: expect.stringMatching(/^chat-[a-f0-9]{32}$/),
    });
    expect(requests[1]).toMatchObject({
      contextId: expect.stringMatching(/^chat-[a-f0-9]{32}$/),
    });
    expect((requests[1] as { contextId: string }).contextId).not.toBe(
      reply.contextId,
    );
    expect(requests[1]).not.toHaveProperty('taskId');
  });

  it('shows the actual error returned before streaming starts', async () => {
    responses.push(
      new Response(
        JSON.stringify({ error: { message: 'A2A HTTP 403: falta permiso' } }),
        { status: 502 },
      ),
    );
    await renderChat();
    await send('Publica el comentario de HU 26');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A2A HTTP 403: falta permiso',
    );
  });
});
