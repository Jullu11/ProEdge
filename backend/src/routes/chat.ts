import { Router, Request, Response } from 'express'
import { requireAuth } from '../middleware/auth'
import { generateChatReply, type ChatTurn } from '../lib/gemini'

const router = Router()

function parseMessages(value: unknown): ChatTurn[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 40) return null

  const messages: ChatTurn[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const role = (item as { role?: unknown }).role
    const content = (item as { content?: unknown }).content
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') {
      return null
    }
    const trimmed = content.trim()
    if (!trimmed || trimmed.length > 4000) return null
    messages.push({ role, content: trimmed })
  }

  return messages
}

// POST /api/chat
router.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const messages = parseMessages(req.body?.messages)
    if (!messages) {
      return res.status(400).json({ error: 'messages must be a non-empty user/assistant history' })
    }

    const reply = await generateChatReply(messages)
    return res.json({ reply })
  } catch (err) {
    console.error('POST /chat error:', err)
    return res.status(500).json({ error: 'Failed to generate chat reply' })
  }
})

export default router
