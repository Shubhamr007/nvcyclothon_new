import { useState, useRef, useEffect, useCallback } from 'react';
import {
  streamAdminAiCoPilot,
  listAdminAiConversations,
  getAdminAiConversation,
  clearAdminAiConversation,
  deleteAdminAiConversation,
  cancelAdminAiMessage,
} from '../../../api/http';
import { normalizeAiError } from './aiErrorUtils';

export const INITIAL_MESSAGE = {
  id: 'msg_welcome',
  role: 'assistant',
  content: 'Greetings, Race Director! I am your NV Cyclothon Operations & Governance Assistant, using current operational records and approved event references when available.\n\nHow can I assist you with operations, financial governance, or stakeholder communications today?',
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
};

export function useAiConversation({ accessToken, isOpen }) {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([INITIAL_MESSAGE]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastPrompt, setLastPrompt] = useState(null);
  const [liveMetrics, setLiveMetrics] = useState(null);

  const abortControllerRef = useRef(null);
  useEffect(() => () => abortControllerRef.current?.abort(), []);

  const fetchConversations = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await listAdminAiConversations(accessToken);
      setConversations(res?.conversations || []);
    } catch {
      // Non-blocking background fetch
    }
  }, [accessToken]);

  useEffect(() => {
    if (isOpen && accessToken) {
      fetchConversations();
    }
  }, [isOpen, accessToken, fetchConversations]);

  const selectConversation = useCallback(async (id) => {
    if (!accessToken || !id) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    try {
      setLoading(true);
      setError(null);
      const res = await getAdminAiConversation(accessToken, id);
      const conv = res?.conversation;
      if (conv) {
        setActiveConversationId(conv.id);
        if (Array.isArray(conv.messages) && conv.messages.length > 0) {
          setMessages(
            conv.messages.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              timestamp: new Date(m.created_at || Date.now()).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
              ragCitations: m.rag_citations || [],
              status: m.status,
            }))
          );
        } else {
          setMessages([INITIAL_MESSAGE]);
        }
      }
    } catch (err) {
      setError(normalizeAiError(err));
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  const startNewConversation = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setActiveConversationId(null);
    setMessages([INITIAL_MESSAGE]);
    setError(null);
    setLastPrompt(null);
    setLoading(false);
  }, []);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeConversationId && accessToken) {
      cancelAdminAiMessage(accessToken, activeConversationId).catch(() => {});
    }
    setMessages((prev) => prev.map((m) => m.status === 'generating' ? { ...m, status: 'cancelled' } : m));
    setLoading(false);
  }, [activeConversationId, accessToken]);

  const sendMessage = useCallback(async (text, isRetry = false) => {
    const prompt = (text || '').trim();
    if (!prompt || loading || !accessToken) return;

    const userMessage = {
      id: `msg_user_${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
    const nextMessages = isRetry ? messages.slice(0, lastUserIndex + 1) : [...messages, userMessage];
    setMessages(nextMessages);

    setLoading(true);
    setError(null);
    setLastPrompt(prompt);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const assistantId = `msg_asst_${Date.now()}`;
    let partialContent = '';
    try {
      const payload = {
        messages: nextMessages.filter((m) => !m.status || m.status === 'completed').slice(-10).map(({ role, content }) => ({ role, content })),
        includeLiveContext: true,
        conversationId: activeConversationId || undefined,
      };

      const res = await streamAdminAiCoPilot(accessToken, payload, {
        signal: controller.signal,
        onEvent: (event) => {
          if (controller.signal.aborted || abortControllerRef.current !== controller) return;
          if (event.type === 'start' && event.conversationId) setActiveConversationId(event.conversationId);
          if (event.type === 'token') {
            partialContent += event.content;
            const message = {
              id: assistantId, role: 'assistant', content: partialContent, status: 'generating',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            };
            setMessages((prev) => prev.some((m) => m.id === assistantId)
              ? prev.map((m) => m.id === assistantId ? message : m) : [...prev, message]);
          }
        },
      });
      if (controller.signal.aborted || abortControllerRef.current !== controller) return;

      if (res?.conversationId && !activeConversationId) {
        setActiveConversationId(res.conversationId);
        fetchConversations();
      }

      if (res?.message) {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== assistantId),
          {
            id: res.messageId || `msg_asst_${Date.now()}`,
            ...res.message,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            ragCitations: res.ragCitations || [],
          },
        ]);
        if (res.metricsSummary) setLiveMetrics(res.metricsSummary);
      }
    } catch (err) {
      if (abortControllerRef.current !== controller || controller.signal.aborted) return;
      setMessages((prev) => prev.map((m) => m.id === assistantId ? { ...m, status: 'failed' } : m));
      if (err?.name !== 'AbortError') setError(normalizeAiError(err));
    } finally {
      if (abortControllerRef.current === controller) {
        setLoading(false);
        abortControllerRef.current = null;
      }
    }
  }, [loading, accessToken, messages, activeConversationId, fetchConversations]);

  const clearCurrentChat = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeConversationId && accessToken) {
      try {
        await clearAdminAiConversation(accessToken, activeConversationId);
      } catch {
        // Continue UI reset
      }
    }
    setMessages([INITIAL_MESSAGE]);
    setError(null);
    setLastPrompt(null);
    setLoading(false);
  }, [activeConversationId, accessToken]);

  const removeConversation = useCallback(async (id) => {
    if (!accessToken || !id) return;
    try {
      await deleteAdminAiConversation(accessToken, id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (id === activeConversationId) {
        startNewConversation();
      }
    } catch (err) {
      setError(normalizeAiError(err));
    }
  }, [accessToken, activeConversationId, startNewConversation]);

  return {
    conversations,
    activeConversationId,
    messages,
    loading,
    error,
    lastPrompt,
    liveMetrics,
    selectConversation,
    startNewConversation,
    stopGeneration,
    sendMessage,
    clearCurrentChat,
    removeConversation,
    fetchConversations,
  };
}
