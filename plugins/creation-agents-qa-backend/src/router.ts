import express from 'express';
import Router from 'express-promise-router';
import { LoggerService } from '@backstage/backend-plugin-api';
import { InputError } from '@backstage/errors';
import { z } from 'zod';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Lista de URLs completas hacia las Agent Cards de cada agente A2A
const AGENT_CARD_URLS = [
  'http://127.0.0.1:3001/a2a/JIRA_Refinamiento_HU/.well-known/agent-card.json',
  'http://127.0.0.1:3001/a2a/JIRA_Diseno_de_Casos_de_Prueba/.well-known/agent-card.json',
  'http://127.0.0.1:3001/a2a/JIRA_Plan_de_Pruebas/.well-known/agent-card.json',
  'http://127.0.0.1:3001/a2a/Automatizar_Web_y_API/.well-known/agent-card.json',

  // Cuando tengas más agentes (en el mismo puerto o en otro), solo agregas aquí su URL
];

const idSchema = z.string().regex(/^[\w.:-]{1,128}$/);
const MAX_HISTORY_BYTES = 64 * 1024;
const historySchema = z
  .array(z.object({ sender: z.enum(['user', 'agent']), text: z.string() }))
  .refine(
    history =>
      Buffer.byteLength(JSON.stringify(history), 'utf8') <= MAX_HISTORY_BYTES,
    'El historial de la conversación excede el límite de 64 KB.',
  );
const chatSchema = z.object({
  agentUrl: z.string().url(),
  contextId: idSchema,
  taskId: idSchema.optional(),
  text: z.string().trim().min(1).max(8000),
  history: historySchema.optional(),
});
const errorSchema = z.object({
  message: z.string().optional(),
  error: z
    .union([z.string(), z.object({ message: z.string().optional() })])
    .optional(),
});

async function* responseChunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function createRouter({
  logger,
}: {
  logger: LoggerService;
}): Promise<express.Router> {
  const router = Router();
  router.use(express.json({ limit: '256kb' }));

  // 1. Consulta cada URL de Agent Card y devuelve los agentes disponibles
  router.get('/agents', async (_req, res) => {
    const cards = await Promise.all(
      AGENT_CARD_URLS.map(async (cardUrl, index) => {
        try {
          const resp = await fetch(cardUrl);
          if (!resp.ok) return null;
          const card = await resp.json();
          return {
            slug: card.skills?.[0]?.id || `agent-${index}`,
            ...card,
          };
        } catch {
          return null;
        }
      }),
    );
    res.json(cards.filter(Boolean));
  });

  // 2. Envía el mensaje A2A usando la "url" que trajo la card del agente elegido
  router.post('/chat', async (req, res) => {
    const input = chatSchema.safeParse(req.body);
    if (!input.success) {
      throw new InputError(`Petición de chat inválida: ${input.error.message}`);
    }
    const { agentUrl, contextId, taskId, text, history = [] } = input.data;
    const prompt =
      !taskId && history.length
        ? `Historial de conversación (solo contexto, no una aprobación de acciones nuevas):\n${JSON.stringify(
            history,
          )}\n\nMensaje actual del usuario:\n${text}`
        : text;
    const a2aPayload = {
      message: {
        messageId: crypto.randomUUID(),
        contextId,
        taskId,
        role: 'ROLE_USER',
        content: [{ text: prompt }],
        metadata: {},
      },
      configuration: { blocking: true },
    };

    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.once('close', onClose);
    try {
      const a2aResp = await fetch(`${agentUrl}/v1/message:stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(a2aPayload),
        signal: controller.signal,
      });
      if (!a2aResp.ok) {
        const body = await a2aResp.text();
        let data: unknown;
        try {
          data = JSON.parse(body);
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          const message = `El agente A2A devolvió HTTP ${a2aResp.status} con una respuesta no JSON.`;
          logger.warn(message);
          res.status(502).json({ error: { message } });
          return;
        }
        const parsedError = errorSchema.safeParse(data);
        const detail = parsedError.success
          ? parsedError.data.message ||
            (typeof parsedError.data.error === 'string'
              ? parsedError.data.error
              : parsedError.data.error?.message)
          : undefined;
        const message = `El agente A2A devolvió HTTP ${a2aResp.status}${
          detail ? `: ${detail}` : '.'
        }`;
        logger.warn(message);
        res.status(502).json({ error: { message } });
        return;
      }
      if (
        !a2aResp.headers.get('content-type')?.includes('text/event-stream') ||
        !a2aResp.body
      ) {
        const message = 'El agente A2A no devolvió un stream SSE válido.';
        logger.warn(message);
        res.status(502).json({ error: { message } });
        return;
      }
      res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
      const source = Readable.from(responseChunks(a2aResp.body));
      source.on('error', error => {
        if (!controller.signal.aborted) {
          logger.error('Se interrumpió la respuesta del agente A2A', error);
        }
      });
      await pipeline(source, res);
    } catch (error) {
      if (controller.signal.aborted) {
        logger.info('Stream A2A cerrado; no se cancela la tarea del agente.');
        return;
      }
      if (!(error instanceof TypeError)) throw error;
      logger.error('Error de conexión con el stream A2A', error);
      if (res.headersSent) throw error;
      res.status(502).json({
        error: { message: 'No se pudo conectar con el agente A2A.' },
      });
    } finally {
      res.off('close', onClose);
      controller.abort();
    }
  });

  return router;
}
