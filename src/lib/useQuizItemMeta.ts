import { useEffect, useRef, useState } from 'react'
import type { ConfidenceLevel } from '../types/review'
import { EMPTY_ITEM_META, type ItemMeta } from './reviewAttempts'

export function useQuizItemMeta(count: number) {
  const [meta, setMeta] = useState<ItemMeta[]>(() =>
    Array.from({ length: count }, () => ({ ...EMPTY_ITEM_META })),
  )
  const startedAt = useRef(0)

  useEffect(() => {
    startedAt.current = Date.now()
  }, [])

  const markVisit = () => {
    startedAt.current = Date.now()
  }

  const snapshot = (index: number): ItemMeta[] => {
    const elapsed = Date.now() - startedAt.current
    return meta.map((item, i) =>
      i === index
        ? { ...item, timeMs: (item.timeMs ?? 0) + elapsed }
        : item,
    )
  }

  const captureTime = (index: number) => {
    const next = snapshot(index)
    setMeta(next)
    startedAt.current = Date.now()
    return next
  }

  const patch = (index: number, partial: Partial<ItemMeta>) => {
    setMeta((prev) => {
      const next = [...prev]
      next[index] = { ...(next[index] ?? EMPTY_ITEM_META), ...partial }
      return next
    })
  }

  const toggleFlag = (index: number) => {
    setMeta((prev) => {
      const next = [...prev]
      const current = next[index] ?? { ...EMPTY_ITEM_META }
      next[index] = { ...current, flagged: !current.flagged }
      return next
    })
  }

  const toggleEliminate = (index: number, choiceIndex: number) => {
    setMeta((prev) => {
      const next = [...prev]
      const current = next[index] ?? { ...EMPTY_ITEM_META }
      const set = new Set(current.eliminatedIndexes)
      if (set.has(choiceIndex)) set.delete(choiceIndex)
      else set.add(choiceIndex)
      next[index] = { ...current, eliminatedIndexes: [...set].sort() }
      return next
    })
  }

  const setConfidence = (index: number, confidence: ConfidenceLevel | null) => {
    patch(index, { confidence })
  }

  return {
    meta,
    markVisit,
    snapshot,
    captureTime,
    toggleFlag,
    toggleEliminate,
    setConfidence,
  }
}
