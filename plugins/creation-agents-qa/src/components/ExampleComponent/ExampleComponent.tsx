import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Page,
  Header,
  Content,
  MarkdownContent,
} from '@backstage/core-components';
import {
  Grid,
  Chip,
  TextField,
  Button,
  Typography,
  Paper,
  Box,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from '@material-ui/core';
import { fade, makeStyles } from '@material-ui/core/styles';
import AndroidIcon from '@material-ui/icons/Android';
import AssignmentOutlinedIcon from '@material-ui/icons/AssignmentOutlined';
import CheckCircleIcon from '@material-ui/icons/CheckCircle';
import BuildOutlinedIcon from '@material-ui/icons/BuildOutlined';
import SendIcon from '@material-ui/icons/Send';
import SupervisorAccountOutlinedIcon from '@material-ui/icons/SupervisorAccountOutlined';
import {
  useApi,
  discoveryApiRef,
  fetchApiRef,
} from '@backstage/core-plugin-api';
import { isTerminalState, readChatStream } from './chatStream';

interface AgentCard {
  slug: string;
  name: string;
  description: string;
  url: string;
  skills?: { id: string; name: string; tags?: string[] }[];
}

interface ChatMessage {
  sender: 'user' | 'agent';
  text: string;
  operation?: boolean;
}

const useStyles = makeStyles(theme => ({
  panel: {
    borderRadius: 16,
    padding: theme.spacing(3),
    height: '100%',
    border: `1px solid ${fade(theme.palette.primary.main, 0.18)}`,
    boxShadow: `0 8px 28px ${fade(theme.palette.primary.main, 0.09)}`,
  },
  sectionIcon: {
    color: theme.palette.primary.main,
    marginRight: theme.spacing(1),
  },
  description: {
    marginTop: theme.spacing(3),
    padding: theme.spacing(2.5),
    borderRadius: 12,
    backgroundColor: theme.palette.action.hover,
  },
  descriptionText: {
    fontSize: theme.typography.pxToRem(16),
    lineHeight: 1.65,
    color: theme.palette.text.primary,
  },
  selectedLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontWeight: 500,
    color: theme.palette.text.primary,
  },
  selectedIcon: {
    color: theme.palette.primary.main,
  },
  agentOption: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    whiteSpace: 'normal',
    '&.Mui-selected': {
      backgroundColor: fade(theme.palette.primary.main, 0.14),
      fontWeight: 500,
    },
    '&.Mui-selected:hover': {
      backgroundColor: fade(theme.palette.primary.main, 0.2),
    },
  },
  tag: {
    margin: theme.spacing(1, 0.5, 0, 0),
  },
  chatPanel: {
    display: 'flex',
    flexDirection: 'column',
    minHeight: 540,
  },
  conversation: {
    flex: 1,
    height: 380,
    minHeight: 280,
    overflowY: 'auto',
    padding: theme.spacing(2),
    margin: theme.spacing(2, 0),
    borderRadius: 12,
    backgroundColor: fade(theme.palette.primary.main, 0.06),
  },
  emptyState: {
    minHeight: 250,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
  },
  emptyIcon: {
    fontSize: 44,
    color: theme.palette.text.secondary,
    marginBottom: theme.spacing(1),
  },
  bubble: {
    padding: theme.spacing(1.5, 2),
    maxWidth: '95%',
    minWidth: 0,
    borderRadius: 14,
    overflowWrap: 'anywhere',
  },
  userBubble: {
    backgroundColor: theme.palette.primary.main,
    color: theme.palette.primary.contrastText,
    whiteSpace: 'pre-wrap',
  },
  agentBubble: {
    backgroundColor: theme.palette.background.paper,
    color: theme.palette.text.primary,
    border: `1px solid ${fade(theme.palette.primary.main, 0.16)}`,
  },
  operationBubble: {
    backgroundColor: fade(theme.palette.secondary.main, 0.1),
    color: theme.palette.text.primary,
    border: `1px solid ${fade(theme.palette.secondary.main, 0.25)}`,
    whiteSpace: 'pre-wrap',
  },
  markdown: {
    '& > :first-child': { marginTop: theme.spacing(1) },
    '& > :last-child': { marginBottom: 0 },
    '& table': { display: 'block', overflowX: 'auto', maxWidth: '100%' },
    '& pre': { overflowX: 'auto', maxWidth: '100%' },
    '& th, & td': { lineHeight: 1.5 },
  },
  operationLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    color: theme.palette.secondary.main,
  },
  thinking: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1.5),
    borderRadius: 14,
    backgroundColor: theme.palette.background.paper,
    color: theme.palette.text.primary,
  },
  thinkingAgent: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 36,
    borderRadius: '50%',
    backgroundColor: fade(theme.palette.primary.main, 0.1),
    color: theme.palette.primary.main,
    animation: '$thinkingAgent 2s ease-in-out infinite',
    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
  },
  thinkingDots: {
    display: 'inline-flex',
    gap: 4,
    alignItems: 'center',
    '& span': {
      width: 5,
      height: 5,
      borderRadius: '50%',
      backgroundColor: theme.palette.text.secondary,
      animation: '$thinkingDot 1.2s ease-in-out infinite',
      '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
    },
    '& span:nth-child(2)': { animationDelay: '0.2s' },
    '& span:nth-child(3)': { animationDelay: '0.4s' },
  },
  '@keyframes thinkingAgent': {
    '0%, 100%': { transform: 'rotate(0deg)' },
    '50%': { transform: 'rotate(-8deg)' },
  },
  '@keyframes thinkingDot': {
    '0%, 100%': { opacity: 0.4, transform: 'translateY(0)' },
    '50%': { opacity: 1, transform: 'translateY(-3px)' },
  },
  composer: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
  },
  sendButton: {
    minHeight: 40,
  },
}));

function newContextId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `chat-${Array.from(bytes, byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('')}`;
}

export const ExampleComponent = () => {
  const classes = useStyles();
  const discoveryApi = useApi(discoveryApiRef);
  const fetchApi = useApi(fetchApiRef);

  const [agents, setAgents] = useState<AgentCard[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<AgentCard | null>(null);
  const [contextId, setContextId] = useState(newContextId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [taskId, setTaskId] = useState<string>();
  const [error, setError] = useState<string>();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingAgents, setLoadingAgents] = useState(true);
  const requestController = useRef<AbortController>();
  const conversationRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => requestController.current?.abort(), []);

  useEffect(() => {
    const conversation = conversationRef.current;
    if (conversation) conversation.scrollTop = conversation.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    const loadAgents = async () => {
      try {
        const baseUrl = await discoveryApi.getBaseUrl('creation-agents-qa');
        const res = await fetchApi.fetch(`${baseUrl}/agents`);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data: AgentCard[] = await res.json();
        setAgents(data);
        const firstAgent = data.at(0);
        if (firstAgent) setSelectedAgent(firstAgent);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Error cargando agentes A2A: ${err.message}`
            : 'Error cargando agentes A2A.',
        );
      } finally {
        setLoadingAgents(false);
      }
    };
    loadAgents();
  }, [discoveryApi, fetchApi]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !selectedAgent || loading) return;

    const userText = input;
    setError(undefined);
    setInput('');
    setMessages(prev => [...prev, { sender: 'user', text: userText }]);
    setLoading(true);
    const controller = new AbortController();
    requestController.current = controller;
    const replies = new Set<string>();

    try {
      const baseUrl = await discoveryApi.getBaseUrl('creation-agents-qa');
      const res = await fetchApi.fetch(`${baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          agentUrl: selectedAgent.url,
          contextId,
          taskId,
          text: userText,
          history,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const data: unknown = await res.json();
        const detail =
          typeof data === 'object' &&
          data !== null &&
          'error' in data &&
          typeof data.error === 'object' &&
          data.error !== null &&
          'message' in data.error &&
          typeof data.error.message === 'string'
            ? data.error.message
            : `La solicitud devolvió HTTP ${res.status}.`;
        throw new Error(detail);
      }
      await readChatStream(res, event => {
        setContextId(event.contextId);
        if (event.state) {
          setTaskId(isTerminalState(event.state) ? undefined : event.taskId);
          if (
            [
              'TASK_STATE_FAILED',
              'TASK_STATE_CANCELED',
              'TASK_STATE_REJECTED',
            ].includes(event.state)
          ) {
            setError(event.text || `La tarea terminó en ${event.state}.`);
          }
        }
        if (event.text && !replies.has(event.text)) {
          const text = event.text;
          replies.add(text);
          setMessages(prev => [
            ...prev,
            {
              sender: 'agent',
              text,
              operation: event.progressType === 'tool-call',
            },
          ]);
        }
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Error al conectar con el agente A2A.',
      );
    } finally {
      if (replies.size) {
        setHistory(prev => [
          ...prev,
          { sender: 'user', text: userText },
          { sender: 'agent', text: [...replies].join('\n\n') },
        ]);
      }
      controller.abort();
      requestController.current = undefined;
      setLoading(false);
    }
  };

  return (
    <Page themeId="tool">
      <Header
        title="Agentes de calidad"
        subtitle="Selecciona un especialista de QA y consulta aquí sus acciones y resultados."
      />
      <Content>
        <Grid container spacing={3}>
          <Grid item xs={12} md={4}>
            <Paper elevation={1} className={classes.panel}>
              <Box display="flex" alignItems="center" mb={1}>
                <SupervisorAccountOutlinedIcon
                  className={classes.sectionIcon}
                />
                <Typography variant="h6">Elige tu agente</Typography>
              </Box>
              <Typography variant="body2" color="textSecondary">
                Selecciona el especialista que necesitas para tu tarea.
              </Typography>
              <Box mt={2}>
                <FormControl
                  variant="outlined"
                  fullWidth
                  disabled={loading || loadingAgents || !agents.length}
                >
                  <InputLabel id="agent-label">Agente</InputLabel>
                  <Select
                    id="agent-select"
                    labelId="agent-label"
                    label="Agente"
                    value={selectedAgent?.slug || ''}
                    renderValue={() => selectedAgent?.name || ''}
                    onChange={event => {
                      const agent = agents.find(
                        item => item.slug === event.target.value,
                      );
                      if (!agent || agent.slug === selectedAgent?.slug) return;
                      setSelectedAgent(agent);
                      setMessages([]);
                      setHistory([]);
                      setTaskId(undefined);
                      setError(undefined);
                      setInput('');
                      setContextId(newContextId());
                    }}
                  >
                    {agents.map(agent => (
                      <MenuItem
                        key={agent.slug}
                        value={agent.slug}
                        className={classes.agentOption}
                      >
                        <span>{agent.name}</span>
                        {selectedAgent?.slug === agent.slug && (
                          <CheckCircleIcon
                            className={classes.selectedIcon}
                            fontSize="small"
                            aria-hidden="true"
                          />
                        )}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>
              {loadingAgents && (
                <Box mt={2} display="flex" alignItems="center">
                  <CircularProgress size={18} />
                  <Box ml={1}>
                    <Typography variant="body2">Cargando agentes...</Typography>
                  </Box>
                </Box>
              )}
              {!loadingAgents && !agents.length && !error && (
                <Box mt={2}>
                  <Typography variant="body2" color="textSecondary">
                    No se detectaron agentes activos en el puerto 3001.
                  </Typography>
                </Box>
              )}
              {selectedAgent && (
                <Box className={classes.description}>
                  <Typography
                    variant="caption"
                    className={classes.selectedLabel}
                  >
                    <CheckCircleIcon
                      className={classes.selectedIcon}
                      fontSize="small"
                      aria-hidden="true"
                    />
                    Agente seleccionado: {selectedAgent.name}
                  </Typography>
                  <Box mt={2}>
                    <Typography variant="subtitle1">
                      ¿Qué hace este agente?
                    </Typography>
                  </Box>
                  <Box mt={1}>
                    <Typography
                      variant="body1"
                      className={classes.descriptionText}
                    >
                      {selectedAgent.description}
                    </Typography>
                  </Box>
                  {selectedAgent.skills?.some(skill => skill.tags?.length) && (
                    <Box mt={2}>
                      <Typography variant="subtitle2">Temas</Typography>
                      {Array.from(
                        new Set(
                          selectedAgent.skills.flatMap(
                            skill => skill.tags || [],
                          ),
                        ),
                      ).map(tag => (
                        <Chip
                          className={classes.tag}
                          key={tag}
                          label={tag}
                          size="small"
                        />
                      ))}
                    </Box>
                  )}
                </Box>
              )}
              <Box mt={2}>
                <Typography variant="caption" color="textSecondary">
                  Al cambiar de agente se inicia una nueva sesión de trabajo.
                </Typography>
              </Box>
            </Paper>
          </Grid>

          <Grid item xs={12} md={8}>
            <Paper
              elevation={1}
              className={`${classes.panel} ${classes.chatPanel}`}
            >
              <Box display="flex" alignItems="center">
                <AssignmentOutlinedIcon className={classes.sectionIcon} />
                <Box>
                  <Typography variant="h6">
                    Área de trabajo
                  </Typography>
                  <Typography variant="body2" color="textSecondary">
                    Envía solicitudes al agente y consulta aquí su progreso,
                    operaciones y resultados.
                  </Typography>
                </Box>
              </Box>
              <div
                className={classes.conversation}
                ref={conversationRef}
                role="log"
                aria-label="Actividad del agente"
                aria-live="polite"
              >
                {messages.length === 0 && (
                  <Box className={classes.emptyState}>
                    <AssignmentOutlinedIcon className={classes.emptyIcon} />
                    <Typography variant="subtitle1">
                      Aún no hay actividad
                    </Typography>
                    <Typography variant="body2" color="textSecondary">
                      Indica qué necesitas que haga el agente.
                    </Typography>
                  </Box>
                )}
                {messages.map((m, idx) => (
                  <Box
                    key={idx}
                    mb={2}
                    display="flex"
                    justifyContent={
                      m.sender === 'user' ? 'flex-end' : 'flex-start'
                    }
                  >
                    <Paper
                      elevation={0}
                      className={[
                        classes.bubble,
                        m.sender === 'user' && classes.userBubble,
                        m.sender === 'agent' &&
                          !m.operation &&
                          classes.agentBubble,
                        m.operation && classes.operationBubble,
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {m.operation ? (
                        <Typography
                          variant="caption"
                          className={classes.operationLabel}
                        >
                          <BuildOutlinedIcon fontSize="inherit" /> Operación del
                          agente
                        </Typography>
                      ) : (
                        <Typography variant="caption">
                          {m.sender === 'user'
                            ? 'Tú'
                            : selectedAgent?.name || 'Agente'}
                        </Typography>
                      )}
                      {m.sender === 'agent' && !m.operation ? (
                        <MarkdownContent
                          content={m.text}
                          className={classes.markdown}
                        />
                      ) : (
                        <Typography variant="body2">{m.text}</Typography>
                      )}
                    </Paper>
                  </Box>
                ))}
                {loading && (
                  <Box className={classes.thinking} role="status">
                    <span className={classes.thinkingAgent} aria-hidden="true">
                      <AndroidIcon />
                    </span>
                    <Typography variant="body2">
                      Dame un momento, estoy viendo cómo puedo ayudarte
                    </Typography>
                    <span className={classes.thinkingDots} aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  </Box>
                )}
              </div>

              {error && (
                <Box mb={2}>
                  <Typography role="alert" color="error">
                    {error}
                  </Typography>
                </Box>
              )}
              <form onSubmit={handleSend} className={classes.composer}>
                <TextField
                  placeholder="Indica qué necesitas que haga el agente..."
                  inputProps={{ 'aria-label': 'Solicitud para el agente' }}
                  fullWidth
                  variant="outlined"
                  size="small"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  disabled={!selectedAgent || loading}
                />
                <Button
                  type="submit"
                  variant="contained"
                  color="primary"
                  disabled={!selectedAgent || loading}
                  className={classes.sendButton}
                  endIcon={<SendIcon />}
                >
                  Enviar
                </Button>
              </form>
            </Paper>
          </Grid>
        </Grid>
      </Content>
    </Page>
  );
};
