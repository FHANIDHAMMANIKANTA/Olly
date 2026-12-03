import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';

export interface AiQueryResult {
  answer: string;
  mode: 'gemini' | 'openai' | 'local_extractive';
  isAiGenerated: true;
  extractedTasks: Array<{ title: string; priority: string }>;
  sources: Array<{ type: string; id: string; snippet: string }>;
}

async function callExternalLlm(prompt: string): Promise<{ text: string; mode: 'gemini' | 'openai' } | null> {
  if (env.GEMINI_API_KEY) {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.AI_MODEL)}:generateContent?key=${env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );
    if (resp.ok) {
      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return { text, mode: 'gemini' };
    }
  }

  if (env.OPENAI_API_KEY) {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content;
      if (text) return { text, mode: 'openai' };
    }
  }

  return null;
}

export async function runWorkspaceAiAssistant(params: {
  workspaceId: string;
  userId: string;
  action: 'summarize_channel' | 'summarize_thread' | 'extract_actions' | 'ask' | 'draft_reply' | 'translate';
  query?: string;
  channelId?: string;
  messageId?: string;
  targetLanguage?: string;
}): Promise<AiQueryResult> {
  // Enforce workspace membership & channel access (tenant + channel isolation)
  const accessibleChannels = await prisma.channel.findMany({
    where: {
      workspaceId: params.workspaceId,
      isArchived: false,
      OR: [
        { isPrivate: false },
        { members: { some: { userId: params.userId } } },
      ],
    },
    select: { id: true, name: true },
  });
  const accessibleChannelIds = new Set(accessibleChannels.map((c) => c.id));

  let contextMessages: Array<{ id: string; content: string; senderName: string; createdAt: Date }> = [];

  if (params.messageId) {
    const root = await prisma.message.findUnique({
      where: { id: params.messageId },
      include: { sender: true, replies: { include: { sender: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (root && root.workspaceId === params.workspaceId) {
      if (!root.channelId || accessibleChannelIds.has(root.channelId)) {
        contextMessages = [root, ...root.replies].map((m) => ({
          id: m.id,
          content: m.content,
          senderName: m.sender.fullName,
          createdAt: m.createdAt,
        }));
      }
    }
  } else if (params.channelId) {
    if (!accessibleChannelIds.has(params.channelId)) {
      return {
        answer: 'Access denied: you are not a member of that private channel.',
        mode: 'local_extractive',
        isAiGenerated: true,
        extractedTasks: [],
        sources: [],
      };
    }
    const msgs = await prisma.message.findMany({
      where: { workspaceId: params.workspaceId, channelId: params.channelId, deletedAt: null },
      include: { sender: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    contextMessages = msgs.reverse().map((m) => ({
      id: m.id,
      content: m.content,
      senderName: m.sender.fullName,
      createdAt: m.createdAt,
    }));
  } else {
    const searchTerm = (params.query || '').trim();
    const msgs = await prisma.message.findMany({
      where: {
        workspaceId: params.workspaceId,
        deletedAt: null,
        channelId: { in: Array.from(accessibleChannelIds) },
        ...(searchTerm ? { content: { contains: searchTerm } } : {}),
      },
      include: { sender: true },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    contextMessages = msgs.reverse().map((m) => ({
      id: m.id,
      content: m.content,
      senderName: m.sender.fullName,
      createdAt: m.createdAt,
    }));
  }

  const transcript = contextMessages
    .map((m) => `[${m.senderName}]: ${m.content}`)
    .join('\n');

  const prompt = `You are Olly AI Assistant. Action: ${params.action}.
User prompt: ${params.query || 'N/A'}
Target language: ${params.targetLanguage || 'English'}
Authorized workspace context:
${transcript || '(No matching messages found)'}
Provide a concise, accurate response based ONLY on the authorized context above.`;

  const external = await callExternalLlm(prompt);

  // Extract candidate action items deterministically from context
  const actionPatterns = /(?:todo|action|need to|please|let's|should|must|follow up|assign)[:\s]+([^.!?\n]+)/gi;
  const extractedTasks: Array<{ title: string; priority: string }> = [];
  for (const m of contextMessages) {
    let match: RegExpExecArray | null;
    while ((match = actionPatterns.exec(m.content)) !== null) {
      const title = match[1].trim().slice(0, 120);
      if (title.length > 4) {
        extractedTasks.push({ title, priority: 'medium' });
      }
    }
  }

  if (external) {
    return {
      answer: external.text,
      mode: external.mode,
      isAiGenerated: true,
      extractedTasks: extractedTasks.slice(0, 6),
      sources: contextMessages.slice(0, 5).map((m) => ({
        type: 'message',
        id: m.id,
        snippet: `${m.senderName}: ${m.content.slice(0, 90)}`,
      })),
    };
  }

  // Honest workspace-scoped extractive fallback when no LLM API key is configured
  let fallbackAnswer = '';
  if (params.action === 'draft_reply') {
    fallbackAnswer = `Draft reply (review before sending):\n\n"Thanks for sharing the update! I reviewed the points raised${params.query ? ` regarding "${params.query}"` : ''} and will follow up with next steps shortly."`;
  } else if (params.action === 'translate') {
    fallbackAnswer = `External LLM key (GEMINI_API_KEY or OPENAI_API_KEY) is not configured for full neural translation to ${params.targetLanguage || 'the target language'}. Original text:\n${params.query || transcript}`;
  } else if (contextMessages.length === 0) {
    fallbackAnswer = 'No authorized workspace messages matched your query.';
  } else {
    const participants = Array.from(new Set(contextMessages.map((m) => m.senderName)));
    const highlights = contextMessages
      .slice(-5)
      .map((m) => `• ${m.senderName}: ${m.content.slice(0, 140)}`)
      .join('\n');
    fallbackAnswer = `Workspace Summary (${contextMessages.length} authorized messages across ${participants.length} participant(s): ${participants.join(', ')}):\n\n${highlights}${extractedTasks.length > 0 ? `\n\nDetected Action Items (${extractedTasks.length}):\n${extractedTasks.slice(0, 4).map((t) => `- ${t.title}`).join('\n')}` : ''}\n\nNote: Running in local extractive mode (set GEMINI_API_KEY or OPENAI_API_KEY for generative AI synthesis).`;
  }

  return {
    answer: fallbackAnswer,
    mode: 'local_extractive',
    isAiGenerated: true,
    extractedTasks: extractedTasks.slice(0, 6),
    sources: contextMessages.slice(0, 5).map((m) => ({
      type: 'message',
      id: m.id,
      snippet: `${m.senderName}: ${m.content.slice(0, 90)}`,
    })),
  };
}
