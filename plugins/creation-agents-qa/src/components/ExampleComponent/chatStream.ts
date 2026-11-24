export interface ChatStreamEvent {
  taskId: string;
  contextId: string;
  state?: string;
  text?: string;
  progressType?: string;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('El stream A2A contiene un evento con formato inválido.');
  }
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  if (typeof value !== 'string' || !value) {
    throw new Error('El stream A2A contiene un campo con formato inválido.');
  }
  return value;
}

function text(parts: unknown): string {
  if (!Array.isArray(parts)) {
    throw new Error('El stream A2A contiene partes con formato inválido.');
  }
  return parts
    .map(part => {
      const value = record(part).text;
      if (value !== undefined && typeof value !== 'string') {
        throw new Error('El stream A2A contiene texto con formato inválido.');
      }
      return value || '';
    })
    .filter(Boolean)
    .join('\n');
}

function status(
  value: unknown,
  taskId: string,
  contextId: string,
): ChatStreamEvent {
  const data = record(value);
  const state = string(data.state);
  if (
    !/^TASK_STATE_(SUBMITTED|WORKING|INPUT_REQUIRED|COMPLETED|FAILED|CANCELED|REJECTED)$/.test(
      state,
    )
  ) {
    throw new Error('El stream A2A contiene un estado desconocido.');
  }
  const message = data.message ? record(data.message) : undefined;
  const metadata = message?.metadata ? record(message.metadata) : undefined;
  return {
    taskId,
    contextId,
    state,
    text: message ? text(message.content) : undefined,
    progressType:
      typeof metadata?.progressType === 'string'
        ? metadata.progressType
        : undefined,
  };
}

function events(value: unknown): ChatStreamEvent[] {
  const data = record(value);
  if (data.error) throw new Error(string(record(data.error).message));
  if (data.task) {
    const task = record(data.task);
    const taskId = string(task.id);
    const contextId = string(task.contextId);
    if (!Array.isArray(task.artifacts)) {
      throw new Error('El stream A2A contiene artifacts con formato inválido.');
    }
    return [
      ...task.artifacts.map(artifact => ({
        taskId,
        contextId,
        text: text(record(artifact).parts),
      })),
      status(task.status, taskId, contextId),
    ];
  }
  if (data.statusUpdate) {
    const update = record(data.statusUpdate);
    return [
      status(update.status, string(update.taskId), string(update.contextId)),
    ];
  }
  if (data.artifactUpdate) {
    const update = record(data.artifactUpdate);
    return [
      {
        taskId: string(update.taskId),
        contextId: string(update.contextId),
        text: text(record(update.artifact).parts),
      },
    ];
  }
  throw new Error('El stream A2A contiene un evento desconocido.');
}

export function isTerminalState(state: string): boolean {
  return [
    'TASK_STATE_COMPLETED',
    'TASK_STATE_FAILED',
    'TASK_STATE_CANCELED',
    'TASK_STATE_REJECTED',
  ].includes(state);
}

export async function readChatStream(
  response: Response,
  onEvent: (event: ChatStreamEvent) => void,
): Promise<void> {
  if (
    !response.headers.get('content-type')?.includes('text/event-stream') ||
    !response.body
  ) {
    throw new Error('El chat no devolvió un stream SSE válido.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];
  let paused = false;

  function line(value: string) {
    if (value.startsWith('data:')) {
      dataLines.push(value.slice(5).replace(/^ /, ''));
    } else if (!value && dataLines.length) {
      let data: unknown;
      try {
        data = JSON.parse(dataLines.join('\n'));
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        throw new Error('El stream A2A contiene un evento JSON inválido.');
      }
      dataLines = [];
      for (const event of events(data)) {
        if (event.state) {
          paused =
            isTerminalState(event.state) ||
            event.state === 'TASK_STATE_INPUT_REQUIRED';
        }
        onEvent(event);
      }
    }
  }

  try {
    let complete = false;
    while (!complete) {
      const { done, value } = await reader.read();
      complete = done;
      buffer += decoder.decode(value, { stream: !done });
      let newline = /\r\n|\r|\n/.exec(buffer);
      while (newline) {
        if (
          newline[0] === '\r' &&
          newline.index === buffer.length - 1 &&
          !done
        ) {
          break;
        }
        line(buffer.slice(0, newline.index));
        buffer = buffer.slice(newline.index + newline[0].length);
        newline = /\r\n|\r|\n/.exec(buffer);
      }
    }
    if (dataLines.length || buffer.trim()) {
      throw new Error('El stream A2A terminó con un evento incompleto.');
    }
    if (!paused) {
      throw new Error(
        'El stream A2A se cerró antes de terminar o pedir confirmación. La tarea puede seguir activa.',
      );
    }
  } finally {
    reader.releaseLock();
  }
}
